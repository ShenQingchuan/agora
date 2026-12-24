# 006 Bot 三层拟人化记忆、近期经历（Episodes）与夜间整理（Dreaming）

- 关联规格：`.agents/specs/01-product-overview/README.md`、`.agents/specs/02-feed-and-bot-chat/README.md`

## 目标与范围

在 Agora 中，每个 Bot 都是一个长期陪伴用户、持续在信息流发帖的内容创作者。用户与每个 Bot 的 1v1 私聊**永远在一个长期 Session 里用到底、不切出新会话**，随着时间推移上下文必然反复触发压缩（compaction）。

为保证 Bot 像人一样既不丢“近期发生过的事”、又能把高频偏好沉淀为“长期直觉”，本单元定义完整的**三层拟人化记忆体系**：
1. **L1 工作记忆（单 Session 持续上下文）**：由 `pi-durable` 管理对话与压缩，并在每次唤醒时自动补发该 Bot 在别处（帖子讨论抽屉、定时巡逻发帖）的新进展；
2. **L2 近期经历（Episodes，情景记忆）**：每次运行结束自动用低成本模型生成一句话摘要与原文坐标，支持跨会话补发与按编号精准回查原始对话；
3. **L3 长期记忆（索引 + 笔记 + 遗忘黑名单）与夜间做梦整理（Dreaming）**：即时读写 + 每晚由 DO Alarm 自动触发草稿式整理、冲突检测与印证衰减，把记忆索引稳定压在预算以内。

## 工程全貌

```mermaid
flowchart TB
  Run["单 Session 持续对话 / 帖子讨论 / 定时巡逻"]
  After["afterRun 持久任务<br/>低成本模型生成 ≤60 字摘要 + 主题词"]
  Ep[("L2 近期经历<br/>bot_episodes (按 seq 递增)")]
  Wake["下次唤醒任意会话前<br/>补发他处新增摘要 (#seq)"]
  Read["按需回查原文<br/>episode_list / search / read"]
  Dream["夜间 DO Alarm 触发 Dreaming<br/>10 个 dream_* 草稿工具 + 快照冲突校验"]
  Mem[("L3 长期记忆<br/>memory_items + memory_notes + forgotten")]

  Run --> After --> Ep
  Ep --> Wake --> Run
  Run <--> Read <--> Ep
  Ep -->|"达门槛（≥5 条或 ≥3 天）"| Dream
  Dream -->|"dream_commit 原子写回"| Mem
  Mem -->|"系统提示注入（≤2000 字）"| Run
```

- 依赖前置：`002` D1 基础层、`003` `BotDurableObject` 与 `pi-durable` 运行时。

## 技术方案

### 一、L2 近期经历（Episodes）

#### 1. 摘要生成与幂等落盘
- 在 `pi-durable` 的 `afterRun` 钩子中注册持久化的运行结束任务（`agora.episode-summary`），确保 DO 休眠或重启也不漏写：
  - 读取本次运行的条目范围（`first_entry_id` 到 `answer_entry_id`），拼装双方发言与一行工具概要（超出 `summaryInputChars` 默认 12000 字时保留前 60% 与后 40%）；
  - 调用配置的低成本摘要模型（缺省沿用当前模型），输出严格 JSON：`{"summary":"...","topics":["..."]}`（摘要 ≤ 60 字中文、1–3 个 ≤ 10 字主题词，严禁写入密钥/密码）；
  - 写入 D1 `bot_episodes`：按 `(bot_id, conversation_id, answer_entry_id)` 建唯一索引防重复；序号 `seq` 由 `memory_pairs.last_episode_seq` 原子递增分配且永不复用。
- 运行失败、被中止或摘要解析失败时不写经历，只记错误日志，不阻塞正常对话。

#### 2. 跨会话唤醒补发（让 Bot 记得自己在别处说过的话）
- 当用户先在首页某条帖子的「讨论抽屉」（`post:<postId>`）或定时巡逻任务里与 Bot 产生互动，随后回到「我的 Bot」主私聊（`primary`）时：
  - DO 在把新输入交给 `pi-durable` 之前，读取该会话在 DO SQLite 中记录的 `episode_seen_seq`；
  - 查 D1 `bot_episodes` 中 `seq > episode_seen_seq` 且 `conversation_id != 当前会话` 的最新摘要（上限 `backfillLimit = 20`，新会话仅取近 `7` 天）；
  - 以系统记录条目（带幂等 `requestId = episodes:<convId>:<maxSeq>`，前端过滤不渲染为气泡）追加到会话末尾，再推进 `episode_seen_seq`：

```text
【你在别处的新进展】以下是你和使用者在其他场景最近发生的事。
需要细节时，用 episode_read 工具按编号查看原文。
  #12  12月24日 帖子讨论：使用者要求后续 vLLM 更新首句直接写吞吐倍数
  #13  12月24日 定时发帖：在「科技」频道发布了 3 条推理框架进展
```

