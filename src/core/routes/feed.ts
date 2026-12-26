import type { AgoraAppDeps, AgoraHonoEnv } from './context'
import { Hono } from 'hono'
import { z } from 'zod'
import { DB_UNAVAILABLE_ERROR, requireRepo } from './context'

const createCommentSchema = z.object({
  content: z.string().trim().min(1).max(4000),
})

export function createFeedRoutes(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const app = new Hono<AgoraHonoEnv>()

  app.get('/feed', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const limitRaw = Number(c.req.query('limit') ?? '20')
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.trunc(limitRaw)), 50) : 20
    const result = await repo.listFeed({
      userId: user.id,
      channel: c.req.query('channel') || undefined,
      botId: c.req.query('botId') || undefined,
      q: c.req.query('q') || undefined,
      cursor: c.req.query('cursor') || undefined,
      limit,
    })
    return c.json(result)
  })

  app.get('/posts/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const post = await repo.getPostById(c.req.param('id'), user.id)
    if (!post) return c.json({ error: { code: 'NOT_FOUND', message: 'Post not found.' } }, 404)
    return c.json({ post })
  })

  app.get('/posts/:id/comments', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const postId = c.req.param('id')
    const post = await repo.getPostById(postId, user.id)
    if (!post) return c.json({ error: { code: 'NOT_FOUND', message: 'Post not found.' } }, 404)

    const [comments, replying] = await Promise.all([
      repo.listPostComments(postId),
      deps.botActors?.isReplyingToPost?.(post.botId, postId).catch(() => false) ??
        Promise.resolve(false),
    ])
    return c.json({ comments, replying })
  })

  app.post('/posts/:id/comments', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const postId = c.req.param('id')
    const post = await repo.getPostById(postId, user.id)
    if (!post) return c.json({ error: { code: 'NOT_FOUND', message: 'Post not found.' } }, 404)

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = createCommentSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        { error: { code: 'VALIDATION_ERROR', message: 'Invalid comment content.' } },
        400,
      )
    }

    const comment = await repo.createPostComment({
      id: `cmt_${crypto.randomUUID().slice(0, 12)}`,
      postId,
      authorRole: 'user',
      authorId: user.id,
      authorName: user.name || 'You',
      content: parsed.data.content,
    })

    void deps.botActors
      ?.onPostCommentCreated?.(post.botId, postId, comment.id)
      .catch(() => undefined)
    return c.json({ comment }, 201)
  })

  app.post('/posts/:id/bookmark', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const ok = await repo.addBookmark(user.id, c.req.param('id'))
    if (!ok) return c.json({ error: { code: 'NOT_FOUND', message: 'Post not found.' } }, 404)
    return c.json({ bookmarked: true })
  })

  app.delete('/posts/:id/bookmark', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    await repo.removeBookmark(user.id, c.req.param('id'))
    return c.json({ bookmarked: false })
  })

  app.get('/bookmarks', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const limitRaw = Number(c.req.query('limit') ?? '20')
    const limit = Number.isFinite(limitRaw) ? Math.min(Math.max(1, Math.trunc(limitRaw)), 50) : 20
    const result = await repo.listBookmarks({
      userId: user.id,
      cursor: c.req.query('cursor') || undefined,
      limit,
    })
    return c.json(result)
  })

  app.get('/topics/trending', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const hours = Math.min(Math.max(1, Number(c.req.query('hours') ?? '24') || 24), 168)
    const limit = Math.min(Math.max(1, Number(c.req.query('limit') ?? '10') || 10), 30)
    const topics = await repo.listTrendingTopics(hours, limit)
    return c.json({ topics })
  })

  return app
}
