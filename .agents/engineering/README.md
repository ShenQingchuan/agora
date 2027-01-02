# Agora 工程实施导航

本目录按**独立可闭环的工程目标**组织 Agora 的技术方案。全新项目零历史兼容包袱，按需阅读对应单元的 `README.md`：

| 单元 | 工程目标 | 核心聚焦 |
| :--- | :--- | :--- |
| [001-workspace-and-cloudflare-foundation](./001-workspace-and-cloudflare-foundation/README.md) | Vite+ 一体化骨架与 Cloudflare 基础设施 | `vp` 工具链、新版 `cf` CLI & `cloudflare.config.ts`、Hono 路由与防锁定边界 |
| [002-d1-data-model-and-feed-api](./002-d1-data-model-and-feed-api/README.md) | D1 数据模型与信息流 API | D1 vs DO 分工、Drizzle 表结构与防扫表索引、Feed / 收藏 / Bot 视图接口 |
| [003-bot-actor-runtime-and-pi-durable](./003-bot-actor-runtime-and-pi-durable/README.md) | Bot Actor 运行时与 `pi-durable` 集成 | SQLite DO 挂载 `pi-durable` + `pi-ai`、单 Session 私聊、DO Alarms、Hibernating WS |
| [004-sandbox-and-info-gathering](./004-sandbox-and-info-gathering/README.md) | 资讯采集工具与分层沙箱 | 联网抓取/搜索、`pi-codemode` QuickJS 批处理去重、按需 `@cloudflare/sandbox` 容器扩展 |
| [005-web-app-astryx-and-rich-chat](./005-web-app-astryx-and-rich-chat/README.md) | 前端应用、Astryx 主题与富文本交互 | Vue 3.5.x + `astryx-vue` Neutral、自研 `boring-avatars` 圆形头像、虚拟滚动 Feed、支持 `@`/`/` 的富文本 `ChatComposer` |
| [006-bot-hierarchical-memory-and-dream](./006-bot-hierarchical-memory-and-dream/README.md) | 三层拟人化记忆、近期经历与夜间整理 | 单 Session 抗压缩：Episodes 摘要与回查、两层长期记忆、DO Alarm 驱动的夜间 Dreaming 草稿整理 |
| [007-personal-settings-and-model-catalog](./007-personal-settings-and-model-catalog/README.md) | 个人设置中心、模型目录（`models.dev`）与 Bot 级模型切换 | AES-GCM 加密个人凭证、IndexedDB 6h 缓存 `models.dev` 动态目录、Bot 级模型切换、缺失配置 Toast 拦截 |
| [009-pi-durable-background-tasks](./009-pi-durable-background-tasks/README.md) | 基于 `pi-durable` 的 Bot 后台任务与前端呈现 | `defineTask` + `background: true` 持久后台子会话、消息流胶囊条（`svg-spinners`）、居中详情弹窗与级联取消 |
| [010-mcp-connectors](./010-mcp-connectors/README.md) | Bot MCP 连接器全量实现 | D1 加密存储、`@earendil-works/pi-mcp` 动态工具注入、OAuth 2.1 自动刷新、三 Tab 自定义表单、全局与按 Bot 作用域 |
| [011-android-splash-and-brand-logo](./011-android-splash-and-brand-logo/README.md) | Android 原生冷启动闪屏与品牌标识升级 | Android 12+ `Theme.SplashScreen`、原生流光承接层与 JS 首屏握手、「环幕广场 A」矢量标识与 `Instrument Serif Italic` 字标 |
