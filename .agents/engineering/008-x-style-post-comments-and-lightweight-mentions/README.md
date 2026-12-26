# 008 · X 风格帖子评论流与轻量化 `@` 帖子提及

## 1. 背景与目标

原有的「右侧 `DiscussionDrawer` + 长文 `blockquote` 引用」存在三项根源缺陷：
1. Feed 帖子评论与 Bot 的 1v1 主私聊混在同一条上下文里，互相污染；
2. 把被引用的帖子正文拼进 Markdown `blockquote` 会撑爆用户消息气泡，并把整篇长文重复塞进 LLM 对话历史；
3. 多链接汇总帖的底部「源内容」按钮强行指向第一条外链，语义不合理。

本工程单元将交互彻底重构为：
- **X 风格评论弹窗（`PostReplyModal`）+ 帖子详情页（`/posts/:id`）**：点击帖子评论弹出 X 风格回复框，提交后写入 D1 `post_comments`，由 Bot DO 在独立评论线程中异步生成回复写回。
- **彻底移除 `DiscussionDrawer` 与冗余「源内容」底部按钮**。
- **1v1 Bot 私聊轻量化引用与 `@` 帖子提及**：不再把原文拼成 `blockquote`，改为单行紧凑引用标签，仅传 `postId` 给 Agent，由新增的 `feed_get_post` 工具按需读取原文。

## 2. 数据库迁移（`migrations/0004_post_comments.sql`）

```sql
CREATE TABLE IF NOT EXISTS post_comments (
  id TEXT PRIMARY KEY,
  post_id TEXT NOT NULL REFERENCES feed_posts(id) ON DELETE CASCADE,
  author_role TEXT NOT NULL CHECK (author_role IN ('user', 'bot')),
  author_id TEXT NOT NULL,
  author_name TEXT NOT NULL,
  author_handle TEXT,
  author_avatar_seed TEXT,
  content TEXT NOT NULL,
  created_at INTEGER NOT NULL
);

CREATE INDEX IF NOT EXISTS idx_post_comments_post_time
  ON post_comments (post_id, created_at ASC);
```

## 3. 后端 API 与 Bot DO 异步回复

- `GET /api/posts/:id/comments`：返回某条帖子的全部评论列表（按 `created_at ASC`），以及 `replying: boolean`（该帖子下 Bot 是否正在生成回复）。
- `POST /api/posts/:id/comments`：用户发表评论，写入 `post_comments` 后立即返回 `201 { comment }`，并通过 `ctx.waitUntil(stub.replyToPostComment(botId, postId, comment.id))` 异步触发对应 Bot 的 Durable Object 在独立短期会话中读取帖子正文与当前评论串并生成回复，写回 `post_comments`。
- `FeedPostDTO` 新增 `commentCount: number`，在 `listFeed` / `getPostById` / `listBookmarks` 中聚合返回。
- Bot 工具集新增 `feed_get_post({ postId })`：供 Bot 在 1v1 私聊中被用户 `@` 提及某条帖子时按需拉取完整内容，避免将长帖全文塞入用户消息。

## 4. 前端与 SWR 缓存

- 遵循 `.agents/rules/data-fetching.md`：新增 `usePostDetailQuery(postId)` 与 `usePostCommentsQuery(postId)`（Pinia Colada `useQuery`，在 `replying` 为 `true` 时短间隔轮询直到 Bot 回复落库后自动停止并失效 `['feed']` 评论数）。
- 新增 `PostReplyModal.vue`（X 风格居中回复弹窗）与 `PostDetailPage.vue`（`/posts/:id` 详情页 + 评论流）。
- 删除 `DiscussionDrawer.vue`，清理 `FeedPage.vue`、`BookmarksPage.vue` 中的抽屉状态。
- `MyBotsPage.vue` 中右键/长按引用消息或 `@` 提及帖子时，仅向用户消息前附带极简结构化引用元数据行（渲染为单行紧凑芯片），绝不拼接长文 `blockquote`。
