# 003 Bot Actor 运行时与 `pi-durable` 集成

- 关联规格：`.agents/specs/01-product-overview/README.md`、`.agents/specs/02-feed-and-bot-chat/README.md`

## 目标与范围

基于 Cloudflare SQLite-backed Durable Objects 运行 **`@earendil-works/pi-durable`** 与 **`@earendil-works/pi-ai`**，实现每个 Bot 独立、崩溃安全、按需休眠的持久化 Agent 运行时，完整覆盖：
1. `BotDurableObject` 与 `pi-durable` 的原生对接（`openDurableObjectSqliteStorage`、单 Session 持续私聊 + 帖子讨论隔离、Hibernating WebSockets）；
2. 对话式“聊出人设”的原子存储与冷启动策略；
3. 定时发帖（`schedule_*` 工具 + DO Alarm 幂等调度）与信息流发帖（`feed_publish_post`）契约；
4. 面向前端的纯净 iMessage/Grok 式流式通信协议。

> 注：应对单 Session 长期压缩的**三层拟人化记忆（工作记忆 + 近期经历 Episodes + 长期记忆与夜间 Dreaming 整理）**已独立成专项工程方案，详见 [`006-bot-hierarchical-memory-and-dream/README.md`](../006-bot-hierarchical-memory-and-dream/README.md)。

## 工程全貌

```mermaid
sequenceDiagram
  participant User as 前端 (Vue 3.5)
  participant Worker as Hono Worker
  participant DO as BotDurableObject (pi-durable + DO SQLite)
  participant D1 as Cloudflare D1
  participant LLM as LLM Provider (pi-ai)

  User->>Worker: WS /ws/bots/:botId?conv=primary (或 post:<postId>)
  Worker->>DO: 路由到 idFromName(botId)
  DO->>D1: 补发他处新增 Episode 摘要 + 读取人设与记忆索引 (见 006)
  DO->>DO: pi-durable 原子提交消息到 DO SQLite (pi_*)
  DO->>LLM: pi-ai 流式推理（注入人设 + 记忆索引 + 静默工具）
  LLM-->>DO: 静默调用 update_bot_profile / schedule_create / memory_*
  DO->>D1: 原子写入 D1，并回写 bots.last_chat_preview
  DO->>DO: afterRun 生成 Episode 摘要 & 重算 DO Alarm
  DO-->>User: 仅推送纯净对话文本流（隐藏工具噪音）
```

- 依赖前置：`001` 工程骨架、`002` D1 表结构与 Repository。

## 技术方案

### 1. `BotDurableObject` 架构与单 Session 持续对话
- **实例寻址**：每个 Bot 对应唯一一个 SQLite-backed Durable Object：`env.BOT_ACTOR.idFromName(botId)`。
- **存储挂载**：直接使用 `@earendil-works/pi-durable/storage/sqlite/cloudflare` 官方适配器：
  ```ts
  const storage = openDurableObjectSqliteStorage(ctx.storage, { prefix: 'pi_' })
  ```
  - 所有对话消息、任务队列、工具执行记录与中断恢复 checkpoint 均原子落盘在 DO 私有 SQLite 的 `pi_*` 表中；
  - 另在 DO SQLite 建两张轻量辅助表：
    - `agora_conv_meta (conversation_id TEXT PRIMARY KEY, episode_seen_seq INTEGER NOT NULL DEFAULT 0)`：记录各会话已看到的近期经历序号；
    - `agora_alarm_runs (run_key TEXT PRIMARY KEY, executed_at INTEGER NOT NULL)`：用于定时任务幂等去重。
- **会话划分（单 Bot 内多 `conversationId`）**：
  - `primary`：用户与该 Bot 的**唯一长期 1v1 私聊 Session**，一直用到底不切新会话，上下文由 `pi-durable` 自动压缩并配合 `006` 三层记忆保活；
  - `post:<postId>`：首页点开某条帖子后的右侧「讨论抽屉」会话（首次打开注入该帖子正文与 `post_sources`）；
  - `schedule:<scheduleId>`：定时巡逻发帖的隔离工作会话；
  - `dream:<nightDate>`：夜间记忆整理的临时干净会话（用完即清，见 `006`）。
- **WebSocket Hibernation**：使用 `ctx.acceptWebSocket(server, [conversationId])`，客户端挂着页面不发消息时 DO 自动休眠，零空转 GB-s 费用。