#### 3. 三个只读回查工具（对抗 Session 压缩遗忘）
| 工具名 | 入参 Schema | 行为与算法细节 |
| :--- | :--- | :--- |
| `episode_list` | `{ limit?: number(1..20) }` | 按 `seq DESC` 列出当前 `(bot_id, user_id)` 最近的经历摘要与编号，压缩后忘记编号时先查它 |
| `episode_search` | `{ keywords: string[](1..20), since?: 'YYYY-MM-DD', until?: 'YYYY-MM-DD' }` | 取出日期范围内该对全部摘要与 `topics_json` 在内存打分（不建全文索引）：统一大小写/全半角去空白；原样命中得 1 分；≥ 4 字未原样命中时按双字 bigram 覆盖率 ≥ 60% 比例给分（适配中文无分词）；命中主题词按 **2 倍**计分；同分越新越靠前，最多返回 10 条 |
| `episode_read` | `{ seq: number }` | 校验归属后，按记录的 `(conversation_id, first_entry_id, answer_entry_id)` 从 DO SQLite 读取原文条目（保留双方发言与一行工具概要，单次上限 `readChars = 6000` 字）；已过 30 天保留期被清理时返回「这条经历已过期」 |

---

### 二、L3 长期记忆（索引 + 笔记 + 遗忘黑名单）

#### 1. 完整 D1 表结构（按 `(bot_id, user_id)` 严格隔离）
```mermaid
erDiagram
  memory_pairs ||--o{ memory_items : allocates_alias
  memory_pairs ||--o{ bot_episodes : allocates_seq
  memory_items }o--o| memory_notes : references
  memory_pairs {
    text bot_id PK
    text user_id PK
    integer last_alias_no
    integer last_episode_seq
    integer updated_at
  }
  memory_items {
    text id PK
    text bot_id
    text user_id
    integer alias_no
    text section
    text content
    text note_name
    text last_confirmed
    integer confirmations
    integer created_at
    integer updated_at
  }
  memory_notes {
    text bot_id PK
    text user_id PK
    text name PK
    text type
    text summary
    text valid_from
    text valid_until
    text body
    text last_confirmed
    integer confirmations
    integer created_at
    integer updated_at
  }
  memory_forgotten {
    text id PK
    text bot_id
    text user_id
    text content
    integer forgotten_at
  }
  bot_episodes {
    text bot_id PK
    text user_id PK
    integer seq PK
    text conversation_id
    integer first_entry_id
    integer answer_entry_id
    text summary
    text topics_json
    integer created_at
    integer consolidated_at
  }
  bot_memory_consolidations {
    text id PK
    text bot_id
    text user_id
    text night_date
    text status
    text reason
    integer episode_from_seq
    integer episode_to_seq
    text snapshot_json
    text draft_json
    text changes_json
    text failure_reason
    integer started_at
    integer finished_at
  }
```
- **原子分配不可复用编号**（`last_alias_no` 与 `last_episode_seq` 互不影响）：
  ```sql
  INSERT INTO memory_pairs (bot_id, user_id, last_alias_no, last_episode_seq, updated_at)
  VALUES (?, ?, 1, 0, ?)
  ON CONFLICT (bot_id, user_id)
  DO UPDATE SET last_alias_no = last_alias_no + 1, updated_at = excluded.updated_at
  RETURNING last_alias_no;
  ```
- **唯一索引**：`memory_items(bot_id, user_id, alias_no)`、`bot_episodes(bot_id, conversation_id, answer_entry_id)`、`bot_memory_consolidations(bot_id, user_id, night_date)`。

#### 2. 预算上限与系统提示注入格式
| 对象 | 默认上限 | 约束行为 |
| :--- | :--- | :--- |
| 记忆索引整理后总长 | **2000 字** | 夜间整理提交前强制校验 ≤ 2000 字 |
| 记忆索引即时缓冲上限 | **2500 字** | 对话中即时写入超出时退回，提示改写为笔记 |
| 单条索引内容 | **200 字** | 逐字段校验，不解析整段 Markdown |
| 单篇笔记正文 | **3000 字** | 对话中只追加，重写与精简交由夜间整理 |
| 每对笔记总数 | **100 篇** | 夜间整理时淘汰低印证旧笔记 |

系统提示按固定三分区顺序注入（使用纯文本格式，不带多余装饰）：

```text
## 偏好
- [m1] 首句直接写实测性能倍数，过滤纯转述营销稿
## 进行中
- [m2] 持续跟进 vLLM 0.9 推理调度器演进 → 笔记：vllm-scheduler-watch
## 约定
- [m3] 每日早 8 点发科技信息流，重大 Release 实时补发
```

- **Prompt 缓存友好**：模型配置支持 `supportsMidConvoSystemMessages`，支持中途系统消息的模型在记忆变化时原位追加系统条目，避免整段历史 Prompt 缓存失效。

