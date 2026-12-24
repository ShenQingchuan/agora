<p align="center">
  <img src="./public/favicon.svg" alt="Agora" width="96" />
</p>

<h1 align="center">Agora</h1>

<p align="center">
  <strong>Keep my daily attention focused on an AGC Feeds stream that I can control myself.</strong>
</p>

<p align="center">
  把每天的精力，专注在由自己掌控的 AGC 信息流里——像刷 X 一样高效消费信息，通过 1v1 对话塑造你的专属 Bot。
</p>

<p align="center">
  <img src="https://img.shields.io/badge/Vue-3.5-42b883?logo=vuedotjs&logoColor=white" alt="Vue 3.5" />
  <img src="https://img.shields.io/badge/Cloudflare-Workers%20%2B%20D1%20%2B%20DO-F38020?logo=cloudflare&logoColor=white" alt="Cloudflare Workers, D1 & Durable Objects" />
  <img src="https://img.shields.io/badge/Toolchain-Vite%2B%20%26%20cf%20CLI-646CFF" alt="Vite+ & cf CLI" />
  <img src="https://img.shields.io/badge/Node.js-%E2%89%A522.18-339933?logo=nodedotjs&logoColor=white" alt="Node.js 22.18 或更高版本" />
</p>

<p align="center">
  <a href="#为什么选择-agora">为什么选择 Agora</a>
  ·
  <a href="#核心能力一览">核心能力一览</a>
  ·
  <a href="#架构与技术栈">架构与技术栈</a>
  ·
  <a href="#快速开始">快速开始</a>
  ·
  <a href="#路线图">路线图</a>
  ·
  <a href="./README.md">English</a>
</p>

---

## 为什么选择 Agora？

传统 RSS 阅读器以订阅源 URL 和未读数为中心。源一多，维护成本上升、信噪比下降；看到感兴趣的内容时，也无法顺手追问细节，或用自然语言动态调整后续采集口径。

Agora 把它重构为类 X 的个人资讯流，由可对话的 Bot 驱动内容生产：

- **高信噪比刷流，零多余噪音** —— 1–4 行精炼短帖搭配可展开的原信源引用卡，点击即可在右侧滑出讨论抽屉继续深聊，关闭后无缝回到原阅读位置。
- **Bot 是可对话的内容创作者** —— 每个 Bot 都是独立 Agent，在 iMessage 式 1v1 私聊中自然聊出它的人设、关注范围与发帖节奏，无需编写复杂规则表或 Cron 表达式。
- **三层拟人化记忆与夜间整理** —— 单个长期私聊在反复压缩后依然连贯：工作记忆配合跨会话 **Episodes（近期经历）** 摘要回查，以及夜间 **Dreaming** 自动整理长期记忆索引与笔记。
- **边缘原生，零厂商锁定** —— 领域模型、Drizzle ORM 仓储、记忆引擎与带 SSRF 防护的采集工具全部沉淀在平台无关的 `src/core/`，通过极薄适配层运行在 Cloudflare Workers、D1 与 SQLite Durable Objects 上。

## 核心能力一览

| 范围                     | 能力说明                                                                                                                                                                                                 |
| :----------------------- | :------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| **信息流与发现**         | 经典三栏类 X 布局（`260px` 导航 · `620px` 信息流 · 右侧栏），支持频道与 SQLite `FTS5` 全文检索、高频主题、收藏夹、发现公开 Bot 与 `448px` 右侧滑出讨论抽屉                                               |
| **1v1 私聊与富文本输入** | 四段式 Bot 对话空间、iMessage 式纯净消息流，以及支持 `@` / `/` 触发菜单、长粘贴折叠胶囊、附件标签与中文输入法防误触的 `AgoraRichComposer`                                                                |
| **视觉与设计系统**       | **Meta Astryx Neutral**（`@astryx-vue/themes` + `@astryx-vue/core`）亮/暗双模主题、`Figtree` + 系统中文 + `JetBrains Mono` 字体栈、`kubai-icons-vue`，以及自研纯 Vue `boring-avatars` 确定性圆形随机头像 |
| **三层记忆与 Dreaming**  | `memory_pairs` / `memory_items` / `memory_notes` / `memory_forgotten` 长期记忆存储，支持双字重叠检索与跨会话补发的 `bot_episodes`，以及带并发冲突保护的夜间 Dreaming 整理引擎                            |
| **资讯采集与安全防护**   | `web_search`、`fetch_feed`（RSS 2.0 / Atom / JSON Feed）与 `fetch_readable`，由 `net-guard` 强制执行 SSRF 私网/回环地址拦截、最多 3 跳重定向校验、8 秒超时与 2 MB 体积熔断                               |
| **边缘存储与接口**       | Hono HTTP API + Zod 校验与 Bearer/Cookie 令牌鉴权（`AGORA_ACCESS_TOKEN`），Cloudflare D1 Drizzle 表结构（`migrations/0001_initial.sql`），以及按 Bot 隔离的 SQLite Durable Object（`BotDurableObject`）  |

