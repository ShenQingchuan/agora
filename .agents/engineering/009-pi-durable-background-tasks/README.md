# 009 基于 pi-durable 的 Bot 后台任务与前端呈现

- 状态：done
- 关联规格：`.agents/specs/03-background-tasks/README.md`
- 关联产品卡片：无

## 目标与范围

基于 `@earendil-works/pi-durable` 原生持久化任务模型（`defineTask` + `background: true`），为 Agora Bot 补齐真正的非阻塞后台任务执行能力，并在前端 Bot 私聊消息流中以 `svg-spinners` 胶囊条 + 居中详情弹窗呈现。

**范围内**：
- DO 侧：`agora.background_task` 持久化任务定义、任务自有子会话执行、进度日志沉淀、WebSocket 实时推送、取消接口与历史投影。
- Bot 工具侧：`background_task_start`、`background_task_status`、`background_task_cancel` 三个工具及使用习惯提示。
- 前端侧：`SvgSpinner.vue`（`svg-spinners:ring-resize` / `pulse-ring`）、消息流任务条 `BackgroundTaskRow.vue`、顶部运行摘要条 `BackgroundTaskBanner.vue`、居中详情弹窗 `BackgroundTaskModal.vue`，以及 WS 协议与 Pinia/composable 状态同步。

**明确不做**：
- 不替换主私聊与帖子详情页评论等待态的 `BotThinkingRow` / `ThinkingOrb`；
- 不改造现有 Cron 定时任务（`schedules.ts`）的呈现形式；
- 不引入重型 UnoCSS / 全量 Iconify 图标包，避免构建膨胀。

## 工程全貌

已全部完成并上线：
1. **交互原型与规约**：Boss Artifacts 交互稿（`.agents/specs/03-background-tasks/artifacts/background-task-ui/`）与 Spec 已评审定稿并标记 `shipped`。
2. **后端与协议**：`src/core/actor/background-task-store.ts`、`src/core/actor/background-tasks.ts`、`src/worker/bot-do/bg-task-store.ts`、`src/worker/bot-do/harness.ts`、`src/worker/bot-do/history.ts`、`src/worker/bot-do.ts` 已接入 `pi-durable` 原生 `defineTask` + `background: true` + `SubmissionSettled` 休眠唤醒 + 级联取消。
3. **前端呈现**：`SvgSpinner.vue`、`BackgroundTaskStatusIcon.vue`、`BackgroundTaskRow.vue`、`BackgroundTaskBanner.vue`、`BackgroundTaskModal.vue` 与 `useBotSocket.ts` / `useBotChatPrefetch.ts` 已完成接线。

## 技术方案

### 1. `pi-durable` 任务与子会话模型
- 定义 `AgoraBackgroundTask = defineTask({ name: 'agora.background_task', version: 1, ... })`，注册到 `BotDurableObject` 的 `registry`：
  - **Input**：`{ title: string; prompt: string; botId: string; ownerId: string; createdAt: number; anchorEntryId?: number }`
  - **Checkpoint Phases**：
    - `init`：在同一 `runtime.commit` 中通过 `tx.createConversation({ ownership: { kind: 'task', taskId: runtime.taskId }, agent: { model } })` 创建任务专属子会话，向主会话写入一条 `BackgroundTaskEntry`（锚定消息流时间线位置），写入任务元数据表 `agora_bg_tasks`，转入 `run`。
    - `run`：向子会话 `submit({ type: 'input', content: taskPrompt, requestId: 'bg:' + taskId })` 并等待完成；监听子会话 `murmur` 与发布帖子事件，将最新进展追加至 `agora_bg_tasks`（节流落库并广播 `task.updated`）；遇瞬时网络/模型错误时按 `sleepUntil` 退避重试（最多 2 次，此时状态为 `sleeping`）；完成后写回终态结果（`resultText`、`publishedPostIds`），若成功或失败则向主会话写入一条 `BackgroundTaskReportEntry`（被动 `type: 'write'`，不破坏 LLM 轮次交替）并广播 `message.done`。
  - **`abort` 回调**：`pi-durable` 会自动将取消标记级联到 `ownership: { kind: 'task', taskId }` 的子会话；`abort` 将 `agora_bg_tasks` 标为 `cancelled`，广播 `task.updated`，提交 `{ status: 'terminal', outcome: { status: 'aborted' } }`。
- **主对话工具创建任务**：
  - `background_task_start` 在 `execute(args, api, context)` 内检查并发上限（活跃后台任务 `< 3`），调用 `api.createTask(AgoraBackgroundTask, input, { ownership: { kind: 'conversation' }, background: true }, context)`，立即返回 `{ ok: true, taskId, status: 'queued' }`。
  - `background_task_status` 查询指定 `taskId` 或列出近期后台任务快照。
  - `background_task_cancel` 调用宿主回调触发 `harness.abortTask(taskId)`。

