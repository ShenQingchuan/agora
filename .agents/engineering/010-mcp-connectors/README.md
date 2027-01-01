# 010 Bot MCP 连接器全量实现（D1 + pi-mcp + OAuth 2.1 + 前端工作区）

- 状态：done
- 关联规格：`.agents/specs/04-mcp-connectors/README.md`
- 关联产品卡片：无

## 目标与范围

在 Agora 中完整落地远程 Streamable HTTP MCP 连接器能力，实现内置公共目录、自定义连接器（JSON 导入 / 手动配置 / 跨 Bot 导入 / 复制 / 编辑 / 删除）、全局与按 Bot 作用域（`global` / `bots` / `bot_shared`）、标准 MCP OAuth 2.1 与重授提醒，以及 Bot Durable Object 侧基于 `@earendil-works/pi-mcp` 的动态工具发现、SWR 缓存与状态提示注入。

**范围内**：
- D1 迁移 `migrations/0007_connectors.sql`（`user_connectors`、`connector_bot_bindings`）；
- 核心模块 `src/core/connectors/`（目录、URL/Header 校验与 JSON 解析、AES-GCM 凭证存取、D1 Repository、`@earendil-works/pi-mcp` 客户端与 SWR/预算/冷却运行时、MCP OAuth 2.1 策略、跨 Bot 导入服务、OAuth 回调页）；
- HTTP 路由 `src/core/routes/connectors.ts`；
- Bot Actor 集成 `src/core/actor/connector-extension.ts` 与 `src/worker/bot-do/{harness.ts,bot-do.ts,schedules.ts}`；
- 前端组件 `src/web/components/connectors/*`、`src/web/composables/useConnectors.ts`、`src/web/utils/connector-*.ts`、`BotListPane.vue`、`BotProfileDrawer.vue`、`MyBotsPage.vue`、`AppShell.vue`、`router.ts` 与中英双语 i18n。

**明确不做**：
- 不接入本地 `stdio` / 旧版 `sse` MCP，不引入任何企业私有服务或内网硬编码配置。

## 工程全貌

已全量落地并部署上线：
1. **Spec 与设计稿**：`.agents/specs/04-mcp-connectors/README.md`（`shipped`）与 Boss Artifact 交互原型（`.agents/specs/04-mcp-connectors/artifacts/connectors-ui/`）。
2. **数据与后端**：安装 `@earendil-works/pi-mcp@1.12.0`，落地 `migrations/0007_connectors.sql`（已应用至远端 `agora-db`），实现 `src/core/connectors/{builtin-catalog,config,mcp-client,oauth-callback,repo,runtime,service,views,types}.ts` 与 `src/core/routes/connectors.ts`。
3. **Bot 运行时**：新增 `src/core/actor/connector-extension.ts`，接入 `src/worker/bot-do/harness.ts` 与 `src/worker/bot-do.ts`，在每次 `chat.send` 与定时任务触发前动态刷新工具集与 `【已接入的连接器】` 状态提示段落。
4. **前端工作区**：实现 `src/web/utils/connectors.ts`、`src/web/composables/useConnectors.ts` 与 `src/web/components/connectors/*` 全部组件，接入 `BotListPane.vue`（`Bot | 技能 | 连接器`）、`BotProfileDrawer.vue`、`MyBotsPage.vue`、`AppShell.vue`、`router.ts` 及中英双语 i18n。

## 技术方案

### 1. D1 表结构（`migrations/0007_connectors.sql`）
- `user_connectors`：
  - `id TEXT PRIMARY KEY`、`owner_id TEXT NOT NULL`、`builtin_id TEXT`（内置项唯一标识，`(owner_id, builtin_id)` 唯一索引保证幂等）
  - `name TEXT NOT NULL`、`description TEXT NOT NULL DEFAULT ''`、`server_url TEXT NOT NULL`、`homepage_url TEXT NOT NULL DEFAULT ''`、`icon_url TEXT NOT NULL DEFAULT ''`
  - `auth_type TEXT NOT NULL`（`none` | `headers` | `mcp-oauth`）、`scope TEXT NOT NULL DEFAULT 'global'`（`global` | `bots` | `bot_shared`）
  - `client_name TEXT`、`oauth_scope TEXT`、`status TEXT NOT NULL DEFAULT 'disconnected'`（`connected` | `disconnected` | `reauth_required` | `pending`）
  - `account_name TEXT`、`encrypted_headers TEXT`、`encrypted_oauth_state TEXT`、`expires_at INTEGER`、`connected_at INTEGER`、`created_at INTEGER NOT NULL`、`updated_at INTEGER NOT NULL`
