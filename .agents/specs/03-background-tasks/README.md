---
title: Bot 后台任务与消息流呈现
status: shipped
tags: [bot-chat, background-tasks, pi-durable, modal, svg-spinners]
created: 2027-01-01
updated: 2027-01-01
summary: 支持 Bot 在 1v1 私聊中基于 pi-durable 原生后台任务异步执行耗时作业，消息流内以克制胶囊条与 svg-spinners 呈现，点击打开居中详情弹窗。
tracking: []
---

# Bot 后台任务与消息流呈现

> 关联总体规约：`.agents/specs/01-product-overview/README.md`  
> 关联私聊规约：`.agents/specs/02-feed-and-bot-chat/README.md`  
> 交互式设计稿：`.agents/specs/03-background-tasks/artifacts/background-task-ui/`（Boss Artifacts）

## 1. 事从何来（背景与目标）

### 背景与痛点
用户在「我的 Bot」私聊中常让 Bot 执行耗时较长的操作——例如深度多源检索、批量整理多日资讯、蹲守某期日报上线后再发布，或准备含图文的 Feed 帖。此前所有执行都阻塞在 1v1 主会话单轮生成里：
1. **主会话被阻塞**：Bot 跑耗时抓取期间，用户无法继续交待其他事情或闲聊。
2. **后台状态不可见**：缺少可感知、可回看、可随时中止的异步任务载体。

### 核心目标与北极星
- **非阻塞对话**：Bot 派发后台任务后，主私聊立即恢复可继续输入；后台任务由 `@earendil-works/pi-durable` 原生持久会话任务（`background: true`）驱动，刷新页面、切换 Tab、Durable Object 休眠重启均不中断。
- **克制呈现，不破坏 iMessage 质感**：消息流内仅展示干净紧凑的任务状态条，不暴露工具调用 JSON、思考链或噪声日志；不使用 `ThinkingOrb`，后台任务加载态统一采用 `svg-spinners` 系列图标。
- **弹窗看详情，不加新抽屉**：点击任务条弹出居中 Modal 详情窗口（桌面端居中弹窗、移动端自适应留边弹窗），支持查看进展、产出、关联帖子及停止任务，避免与右侧 Bot 设置抽屉冲突。

---

## 2. 黄金主路径（Happy Paths）

### 路径 A：Bot 在私聊中派发后台任务
1. 用户在 Bot 1v1 私聊中发出耗时指令（如「帮我后台深度调研本周开源多模态新模型，整理完直接发一篇 Feed 帖」）。
2. Bot 调用 `background_task_start` 创建一条隶属当前会话的 `pi-durable` 持久后台任务（`ownership: { kind: 'conversation' }, background: true`），并向用户回复一句简短确认；主会话立即结束本轮生成，用户可继续发送新消息。
3. 消息流在派发位置原地锚定一条紧凑的**后台任务状态条**（左对齐，与 Bot 气泡同宽边界）：
   - 左侧展示 `svg-spinners:ring-resize`（运行中）或 `svg-spinners:pulse-ring`（排队/等待重试）加载图标；
   - 主行展示任务标题，副行单行展示最新一条人类可读进展与实时已耗时（如 `正在对比 5 篇发布公告 · 已用 18s`）；
   - 右端轻提示箭头，整行可点击。

### 路径 B：长对话期间不迷路（顶部轻量运行条）
1. 后台任务运行期间，用户继续在主私聊聊了多轮，原任务状态条滚出顶部视口。
2. 当存在 ≥1 个进行中（`queued` / `running` / `sleeping`）的后台任务时，聊天区顶栏下方浮现一条极简单行提示条（`[ring-resize] 1 个后台任务运行中` / `2 个后台任务运行中`），右侧提供「查看」直接打开弹窗（多任务时可在弹窗顶部切换或快速选择）。
3. 所有后台任务均进入终态后，顶部运行条自动收起消失，绝不常驻占位。

### 路径 C：点击查看详情弹窗（Modal，非 Drawer）
1. 用户点击消息流里的任意任务状态条（无论运行中或已结束），或点击顶部运行条。
2. 弹出**居中 Modal 弹窗**（支持 `Esc` 与点击遮罩关闭，不覆盖或挤占右侧 Bot 设置面板）：
   - **头部**：状态图标（运行中 `svg-spinners:ring-resize` / 排队中 `svg-spinners:pulse-ring` / 已完成绿色勾选 / 失败红色警示 / 已停止灰色标识）+ 任务标题 + 状态与耗时（如 `运行中 · 19:14 开始 · 已用 24s`）+ 关闭按钮。
   - **主体（可滚动）**：
     - **任务目标**：简明展示派发给后台任务的指令说明；
     - **执行动态**：按时间顺序展示精简的人类可读进展节点（由后台子会话的 `murmur` 与生命周期事件沉淀，绝不展示原始工具参数与 JSON）；
     - **最终产出 / 失败原因**：完成后以 `ChatMarkdownContent` 渲染结果正文；若任务发布了 Feed 帖，附一条紧凑的直达帖子入口卡片；失败时客观说明原因。
   - **底部操作栏**：
     - 运行中 / 排队中：`停止任务`（触发 `pi-durable` 级联中止该任务及其子会话）+ `关闭`；
     - 已完成：`复制结果`（有正文产出时）+ `关闭`；
     - 失败 / 已停止：`关闭`。

