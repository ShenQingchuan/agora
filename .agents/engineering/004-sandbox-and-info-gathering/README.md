# 004 资讯采集工具与分层沙箱

- 关联规格：`.agents/specs/01-product-overview/README.md`、`.agents/specs/02-feed-and-bot-chat/README.md`

## 目标与范围

为 Agora 的 Bot 提供高信噪比、低 Token 消耗的外部资讯采集与处理能力，并在 Cloudflare Workers Paid（\$5/月）环境下建立**三层分层工具与沙箱架构**：
1. **L1 轻量采集工具**：原生 `fetch` 抓取、RSS/Atom/JSON Feed 解析、网页正文提取与联网搜索（带严格 SSRF 防护与超时隔离）；
2. **L2 轻量代码编排沙箱（`@earendil-works/pi-codemode`）**：让 Bot 写短 JS 脚本在 QuickJS-WASM 沙箱内并行抓取、过滤、去重多源数据，避免原始脏数据进入主 LLM 上下文；
3. **L3 按需 Linux 容器沙箱（`@cloudflare/sandbox`）**：面向需要 Python、CLI 或复杂数据处理的高阶 Bot，按活跃秒数计费、闲时自动休眠。

## 工程全貌

```mermaid
flowchart TD
  Bot["Bot Actor (pi-durable)"]
  L1["L1 轻量工具<br/>web_search / fetch_feed / fetch_readable"]
  L2["L2 pi-codemode<br/>QuickJS-WASM 批处理过滤与去重"]
  L3["L3 @cloudflare/sandbox (按需)<br/>Cloudflare Containers 隔离 Linux 沙箱"]

  Bot -->|"单次检索 / 读原文"| L1
  Bot -->|"定时巡逻 10+ 信源去重"| L2
  L2 -->|"沙箱内并行调用白名单工具"| L1
  Bot -.->|"进阶 Python / CLI 任务"| L3
```

- 依赖前置：`003` Bot Actor 运行时就绪。

## 技术方案

### 1. L1 轻量资讯采集工具（Zod 入参/出参契约）

全部工具位于 `src/core/tools/gathering/`，通过可替换的 `SearchProvider` / `Fetcher` 接口注入，零平台绑定：

| 工具名 | 入参 Schema（Zod） | 返回结构与截断上限 |
| :--- | :--- | :--- |
| `web_search` | `{ query: string(1..200), recency?: 'day'\|'week'\|'month', limit?: number(1..10, default 5) }` | `{ results: { title, url, domain, snippet, publishedAt? }[] }`；接入可插拔 Provider（Tavily / Brave / Exa，通过 `SEARCH_API_KEY` 配置） |
| `fetch_readable` | `{ url: string(url), maxChars?: number(500..12000, default 6000) }` | `{ url, domain, title, markdown, truncated: boolean }`；剥离 `<script>`/`<style>`/`<nav>` 等噪声并按 `maxChars` 截断 |
| `fetch_feed` | `{ url: string(url), sinceHours?: number(1..168, default 24), limit?: number(1..30, default 15) }` | `{ feedTitle, items: { title, url, summary, publishedAt }[] }`；轻量解析 RSS 2.0 / Atom / JSON Feed |

**安全与稳健性硬约束（`src/core/tools/net-guard.ts`）**：
- **SSRF 拦截**：仅允许 `http:` / `https:` 协议；拒绝 `localhost`、`*.local`、IPv4 私网与特殊网段（`127.0.0.0/8`、`10.0.0.0/8`、`172.16.0.0/12`、`192.168.0.0/16`、`169.254.0.0/16`、`0.0.0.0/8`）及 IPv6 回环/链路本地/唯一本地地址（`::1`、`fe80::/10`、`fc00::/7`）；重定向（最多 3 跳）每一跳重新校验目标 URL。
- **单源超时与体积熔断**：单次请求超时 **8 秒**（`AbortSignal.timeout(8000)`），响应体流式读取超过 **2 MB** 立即中止；单源失败返回结构化 `{ ok: false, error }` 而非抛出未捕获异常，保证其余信源正常完成巡逻。

### 2. L2 `pi-codemode` 批处理编排（核心省 Token 引擎）

在定时巡逻或一次性多源调研场景中，Bot 通过 `@earendil-works/pi-codemode`（Workers 环境使用 `RemoteCodemodeSandbox`）将多步抓取折叠为单次 JS 脚本执行：
- **白名单暴露**：沙箱内仅注入 `tools.web_search`、`tools.fetch_readable`、`tools.fetch_feed` 以及 `text()` / `store` / `load`，**绝不暴露**写库或凭据类工具（发帖必须回到主模型审核后调用 `feed_publish_post`）。
- **执行限额（默认配置）**：
  - `timeoutMs: 25_000`（单次批处理硬超时 25 秒）；
  - `maxOutputTokens: 2_500`（回传给主模型的最终结果硬上限，防止大块原文回灌上下文）；
  - 沙箱内 `Promise.allSettled` 并行抓 10–20 个源，按时间过滤、URL 归一化与标题相似度去重后，只 `return` 精选出的 3–6 条候选摘要。

### 3. L3 `@cloudflare/sandbox` 进阶容器沙箱（按需启用）

仅当高阶 Bot 显式开启容器能力（如运行 Python 数据清洗、Git 仓库分析或外部 CLI）时挂载：
- 通过 `cloudflare.config.ts` 声明 Cloudflare Containers 绑定，采用稳定线 `@cloudflare/sandbox`（或升级 `@next` 时整体对齐对应容器镜像，不混用版本）；
- 调用模式：`const sandbox = getSandbox(env.Sandbox, botId)` → `await sandbox.exec(command)`，按 Bot 维度隔离工作目录并配置空闲自动休眠（如 5 分钟无调用即休眠）；
- **凭证隔离红线**：大模型 Key、搜索 Key 与用户凭证绝不注入容器环境变量，容器内如需访问外部受保护接口统一经 Worker 出站代理。

## 风险与回滚
- **外部站点反爬与不稳定**：`fetch_readable` 优先走轻量直连解析，必要时支持通过配置切换外置阅读器服务（如 Jina Reader API），无需改业务工具签名。
- **容器费用防护**：L3 默认对新 Bot 关闭，仅在显式开启时按需拉起，并强制配置空闲休眠与单条命令超时（30 秒）。

## 验证
- `net-guard.test.ts`：覆盖全部 SSRF 私网/回环/元数据 IP、非法协议、超 3 跳重定向与 2 MB 体积熔断单测；
- `gathering-tools.test.ts`：使用 mock HTTP 覆盖 RSS 2.0 / Atom / JSON Feed 解析、HTML 正文提取与单源超时隔离；
- `codemode.test.ts`：验证沙箱并行抓取 5 个模拟源并去重后，返回给主模型的文本体积显著小于原始网页总长，且无法越权访问非白名单工具。