- `connector_bot_bindings`：
  - `connector_id TEXT NOT NULL`、`bot_id TEXT NOT NULL`、`enabled INTEGER NOT NULL DEFAULT 1`、`created_at INTEGER NOT NULL`、`updated_at INTEGER NOT NULL`
  - `PRIMARY KEY (connector_id, bot_id)`，外键级联删除。

### 2. 运行时与 `pi-durable` 工具注入
- `McpConnectorClient`（基于 `@earendil-works/pi-mcp`）：
  - `listTools` 支持 `60s` fresh / `30m` stale SWR 缓存；
  - `callTool` 执行 120s 超时、结果截断（`limitMcpContent` + `toLlmContent`）；
- `ConnectorRuntimeService`：
  - 单连接器发现预算 `1200ms`（超时降级后台预热）+ `30s` 远端错误冷却；
  - OAuth 遇到 `McpOAuthAuthorizationRequiredError` / 401 时标为 `reauth_required` 并返回明确重授提示。
- `ConnectorExtensionManager`（`src/core/actor/connector-extension.ts`）：
  - 固定扩展名 `'agora-user-connectors'` 安装在 Bot DO 的 `pi-durable` `Registry`；
  - 每次 `chat.send` / 定时任务执行前调用 `refresh()` 更新工具集合与 `【已接入的连接器】` 系统提示段落；全部远程工具标记 `replay: 'unsafe'`。

### 3. 前端信息架构与 Pinia Colada SWR
- 路由扩展：`/bots/connectors` 与 `/bots/connectors/:connectorId`；`BotListPane` 顶部切换 `Bot | 技能 | 连接器`；
- 全局目录与详情管理：`BotConnectorsPane.vue`（桌面双列紧凑卡片 + 详情管理切换）、`ConnectorCard.vue`、`ConnectorManagePanel.vue`、`ConnectorCatalogDialog.vue`（供 Bot 设置抽屉点击某专属连接器直接打开独立管理弹窗，`closeOnBack` 返回即关闭）；
- 自定义表单弹窗：`ConnectorCustomForm.vue`（三 Tab：JSON 批量导入 `ConnectorJsonPreview.vue` / 手动填写 `ConnectorHeadersEditor.vue` + `ConnectorScopePicker.vue` / 从其他 Bot 导入 `ConnectorImportFromAgents.vue`）；
- Bot 资料抽屉：`BotConnectorsSection.vue`（5.5 行限高滚动、名称点开管理弹窗、复制按钮、开关、全局生效提示）；
- 全局重授浮条：`ConnectorReauthNotice.vue` 挂载在 `AppShell.vue`，配合 `useConnectors.ts` 的 `BroadcastChannel` + `postMessage` + 窗口关闭轮询。

## 风险与回滚

- **Workers 兼容性**：验证 `@earendil-works/pi-mcp` 在 Cloudflare Workers（`nodejs_compat`）下无 Node 专属 API 报错；URL IP 校验使用纯正则/Web 兼容解析替代 `node:net` `isIP` 确保零兼容风险。
- **D1 迁移回滚**：新增两张独立表，不修改任何现有表结构，零存量破坏风险。

## 验证

- 单测：`test/connectors.test.ts`（4/4 通过）及全仓测试套件（10 个测试文件 / 46 个测试全部通过）。
- 质量校验：`pnpm exec vp check --fix`（0 警告 0 错误）、`pnpm typecheck`（0 错误）、`pnpm i18n:check`（0 错误）、`pnpm build` 通过。
- 远端迁移与上线：`0007_connectors.sql` 已应用至远端 D1 `agora-db`，已部署至 `https://agora.dokduk.cc`（Worker Version `d25ae7b6-814e-4456-9936-294d579af050`），`/api/health` 返回 `{"ok":true}`。
