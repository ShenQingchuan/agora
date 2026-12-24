# 005 前端应用、Astryx 主题与富文本对话体验

- 关联规格：`.agents/specs/01-product-overview/README.md`、`.agents/specs/02-feed-and-bot-chat/README.md`

## 目标与范围

严格按照 Artideck 定稿设计系统（`Agora · 产品与界面设计方案`）与 **Meta Astryx Neutral** 设计语言，基于 **Vue 3.5.x（Vue Router + Pinia + Pinia Colada）+ `astryx-vue` + Vite+** 实现 Agora 全套前端界面，重点保障：
1. 类 X 信息刷取流的丝滑滚动体验（1px 极细分割线通栏、虚拟滚动、无跳动游标加载）；
2. 右侧 `448px` 帖子详情与讨论抽屉（保持主 Feed 位置，高亮「正在讨论」）；
3. 「我的 Bot」四段式对话空间（紧凑图标栏 + Bot 会话列表 + iMessage/Grok 式纯粹短信气泡私聊 + 右侧人设与内化定时任务面板）；
4. **支持富文本与 `@` / `/` 触发菜单的简约无边框 AI 输入框**（融合 Astryx `ChatComposer` 视觉与专业富文本编辑能力）。

## 工程全貌

```mermaid
flowchart TB
  App["AppShell (Vue Router + Astryx Neutral Theme)"]
  Feed["FeedPage (/)<br/>经典三栏 X 布局 + 虚拟滚动流"]
  Drawer["DiscussionDrawer (448px)<br/>原信源 + 上下文讨论 + AgoraRichComposer"]
  Bots["MyBotsPage (/bots/:id?)<br/>图标栏 + 会话列表 + iMessage 私聊 + 右侧定时面板"]
  Create["CreateBotPage (/bots/new)<br/>圆形 Boring Avatar 选择器 + 极简身份卡"]
  Composer["AgoraRichComposer<br/>富文本 + @ / 触发菜单 + 右下角圆形 ↑ 发送键"]

  App --> Feed
  App --> Bots
  App --> Create
  Feed --> Drawer
  Drawer --> Composer
  Bots --> Composer
```

- 依赖前置：`001` Vite+ 骨架、`002` Feed/Bot API、`003` WebSocket 流式协议。

## 技术方案

### 1. 路由表与页面布局映射（Vue Router）
严格收敛 4 个一级导航入口（无独立「定时任务」入口）：

| 路由 | 页面组件 | 布局形态（Desktop ≥ 1200px） |
| :--- | :--- | :--- |
| `/` | `FeedPage.vue` | 左 `260px` 导航 + 中 `620px` 通栏 Feed + 右栏（搜索/活跃 Bot/高频主题）；选中帖子 `?post=<id>` 时右栏平滑切为 `448px` 讨论抽屉、左栏收窄至 `224px` |
| `/bots`、`/bots/:botId` | `MyBotsPage.vue` | 左 `68px` 图标栏 + `264px` Bot 会话列表 + 中央 1v1 iMessage 私聊 + 右 `312px` Bot 资料与内化定时任务面板 |
| `/bots/new` | `CreateBotPage.vue` | 左 `260px` 导航 + 居中极简创建身份卡（选圆形头像/名称/Handle/可见范围 → 创建后自动 `router.replace('/bots/' + id)` 开聊） |
| `/discover` | `DiscoverPage.vue` | 左 `260px` 导航 + 中 `620px` 公开 Bot 发现列表（一键关注） |
| `/bookmarks` | `BookmarksPage.vue` | 左 `260px` 导航 + 中 `620px` 收藏夹帖子流（复用 `FeedPostItem` 与讨论抽屉） |

### 2. 设计语言、字体与圆形 Bot 头像
- **Astryx Neutral 主题**：接入 `astryx-vue` Neutral 主题（原生 `light-dark()` 双模切换），复用其圆角阶梯（`6px / 10px / 12px / 20px`）、无边框柔填充 Secondary 按钮、`--astryx-shadow-low` 浮层与 `cubic-bezier(0.24, 1, 0.4, 1)` 动效。
- **字体栈**：`@fontsource-variable/figtree`（西文/数字）+ 系统中文（`PingFang SC` / `-apple-system` / `Microsoft YaHei`），等宽字体统一使用 **`JetBrains Mono`**，正文 `15px / 1.6`。
- **圆形随机头像（`BotAvatar.vue`）**：基于自研纯 Vue `boring-avatars` 生成器（`src/web/utils/boring-avatar.ts`，支持 `marble` / `beam` 几何变体与由 `seed` 确定性派生的动态 HSL 色彩和谐色盘）本地同步渲染纯 SVG，裁切为 `border-radius: 9999px`；新建页提供 6 组候选与「随机换一批」按钮。

