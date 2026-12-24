import type { AgoraAuth } from './better-auth'
import type { SqlExecutor } from './db/types'
import { Hono } from 'hono'
import { z } from 'zod'
import { verifyAccessToken } from './auth'
import { AgoraRepository } from './db/repositories'

export interface BotActorGateway {
  ping: (botId: string) => Promise<{ ok: true; botId: string; storageReady: boolean }>
  onScheduleChanged?: (botId: string) => Promise<void>
  onBotDeleted?: (botId: string) => Promise<void>
}

export interface AgoraAppDeps {
  version: string
  getAccessToken: () => string | undefined
  auth?: AgoraAuth
  sql?: SqlExecutor
  botActors?: BotActorGateway
}

interface AuthUser {
  id: string
  name: string
  email: string
}

const createBotSchema = z.object({
  name: z.string().trim().min(1).max(40),
  handle: z
    .string()
    .trim()
    .regex(/^[a-z0-9][a-z0-9-]{1,31}$/),
  avatarSeed: z.string().trim().min(1).max(80),
  visibility: z.enum(['public', 'private']).default('private'),
  defaultChannel: z.string().trim().min(1).max(32).optional(),
})

const updateBotSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  avatarSeed: z.string().trim().min(1).max(80).optional(),
  visibility: z.enum(['public', 'private']).optional(),
})

const updateScheduleSchema = z.object({
  status: z.enum(['active', 'paused', 'cancelled']),
})

function requireRepo(sql: SqlExecutor | undefined): AgoraRepository | undefined {
  return sql ? new AgoraRepository(sql) : undefined
}

export function createAgoraApp(deps: AgoraAppDeps): Hono<{ Variables: { user: AuthUser } }> {
  const app = new Hono<{ Variables: { user: AuthUser } }>()

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      service: 'agora',
      version: deps.version,
      time: new Date().toISOString(),
    })
  })

  // Mount Better Auth endpoints (/api/auth/*)
  if (deps.auth) {
    app.on(['GET', 'POST'], '/api/auth/*', (c) => deps.auth!.handler(c.req.raw))
  }

  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health' || c.req.path.startsWith('/api/auth/')) {
      return next()
    }

    if (deps.auth) {
      const session = await deps.auth.api.getSession({ headers: c.req.raw.headers })
      if (session?.user) {
        c.set('user', {
          id: session.user.id,
          name: session.user.name,
          email: session.user.email,
        })
        return next()
      }
    }

    const authorizedByToken = verifyAccessToken(
      deps.getAccessToken(),
      c.req.header('authorization'),
      c.req.header('cookie'),
    )
    if (authorizedByToken) {
      c.set('user', { id: 'owner', name: 'Owner', email: 'owner@agora.local' })
      return next()
    }

    return c.json({ error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } }, 401)
  })

  app.get('/api/me', (c) => {
    const user = c.get('user')
    return c.json({ user })
  })

  app.get('/api/bots/:botId/ping', async (c) => {
    const botId = c.req.param('botId')
    if (!deps.botActors) {
      return c.json(
        { error: { code: 'ACTOR_UNAVAILABLE', message: 'Bot actor gateway is not configured.' } },
        503,
      )
    }
    const result = await deps.botActors.ping(botId)
    return c.json(result)
  })

  // --- Feed & Bookmarks ---
  app.get('/api/feed', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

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

  app.get('/api/posts/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const user = c.get('user')
    const post = await repo.getPostById(c.req.param('id'), user.id)
    if (!post) return c.json({ error: { code: 'NOT_FOUND', message: 'Post not found.' } }, 404)
    return c.json({ post })
  })

  app.post('/api/posts/:id/bookmark', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const user = c.get('user')
    const ok = await repo.addBookmark(user.id, c.req.param('id'))
    if (!ok) return c.json({ error: { code: 'NOT_FOUND', message: 'Post not found.' } }, 404)
    return c.json({ bookmarked: true })
  })

  app.delete('/api/posts/:id/bookmark', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const user = c.get('user')
    await repo.removeBookmark(user.id, c.req.param('id'))
    return c.json({ bookmarked: false })
  })

  app.get('/api/bookmarks', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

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

  app.get('/api/topics/trending', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const hours = Math.min(Math.max(1, Number(c.req.query('hours') ?? '24') || 24), 168)
    const limit = Math.min(Math.max(1, Number(c.req.query('limit') ?? '10') || 10), 30)
    const topics = await repo.listTrendingTopics(hours, limit)
    return c.json({ topics })
  })

  // --- Bots & Schedules ---
  app.get('/api/bots', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const user = c.get('user')
    const scope = c.req.query('scope') === 'discover' ? 'discover' : 'mine'
    const bots = await repo.listBots({ ownerId: user.id, scope })
    return c.json({ bots })
  })

  app.post('/api/bots', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = createBotSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid bot payload.',
            details: parsed.error.flatten(),
          },
        },
        400,
      )
    }

    const user = c.get('user')
    try {
      const bot = await repo.createBot({
        id: crypto.randomUUID(),
        ownerId: user.id,
        ...parsed.data,
      })
      return c.json({ bot }, 201)
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err)
      if (message.includes('UNIQUE')) {
        return c.json(
          { error: { code: 'HANDLE_TAKEN', message: 'Bot handle is already in use.' } },
          409,
        )
      }
      throw err
    }
  })

  app.get('/api/bots/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const user = c.get('user')
    const botId = c.req.param('id')
    const bot = await repo.getBotById(botId)
    if (!bot) return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404)

    const [schedules, recent] = await Promise.all([
      repo.listBotSchedules(botId),
      repo.listFeed({ userId: user.id, botId, limit: 3 }),
    ])
    return c.json({ bot, schedules, recentPosts: recent.items })
  })

  app.patch('/api/bots/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = updateBotSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid bot patch.',
            details: parsed.error.flatten(),
          },
        },
        400,
      )
    }
    const bot = await repo.updateBot(c.req.param('id'), parsed.data)
    if (!bot) return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404)
    return c.json({ bot })
  })

  app.delete('/api/bots/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const botId = c.req.param('id')
    const deleted = await repo.deleteBot(botId)
    if (!deleted) return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404)
    await deps.botActors?.onBotDeleted?.(botId)
    return c.body(null, 204)
  })

  app.patch('/api/bots/:id/schedules/:sid', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = updateScheduleSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid schedule patch.',
            details: parsed.error.flatten(),
          },
        },
        400,
      )
    }
    const botId = c.req.param('id')
    const schedule = await repo.updateScheduleStatus(botId, c.req.param('sid'), parsed.data.status)
    if (!schedule)
      return c.json({ error: { code: 'NOT_FOUND', message: 'Schedule not found.' } }, 404)
    await deps.botActors?.onScheduleChanged?.(botId)
    return c.json({ schedule })
  })

  return app
}