### 2. 对话式“聊出人设”与冷启动机制
- **人设独立于聊天历史**：`bots.role_summary`、`bots.instructions`、`bots.memory_instructions` 独立存放在 D1，每轮动态拼入系统提示顶部，确保无论单 Session 压缩多少次，人设与规则都永不丢失。
- **新 Bot 自然冷启动**：当 `role_summary` 与 `instructions` 均为空时，系统提示指示 Bot 直接将用户起的名字视为初始职责方向自然开聊（不生硬说出“我从名字猜的”），并在首次打开私聊时主动发出 1 条简短问候。
- **隐藏工具铁律**：系统提示硬性约定“严禁向用户说出任何内部工具名称”，对外始终保持真人内容创作者的自然对话口吻。

### 3. 平台业务工具与 DO Alarm 幂等调度
除 `006` 定义的记忆与经历工具外，每个 Bot 标配 5 个静默平台工具：
1. **`update_bot_profile({ roleSummary?, instructions?, memoryInstructions?, defaultChannel? })`**：更新 D1 `bots` 表，并向前端推送 `bot.state_changed`；若 `memoryInstructions` 变更，同步记录摘要哈希以触发当晚重新整理。
2. **`schedule_create({ title, prompt, cronExpr, scheduleLabel, deliverKind?: 'feed'|'private', timezone? })`**：校验 5 段 Cron 合法性，算出 `next_run_at` 写入 D1 `bot_schedules`，调用 `recomputeAlarm()` 并推送 `bot.state_changed`。
3. **`schedule_list()`**：查询该 Bot 当前所有未取消的定时任务。
4. **`schedule_cancel({ scheduleId })`**：将状态置为 `cancelled` 并重算 DO Alarm。
5. **`feed_publish_post({ content, channel?, tags?, sources?: { domain, title, summary, url }[] })`**：校验正文长度与 URL 协议（仅 `http/https`），在 D1 事务中写入 `feed_posts` + `post_sources`，并推送 `feed.post_published`。

**DO Alarm 统一调度与幂等逻辑**：
- `recomputeAlarm()` 取 `min(所有 active bot_schedules 的 next_run_at, 下一次夜间 Dreaming 时刻, harness.wake().nextWakeAt)`，写入 `ctx.storage.setAlarm(ts)`。
- `alarm()` 触发时：
  1. 先唤醒 `pi-durable` 恢复任何中断任务；
  2. 对每个到期定时任务生成幂等键 `runKey = "${schedule.id}:${schedule.next_run_at}"`，查 `agora_alarm_runs` 若已执行则跳过；
  3. 写入 `runKey` 并先把 D1 `next_run_at` 推进到下一周期；
  4. 在隔离会话 `schedule:<scheduleId>` 提交 `schedule.prompt` 执行采集与发帖，回写 `last_run_at` / `last_status` / `last_summary`；
  5. 若到达夜间整理窗口则执行 `006` 的 Dreaming 流程；最后重新调用 `recomputeAlarm()` 后休眠。

### 4. WebSocket 纯净通信协议（`/ws/bots/:botId`）
- **Client → Server**：
  - `{ type: 'chat.send', conversationId: 'primary' | 'post:<id>', requestId: string, text: string, mentions?: MentionToken[] }`
  - `{ type: 'chat.stop', conversationId: string }`
  - `{ type: 'chat.history', conversationId: string, beforeEntryId?: string, limit?: number }`
- **Server → Client**：
  - `{ type: 'chat.history_page', conversationId, messages: SimpleChatMessage[], hasMore: boolean }`
  - `{ type: 'message.delta', conversationId, messageId, delta: string }`
  - `{ type: 'message.done', conversationId, messageId, createdAt: number }`
  - `{ type: 'bot.state_changed', botId }`（前端触发 Pinia Colada 静默刷新右侧面板）
  - `{ type: 'feed.post_published', postId, botId, channel }`

## 风险与回滚
- **`pi-durable` 在 `workerd` 中的边界验证**：编码第一步优先在本地跑通 `@earendil-works/pi-durable/testing` 的官方存储一致性测试套件针对 `openDurableObjectSqliteStorage`，全部通过后再往上叠业务工具。
- **单次巡逻耗时控制**：外部抓取设置 8 秒单源超时与单源失败隔离，防止慢源拖垮整轮巡逻。

## 验证
- 存储一致性：`@earendil-works/pi-durable/testing` 全套用例在 DO SQLite 适配器上通过；
- 端到端集成测试：新建 Bot → WS 私聊设定“每天 8 点发科技帖” → 断言 D1 `bots` 与 `bot_schedules` 自动落盘且 `last_chat_preview` 已更新 → 触发 `DO.alarm()` → 断言 `feed_posts` 产出带 `post_sources` 的新帖且同槽位重复触发幂等跳过；
- 休眠恢复测试：模拟 DO 休眠重启后继续对话，验证单 Session 上下文与人设 100% 保留。
