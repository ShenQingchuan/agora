# 007 个人设置中心、模型目录（models.dev）与 Bot 级模型切换

## 1. 目标与背景

为了让用户在 Agora 中完全掌控所用的模型与凭证，而无需修改环境变量或重启服务，本单元引入：

1. **个人设置中心（Personal Settings）**：支持在 UI 中按 Provider 配置并加密存储个人 API Key（BYOK）、管理个人常用模型库与全局默认模型、以及切换界面语言/主题。
2. **动态模型目录（`models.dev` + IndexedDB 6h 缓存 + `pi-ai` 兜底）**：前端动态拉取 `https://models.dev/api.json?type=all` 并在本地 IndexedDB 缓存 6 小时；按用户所选 Provider（如 `opencode-go`、`anthropic`、`openai`、`google`）动态过滤可用模型，展示上下文窗口、推理能力与价格元信息；若离线则自动回退到 `@earendil-works/pi-ai` 内置目录。
3. **Bot 级模型切换**：每个 Bot 可单独绑定 `modelProvider` / `modelId`（为空时自动回退到用户的全局默认模型，再回退到服务端默认配置）。
4. **配置缺失提示（Toast 而非持久化假消息）**：当用户向 Bot 发消息但尚未配置任何可用 API Key 时，服务端立即返回结构化 WebSocket 错误 `MISSING_MODEL_CONFIG`，**不向 Durable Object 会话历史写入任何假 Bot 回复**；前端弹出浮动 Toast 提示并提供一键打开「个人设置」入口。

---

## 2. D1 数据模型（`migrations/0003_user_model_settings.sql`）

### 2.1 `user_provider_credentials`（用户加密凭证）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `user_id` | `TEXT NOT NULL` | Better Auth 用户 ID |
| `provider` | `TEXT NOT NULL` | Provider 标识：`opencode-go` / `anthropic` / `openai` / `google` |
| `encrypted_api_key` | `TEXT NOT NULL` | Web Crypto `AES-GCM` 密文（`v1:<iv_b64>:<ct_b64>`） |
| `key_hint` | `TEXT NOT NULL` | 脱敏展示片段（如 `sk-...a1b2`），永不返回明文 |
| `updated_at` | `INTEGER NOT NULL` | 毫秒时间戳 |

主键：`(user_id, provider)`。加密密钥由 `BETTER_AUTH_SECRET` 通过 `SHA-256` 派生为 256-bit AES-GCM Key。

### 2.2 `user_model_preferences`（用户个人模型库与全局默认模型）

| 字段 | 类型 | 说明 |
| :--- | :--- | :--- |
| `user_id` | `TEXT PRIMARY KEY` | Better Auth 用户 ID |
| `default_provider` | `TEXT` | 全局默认 Provider |
| `default_model_id` | `TEXT` | 全局默认 Model ID |
| `saved_models_json` | `TEXT NOT NULL DEFAULT '[]'` | JSON 数组：`Array<{ provider: string; modelId: string; name: string }>` |
| `updated_at` | `INTEGER NOT NULL` | 毫秒时间戳 |

### 2.3 `bots` 表扩展

新增可空列：
- `model_provider TEXT`
- `model_id TEXT`

---

## 3. 模型解析与热更新链路

1. **凭证与模型优先级**（在 `BotDurableObject` 中执行）：
   - **API Key**：用户在 D1 `user_provider_credentials` 中配置的加密 Key 解密后优先；若未配置，则回退到 Worker 环境变量（`OPENCODE_API_KEY` 等）。
   - **生效模型**：`bot.modelProvider / bot.modelId` → `user_model_preferences.defaultProvider / defaultModelId` → Worker 默认模型（`opencode-go / glm-5.3-flash`）。
   - **动态模型兼容**：若用户在 `models.dev` 中选择了 `pi-ai` 内置静态列表尚未收录的新模型 ID，运行时在对应 Provider 中按标准 OpenAI/Anthropic/Google 协议兜底解析或直接透传给 `pi-ai`。
2. **缺失配置拦截**：
   - 当 `createAgoraModels(...)` 检测到目标 Provider 及全局均无可用 API Key 时，返回 `hasConfiguredProvider: false`。
   - `BotDurableObject.webSocketMessage` 在调用 `conv.submit(...)` 之前直接下发 `{ type: 'error', code: 'MISSING_MODEL_CONFIG', message }`，避免把报错写入持久对话记录。
3. **凭证/模型变更即时生效**：
   - 用户更新凭证、全局默认模型或单个 Bot 模型后，DO 侧通过比对配置指纹自动重建 `#harness`，无需重启或重建会话。

---

## 4. API 契约

- `GET /api/settings/models`：返回已配置 Provider 列表（含 `configured`、`keyHint`、`envConfigured`）、`defaultProvider`、`defaultModelId`、`savedModels` 以及内置 `fallbackCatalog`。
- `PUT /api/settings/credentials/:provider`：Body `{ apiKey: string }`，加密入库。
- `DELETE /api/settings/credentials/:provider`：删除该 Provider 个人凭证。
- `PUT /api/settings/model-preferences`：Body `{ defaultProvider?: string | null; defaultModelId?: string | null; savedModels?: SavedModelEntry[] }`。
- `PATCH /api/bots/:id`：扩展支持 `modelProvider?: string | null`、`modelId?: string | null`。

---

## 5. 前端交互设计

- **Toast 系统**：`useToast` + `ToastHost.vue` 挂载在 `App.vue` 根节点，提供带操作按钮的轻量浮层提示。
- **个人设置弹窗**：`PersonalSettingsDialog.vue` 由左侧导航栏底部「设置」入口或 Toast 快捷按钮唤起，支持 Provider 切换、API Key 配置、按当前 Provider 搜索/浏览 `models.dev` 模型并一键收藏/设为默认。
- **Bot 级模型选择器**：在 `MyBotsPage.vue` 聊天顶栏及右侧「设置」抽屉中展示当前 Bot 模型并支持下拉切换。