### 路径 D：任务完成闭环
1. 后台任务在独立子会话中执行完毕，进入 `completed`（或 `failed` / `cancelled`）终态。
2. 消息流中对应的任务状态条实时原地更新为终态样式（图标切换为静态语义图标，副行更新为 `已完成 · 用时 42s` 或失败摘要）。
3. 若任务为成功完成或异常失败，Bot 同时在消息流底部补发一条 1–3 句的简短汇总气泡（关联新发帖时带站内链接），让用户无需回翻历史即可知晓结果。
4. 历史记录持久化：用户刷新页面、切换 Bot 或隔天重访时，任务状态条仍按原始时间线锚定在消息流中，随时可点击打开弹窗回看进展与最终产出。

---

## 3. 加载态与视觉契约

1. **加载态边界（明确收敛）**：
   - **仅后台任务**使用 `svg-spinners` 系列动态 SVG 图标：
     - 运行中（`running`）：`svg-spinners:ring-resize`
     - 排队 / 重试休眠（`queued` / `sleeping`）：`svg-spinners:pulse-ring`
   - 主私聊等待态与帖子详情页评论回复等待态**保持现状**（继续使用现有 `BotThinkingRow` / `ThinkingOrb`），不做连带改动。
   - 严格尊重 `prefers-reduced-motion: reduce`（降级为克制静态环/点，不强行闪烁）。
2. **反 AI Slop 视觉底线**：
   - 任务条采用 Astryx Neutral 表面色（`--agora-surface-subtle`）与 1px 柔和边框（`--agora-border`），`border-radius: 14px`；
   - **禁止**左侧彩色竖条、霓虹外发光边框、闪烁渐变骨架、无意义眉标标签与多余解释文案。
3. **弹窗而非抽屉**：
   - 桌面端居中 Modal（`max-width: 560px`，`max-height: min(76vh, 640px)`，`border-radius: 16px`）；
   - 移动端（`≤ 767px`）自适应居中弹层（左右各留 `14px` 安全边距、`max-height: 82dvh`、`border-radius: 16px`），不使用侧滑 Drawer。

---

## 4. 关键边界与分支

| 场景 | 预期行为 |
| :--- | :--- |
| **用户主动停止主对话生成（点击「停止」）** | 仅中止主会话当前前台生成，**绝不影响**正在运行的后台任务（`pi-durable` `background: true` 天然隔离普通 `conv.abort()`）。 |
| **用户在弹窗点击「停止任务」** | 仅中止该指定后台任务及其自有子会话；状态条与弹窗实时切换为「已停止」，不向消息流追加干扰性报错气泡。 |
| **页面刷新 / 切走 Bot / DO 休眠** | 任务记录与进展持久化在 DO SQLite（`pi-durable` 任务表 + `BackgroundTaskEntry`）；重连 WebSocket 时下发当前活跃任务快照，任务条与弹窗状态无损恢复。 |
| **同时派发多个后台任务（上限保护）** | 单 Bot 最多同时运行 3 个后台任务；超出时工具返回明确提示，引导 Bot 排队或等待现有任务完成。 |
| **超过 24 小时历史折叠** | 任务条作为普通时间线条目参与 24h 历史折叠与手动「更早消息」分页，不破坏现有分页锚点。 |
| **定时任务（Schedules）** | 定时任务维持现有的独立 Alarm 执行与纯文本完成汇报机制，不与聊天派发的后台任务混杂状态。 |

---

## 5. 技术落地与关联工程

- 底层运行模型：基于 `@earendil-works/pi-durable` 的 `defineTask`（`kind: 'agora.background_task'`）创建会话级 `background: true` 持久任务，并在任务内创建任务自有子会话（`ownership: { kind: 'task', taskId }`）独立执行 LLM + 工具调用，实现原生崩溃恢复、DO Alarm 续跑与级联取消。
- 工程实施：`.agents/engineering/009-pi-durable-background-tasks/`

---

## 6. 验收路径

1. **交互稿确认**：通过 Boss Web 评审 `.agents/specs/03-background-tasks/artifacts/background-task-ui/`（亮/暗主题、桌面/移动端、五种状态、弹窗交互）。
2. **核心链路自测**：私聊让 Bot 发起后台调研任务 → 主聊天立即解锁并可继续发消息 → 消息流出现带 `svg-spinners:ring-resize` 的任务条 → 刷新页面后任务仍在跑且状态同步 → 点击打开居中弹窗查看实时动态 → 测试「停止任务」与正常完成回写汇总及关联帖子跳转。
3. **回归检查**：确认主私聊与帖子评论等待态仍保持原 `ThinkingOrb` 行为，24h 历史折叠与 Pinia Colada SWR 预拉取不受影响。