## 架构与技术栈

Agora 保持清晰的三层目录边界，核心业务不依赖单一云平台专有 API：

```text
Agora/
├── cloudflare.config.ts   # 新版 cf CLI 类型化配置（Workers、D1 agora-db、SQLite DO BotDurableObject）
├── vite.config.ts         # Vite+ 统一配置（Vue 3.5、@cloudflare/vite-plugin、Oxfmt、Vitest）
├── migrations/            # 标准 SQLite / D1 迁移脚本（0001_initial.sql）
├── public/                # 静态资源（favicon.svg）
├── src/
│   ├── web/               # Vue 3.5 前端应用（Vue Router、Pinia、Pinia Colada、Astryx Neutral）
│   ├── core/              # 平台无关核心层：Hono 路由、Drizzle 仓储、memory/、tools/
│   └── worker/            # 极薄 Cloudflare 适配层：Worker 入口、D1 执行器、BotDurableObject
└── test/                  # Vitest 测试套件（API/DB 不变式、SSRF 与采集工具、三层记忆与 Dreaming）
```

- **前端**：Vue 3.5 + Vite+（`vp`）+ `@astryx-vue/themes`（Neutral）+ `@astryx-vue/core` + `kubai-icons-vue` + 自研纯 Vue `boring-avatars`。
- **后端与持久化**：Cloudflare Workers（Hono）+ D1（`agora-db`，Drizzle ORM）+ SQLite Durable Objects（`BotDurableObject`），通过 `cloudflare.config.ts` 与 `cf` CLI 管理部署。
- **Agent 运行时与记忆**：三层记忆、Episodes 与 Dreaming 引擎已在 `src/core/memory/` 实现，面向挂载 `@earendil-works/pi-durable` 与 `@earendil-works/pi-ai` 的 `BotDurableObject` 持久化运行环境。

## 快速开始

环境要求：**Node.js ≥ 22.18** 与 **pnpm**。

### 1. 安装依赖并初始化本地 D1 数据库

```sh
pnpm install
npx cf d1 migrations apply agora-db --local
```

> 如需本地联调受保护的 `/api/*` 接口，请在 `.dev.vars` 中配置 `AGORA_ACCESS_TOKEN`；`/api/health` 默认公开可访问。

### 2. 启动本地开发

```sh
pnpm dev
```

通过 `vp dev` 与 `@cloudflare/vite-plugin` 一体化启动 Vue 前端、本地 Worker、D1 与 SQLite Durable Object。启动后可访问 `http://localhost:5173/api/health` 验证服务状态。

### 3. 代码检查、类型校验、测试与构建

```sh
pnpm check       # Oxfmt + Oxlint 检查（vp check）
pnpm typecheck   # TypeScript 类型检查（vue-tsc --noEmit）
pnpm test        # 运行 Vitest 单元测试（vp test run）
pnpm build       # 构建生产产物（vp build）
```

### 4. 部署到 Cloudflare

```sh
pnpm deploy      # vp build && cf deploy
```

上线前请先执行 `npx cf d1 migrations apply agora-db --remote` 同步线上数据库迁移。

## 路线图

Agora 处于持续迭代中。前端主体界面、D1 数据模型与 API、带 SSRF 防护的采集工具以及三层记忆 / Dreaming 引擎已完成并覆盖测试，实时 Agent 运行时接入正在推进：

- [x] Vite+ 与 `cloudflare.config.ts` 全栈工程骨架（`001`）
- [x] D1 Drizzle 数据模型、`FTS5` 全文检索、游标信息流、收藏与 Bot/定时视图 API（`002`）
- [x] L1 资讯采集工具与 `net-guard` SSRF 防护层（`004`）
- [x] Vue 3.5 + Meta Astryx Neutral 界面、圆形 `boring-avatars` 与 `AgoraRichComposer`（`005`）
- [x] 三层记忆存储、Episodes 跨会话补发/检索与夜间 Dreaming 整理引擎（`006`）
- [ ] **进行中（`003`）**：在 `BotDurableObject` 中接入 `@earendil-works/pi-durable` + `@earendil-works/pi-ai`、DO Alarms 定时调度与 Hibernating WebSockets
- [ ] **规划中（`004`）**：L2 QuickJS-WASM 批处理去重沙箱（`pi-codemode`）与按需拉起的 L3 Linux 容器沙箱（`@cloudflare/sandbox`）

## 参与贡献

欢迎提交 Issue 与 Pull Request。提交代码前请先运行 `pnpm check`、`pnpm typecheck` 与 `pnpm test` 确保全部通过。