### 2. 存储与协议契约
- **DO SQLite 轻量索引表 `agora_bg_tasks`**（与 `pi-durable` `tasks` 表互补，保存人类可读进展列表、关联帖子 ID 与最终 Markdown 产出，方便毫秒级读取与弹窗详情查询）：
  - 字段：`task_id TEXT PRIMARY KEY`, `conversation_id TEXT`, `title TEXT`, `prompt TEXT`, `status TEXT` (`queued` | `running` | `sleeping` | `completed` | `failed` | `cancelled`), `progress_json TEXT`（最近 20 条 `{ text, at }`）, `result_text TEXT`, `error_message TEXT`, `published_posts_json TEXT`, `started_at INTEGER`, `ended_at INTEGER`, `updated_at INTEGER`。
- **主会话时间线锚定**：
  - 定义 `BackgroundTaskEntry = defineEntry('agora.background_task_anchor')`，存 `{ taskId, title, createdAt }`。
  - `loadSimpleHistoryPage` 投影该 Entry 为 `SimpleChatMessage`（`kind: 'task'`, `taskId`），并在 `chat.history_page` 中附带 `tasks: Record<string, BackgroundTaskDTO>`（包含当前页涉及的任务 + 当前所有活跃任务），避免前端额外 N+1 请求。
- **WebSocket 协议扩展**（`src/core/actor/protocol.ts`）：
  - Client → Server 新增：`{ type: 'task.cancel', taskId: string }`
  - Server → Client 新增：`{ type: 'task.updated', conversationId: 'primary', task: BackgroundTaskDTO }`
  - `chat.history_page` 扩展可选字段：`tasks?: BackgroundTaskDTO[]`
  - `SimpleChatMessage` 扩展：`kind?: 'message' | 'murmur' | 'task'`，`taskId?: string`

### 3. 前端组件与 `svg-spinners` 实现
- **`src/web/components/SvgSpinner.vue`**：零额外构建插件，内置 `svg-spinners:ring-resize` 与 `svg-spinners:pulse-ring` 官方标准 SMIL/CSS SVG 矢量定义，接收 `name: 'ring-resize' | 'pulse-ring'` 与 `size` prop，颜色走 `currentColor`，并在 `@media (prefers-reduced-motion: reduce)` 下平滑降级为静态几何环。
- **`src/web/components/bots/BackgroundTaskRow.vue`**：消息流内紧凑胶囊条（左对齐，复用 Astryx Neutral token），展示状态图标、标题、单行最新进展/耗时与右箭头；运行中每秒轻量刷新相对耗时（`elapsedSec`），终态立即停止计时器。
- **`src/web/components/bots/BackgroundTaskBanner.vue`**：仅当 `activeTasks.length > 0` 时显示在聊天区头部下方的 34px 极简运行条，点击直接打开对应任务弹窗（多任务时打开最近活跃任务并在弹窗顶部提供切换胶囊）。
- **`src/web/components/bots/BackgroundTaskModal.vue`**：使用 `<Teleport to="body">` 居中 Modal 弹窗（`role="dialog" aria-modal="true"`，支持 `Esc` 与遮罩关闭、焦点管理、移动端安全边距自适应），展示任务目标、进展时间线、Markdown 最终产出、关联 Feed 帖直达链接及「停止任务 / 复制结果 / 关闭」按钮。

## 风险与回滚

- **并发与 DO 内存风险**：限制单 Bot 最多 3 个并发后台任务；进度条数截断保留最近 20 条，避免单行 JSON 膨胀。
- **主/子会话事件串扰**：子会话的 `murmur` 与 `postPublished` 回调按 `conversationId` 绑定到对应 `taskId`，绝不混入主会话的 `message.murmur` 流。
- **回滚策略**：新增表 `agora_bg_tasks` 与新 Entry 类型均完全向后兼容；旧历史消息无任何迁移变更，回退只需移除工具注册与前端渲染分支。

## 验证

- `pnpm exec vp check --fix`：0 errors / 0 warnings
- `pnpm typecheck`（`vue-tsc --noEmit`）：通过
- `pnpm test`：9 个测试文件 / 42 项单测全部通过（含 `test/background-tasks.test.ts` 4 项端到端测试：独立子会话与 murmur 进度路由、`conv.abort()` 隔离与 `harness.abortTask()` 级联取消、`SqliteBackgroundTaskStore` 持久化与并发上限、消息流时间线投影）
- `pnpm build` & `cf deploy`：生产构建并部署上线至 `https://agora.dokduk.cc`