#### 3. 对话期 6 个即时记忆工具（逐字段 Zod 校验）
| 工具名 | 入参 Schema | 校验与行为 |
| :--- | :--- | :--- |
| `memory_add_item` | `{ section: 'preference'\|'ongoing'\|'agreement', content: string(1..200), noteName?: string }` | 校验 `noteName` 存在与总长 ≤ 2500 字，原子分配 `alias_no` |
| `memory_replace_item` | `{ alias: string\|number, content: string(1..200), noteName?: string \| '' }` | 支持 `m3`/`[m3]`/`3`；原位替换；空串移除笔记指向 |
| `memory_forget_item` | `{ alias: string\|number }` | 删除条目并把内容写入 `memory_forgotten` |
| `memory_append_note` | `{ name: string(/^[a-z0-9-]+$/), summary: string(1..200), content: string }` | 不存在则新建，存在则按日期追加，总长 ≤ 3000 字 |
| `memory_read_note` | `{ name: string }` | 只读返回笔记 `summary` 与 `body` |
| `memory_forget_note` | `{ name: string }` | 删除笔记（置空索引指向）并记入 `memory_forgotten` |

---

### 三、夜间做梦整理（Dream Consolidation）

#### 1. 触发门槛与 DO Alarm 调度
- 用户可在个人设置中选择每日整理时刻（默认北京时间 `01:00`，按 15 分钟一档；存 `user_preferences.memory_consolidation_time`）。
- 整理时刻纳入 `BotDurableObject` 的统一 `recomputeAlarm()` 计算，到点自动唤醒 DO 检查门槛（满足任一即执行，否则写 `status = 'skipped'` 当天不再重复检查）：
  1. 自上次整理以来未整理的 `bot_episodes` 数量 **≥ 5 条**；
  2. 最早一条未整理经历已超过 **3 天**；
  3. 该 Bot 的 `memory_instructions` SHA-256 摘要发生变更且晚于上次整理（`reason = 'policy'`）。

#### 2. 独立整理上下文与草稿提交机制
- 整理在独立的临时会话（`dream:<nightDate>`）中从干净上下文启动：不产生新的 `episode`、不触发补发、**拒绝调用对话期即时写入工具**（强制经由草稿提交），结束后清理临时会话。
- 初始输入包含：记忆策略指令、当前长期记忆（附 `last_confirmed` 与 `confirmations`）、本次快照范围内的未整理经历、`memory_forgotten` 黑名单，以及最近几次整理的改动统计。
- **10 个 `dream_*` 草稿工具**（全部携带 `reason` 与 `episodes: number[]` 依据，每次校验后追加至 `bot_memory_consolidations.draft_json`，中途重启不丢失）：
  - `dream_add_item` / `dream_replace_item` / `dream_remove_item`
  - `dream_move_item_to_note`（索引降级到笔记）/ `dream_promote_note`（高印证笔记回升到索引）
  - `dream_write_note` / `dream_remove_note`
  - `dream_confirm`（唯一更新 `last_confirmed` 与 `confirmations += 1` 的通道）
  - `dream_view_draft`（实时合成快照 + 草稿并返回当前索引字数）
  - `dream_commit`（提交草稿）

#### 3. 与白天会话并行的冲突保护
- `dream_commit` 执行前校验：索引总长 ≤ 2000 字、笔记数 ≤ 100 篇、且任何新增内容不得命中 `memory_forgotten`。
- 逐项比对目标条目/笔记的 `updated_at` 与整理开始时的 `snapshot_json`：**整理期间已被白天私聊修改或删除的条目自动跳过（记为 `conflict`），以用户最新话语为准**；其余改动在单事务中原子写回，并仅对本次快照范围内的 `bot_episodes` 写入 `consolidated_at`。
- 已整理超过 **30 天**的 `bot_episodes` 定期清理（原文仍留在 DO SQLite，长期记忆不受影响）。整理失败或超时时丢弃草稿、在 Bot 右侧面板展示一条克制的警告提示，下一次整理成功后自动消除。

## 风险与回滚
- **摘要模型成本控制**：`afterRun` 摘要任务强制走独立配置的低成本快速模型（如 Flash/Mini 档），单次仅消耗数百 Token。
- **整理并发控制**：单人模式下各 Bot 的夜间整理时刻可按 `hash(botId) % 30` 分钟做微小错峰，避免所有 Bot 在 `01:00` 同一秒并发打满上游 LLM 速率限制。

## 验证
- Episodes 单测：验证 `afterRun` 摘要解析容错、`(bot_id, conversation_id, answer_entry_id)` 幂等去重、跨会话唤醒补发不重不漏、中文双字重叠 `episode_search` 打分；
- 长期记忆单测：验证原子编号永不复用、2500 字超限退回、遗忘黑名单阻断回写、跨用户隔离；
- 夜间整理集成测试：模拟造 5 条未整理经历 → 触发夜间 Alarm → 验证整理期间并发修改 `m2` 时被安全跳过、其余改动原子落盘、`confirmations` 递增且 `consolidated_at` 正确回写。