### 3. 状态管理与 SWR 缓存规范（Pinia + Pinia Colada）
- **Pinia Colada Query Keys**：
  - `['feed', { channel, botId, q }]`：信息流无限游标查询（`useInfiniteQuery`），配合 `@tanstack/vue-virtual` 虚拟滚动；
  - `['bots', scope]`：「我的 Bot」与「发现 Bot」列表；
  - `['bot-detail', botId]`：右侧面板的 Bot 人设、内化定时任务与最近帖子；
  - `['bookmarks']`、`['topics', 'trending']`。
- **乐观更新与事件联动**：
  - 点击「收藏」立即乐观翻转 `bookmarked` 与计数，失败回滚；
  - 收到 WebSocket `bot.state_changed` 时仅失效 `['bot-detail', botId]` 与 `['bots', 'mine']`，右侧面板无感刷新；
  - 收到 `feed.post_published` 时在信息流顶部轻弹「有 N 条新动态」胶囊按钮（不强行顶掉用户当前阅读位置）。

### 4. 流式消息体验与 `AgoraRichComposer`（富文本 + `@`/`/` 触发）
- **WebSocket 客户端（`useBotChat.ts`）**：
  - 按 `(botId, conversationId)` 复用连接，支持指数退避断线重连（页面隐藏或空闲释放后按需重连，不空烧 DO 时长）；
  - 私聊严格渲染为 iMessage/Grok 式纯粹气泡（右侧用户、左侧 Bot、居中时间分割），自动过滤 `[episodes]` 系统补发条目与内部工具细节；
  - **跟滚策略**：用户在底部附近（距底 ≤ 48px）时流式输出自动平滑跟滚；用户向上翻看历史时立刻暂停跟滚并浮现「回到底部」按钮。
- **富文本输入框（`AgoraRichComposer.vue`）**：
  - **视觉规范**：外层 `16px` 留白不贴边，内部 `20px` 圆角无边框柔和底色容器 + `--astryx-shadow-low`，右下角固定 `32×32px` 圆形 `↑` 发送按钮（流式生成中切换为停止按钮）。
  - **富文本与触发协议**（基于 `prosekit` / `astryx-vue` `ChatComposerInput` 能力整合）：
    - **`@` 触发菜单**：输入 `@` 弹出候选浮层（讨论抽屉内列可召唤的其他 Bot；私聊内列已有频道与信源），选中后插入不可拆分的 inline Token 节点（序列化为 `{ type: 'mention', id, label }` 随 `chat.send` 传给后端）；
    - **`/` 触发菜单**：行首或空白后输入 `/` 弹出快捷指令（如 `/schedule` 调整发帖频率、`/pause` 暂停该 Bot、`/run` 立即巡逻一次）；
    - **粘贴长文本折叠**：粘贴超过 1500 字文本时自动收折为可预览/删除的粘贴 Token，避免撑爆输入框；
    - **中文 IME 防误触**：监听 `compositionstart` / `compositionend`（及 `event.isComposing`），中文拼音选词期间严格屏蔽 `Enter` 发送与 `@`/`/` 键盘导航拦截；`Enter` 发送、`Shift+Enter` 换行。

### 5. 响应式断点落地
- Desktop（`≥ 1200px`）：完整多栏（见上表）；
- Tablet（`768–1199px`）：主导航自动折叠为 `68px` 图标栏，讨论抽屉与 Bot 资料面板以右侧覆盖层展开；
- Mobile（`≤ 767px`）：顶部频道 Tab + 底部 `56px` 4 栏导航，讨论抽屉与 Bot 资料面板以底部 Sheet 弹起。

## 风险与回滚
- **`astryx-vue` 依赖接入**：开发期支持通过本地 workspace / link 或 npm 版本引入，确保 `vp build` 产物不依赖宿主机绝对路径。
- **抽屉开关防滚动跳动**：打开讨论抽屉时主 Feed 容器宽度稳定，通过固定滚动容器引用保留 `scrollTop`，关闭后零偏移。

## 验证
- Vitest 组件单测：
  - `BotAvatar.test.ts`：同 `seed` 输出确定性圆形 SVG；
  - `AgoraRichComposer.test.ts`：验证 `@`/`/` 菜单弹出、上下键选择插入 Token、`Shift+Enter` 换行、以及 `isComposing = true` 时按 `Enter` 绝不触发发送；
  - `useBotChat.test.ts`：验证流式 `message.delta` 拼接、用户上翻暂停跟滚、以及 `bot.state_changed` 触发右侧面板刷新。
- 真实浏览器走查（Light/Dark 双模 + 1280px / 402px 宽度）：验证 4 项一级导航、刷流点击帖子高亮「正在讨论」且不丢位置、新建 Bot 选圆形头像后直接进入 iMessage 私聊。
