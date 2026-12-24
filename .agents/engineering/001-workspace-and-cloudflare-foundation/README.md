# 001 Vite+ 一体化骨架与 Cloudflare 基础设施

- 关联规格：`.agents/specs/01-product-overview/README.md`

## 目标与范围

搭建 Agora 零历史包袱的现代全栈工程骨架，实现**前端、Hono API 与 Durable Objects 一体化本地开发与部署**，同时通过严格的分层边界保证核心业务代码不与单一云厂商深度耦合。

包含：
- VoidZero **Vite+（`vp`）** 一体化工具链（Vite 8、Rolldown、Vitest、Oxlint、Oxfmt、Vite Task）；
- 新版 Cloudflare **`cf` CLI + 类型化 `cloudflare.config.ts`**（不引入 `wrangler.jsonc` 或 `wrangler` 依赖）与 `@cloudflare/vite-plugin`；
- Hono HTTP 路由入口、鉴权中间件与环境变量契约；
- 三层目录结构与防厂商锁定边界。

不包含：D1 业务表与接口细节（见 `002`）、`pi-durable` 运行时与两层记忆细节（见 `003`）、前端交互实现（见 `005`）。

## 工程全貌

```mermaid
flowchart LR
  CLI["vp dev / vp check / vp test / cf deploy"]
  CFConfig["cloudflare.config.ts (D1 + DO Bindings)"]
  Web["src/web/<br/>Vue 3.5.x + Vue Router + Pinia + Pinia Colada + astryx-vue"]
  Worker["src/worker/<br/>Hono 入口 + CF Bindings + DO 壳子"]
  Core["src/core/<br/>100% 平台无关领域 / Drizzle Schema / pi-durable 业务"]

  CLI --> CFConfig
  CFConfig --> Web
  CFConfig --> Worker
  Worker --> Core
```

- 启动前置：开通 Cloudflare Workers Paid（\$5/月）并完成 `cf auth login`，随后初始化项目骨架并跑通 `vp check` / `vp test` / `vp dev`。

## 技术方案

### 1. 精确目录结构与职责边界

```text
Agora/
├── cloudflare.config.ts       # 新版 cf CLI 类型化配置（Worker 名称、D1、DO 绑定、nodejs_compat）
├── vite.config.ts             # Vite+ 统一配置（Vue 插件、@cloudflare/vite-plugin、Vitest、Oxlint/Oxfmt）
├── drizzle.config.ts          # Drizzle Kit（dialect: 'sqlite'，输出标准 SQL 迁移至 migrations/）
├── migrations/                # 标准 SQLite 迁移文件（由 cf d1 migrations apply 执行）
├── src/
│   ├── web/                   # Vue 3.5.x 稳定版（Vue Router + Pinia + Pinia Colada SWR + astryx-vue）
│   ├── core/                  # 【零 Cloudflare 依赖】领域类型、Drizzle Schema、Repositories、pi-durable Agent & Tools
│   └── worker/                # 【极薄 CF 适配层】Hono 入口、鉴权中间件、Env 绑定注入、BotDurableObject 导出
└── test/                      # 单元与集成测试（Vitest）
```

**强约束**：`src/core/` 目录下禁止出现 `cloudflare:workers`、`D1Database`、`DurableObjectState` 等任何平台专有类型，所有依赖通过接口注入。

### 2. Cloudflare 配置与 `cf` CLI 工作流
- **档位**：Cloudflare **Workers Paid（\$5/月）**（解锁 30s+ CPU、10 MB 包体、高额 D1/DO 额度与按需 Containers）。
- **核心 `cloudflare.config.ts` 绑定清单**：
  - `DB`：Cloudflare D1 数据库（`agora-db`）；
  - `BOT_ACTOR`：SQLite-backed Durable Object 绑定（类名 `BotDurableObject`，启用 `new_sqlite_classes` 迁移）；
  - `compatibility_flags`：`["nodejs_compat"]`，`compatibility_date` 锁定最新稳定日期；
  - 静态资源：由 `@cloudflare/vite-plugin` 托管 `dist/client`，未命中 `/api/*` 与 `/ws/*` 的路径统一回落至 `index.html`（SPA History 模式）。
- **常用 `cf` 命令**：
  - 本地开发：`vp dev`（或 `cf dev`）；
  - 迁移同步：`cf d1 migrations apply agora-db --local` / `--remote`；
  - 数据导出备份：`cf d1 export agora-db`；
  - 慢查询排查：`cf sql query`；
  - 线上发布：`vp build && cf deploy`（密钥通过 `--secrets-file` 注入，绝不入库）。

### 3. 环境变量与鉴权契约
| 变量名 | 用途 | 本地来源 | 线上来源 |
| :--- | :--- | :--- | :--- |
| `AGORA_ACCESS_TOKEN` | 个人访问鉴权令牌（支持 HttpOnly Cookie 会话或 Bearer Header） | `.dev.vars` | `cf deploy --secrets-file` |
| `LLM_PROVIDER_BASE_URL` / `LLM_API_KEY` | `pi-ai` 模型网关与密钥（绝不下发前端） | `.dev.vars` | `cf deploy --secrets-file` |
| `SEARCH_API_KEY` | 联网搜索工具密钥 | `.dev.vars` | `cf deploy --secrets-file` |

- `/api/health` 公开返回 `{ ok: true, version, time }`；
- 其余 `/api/*` 与 `/ws/*` 均经过 Hono 鉴权中间件校验；未认证返回 `401 { error: { code: 'UNAUTHORIZED', message } }`。

### 4. 防厂商锁定（Vendor Lock-in）三条边界
1. **HTTP 层**：全部路由注册在标准 Web `Request`/`Response` 的 Hono 实例上，迁移至 Node/Bun/Docker 仅替换约 10 行入口文件。
2. **数据层**：业务仅依赖 `src/core/db` 的标准 SQLite Drizzle Repository；随时可用 `cf d1 export` 导出完整 `.sql` 迁出。
3. **Agent 层**：所有对话、人设、记忆、定时与发帖工具写在 `src/core/agent`，`src/worker/bot-do.ts` 仅保留挂载 `openDurableObjectSqliteStorage`、Alarm 与 WebSocket 的薄壳。

## 风险与回滚
- **Vite+ 与 `@cloudflare/vite-plugin` 协同**：初始化骨架时优先用最小 Hello World 路由 + 一个最小 DO 验证 `vp dev` / `vp build` / `cf deploy` 闭环，确认无兼容问题后再引入业务代码。
- **`cf` CLI Beta 演进**：个别尚未覆盖的观测命令（如实时日志 tail）按官方指引临时用 `npx wrangler tail <worker>` 兜底，但不在仓库安装 Wrangler 或建 Wrangler 配置文件。

## 验证
- `vp check`（Oxfmt + Oxlint + Typecheck）0 错误；
- `vp test` 跑通 `/api/health` 与鉴权中间件（无 Token 返回 401、带正确 Token 返回 200）测试；
- `vp dev` 本地启动后，浏览器可打开 Vue 3.5.x 页面且 `/api/health` 返回 200。
