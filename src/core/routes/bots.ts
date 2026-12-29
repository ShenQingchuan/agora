import type { AgoraAppDeps, AgoraHonoEnv } from './context'
import { Hono } from 'hono'
import { z } from 'zod'
import { DB_UNAVAILABLE_ERROR, providerEnum, requireRepo } from './context'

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
  modelProvider: providerEnum.nullable().optional(),
  modelId: z.string().trim().min(1).max(120).nullable().optional(),
})

const updateScheduleSchema = z.object({
  status: z.enum(['active', 'paused', 'cancelled']),
})

export function createBotsRoutes(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const app = new Hono<AgoraHonoEnv>()

  app.get('/bots/:botId/ping', async (c) => {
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

  app.get('/bots', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const user = c.get('user')
    const scope = c.req.query('scope') === 'discover' ? 'discover' : 'mine'
    const bots = await repo.listBots({ ownerId: user.id, scope })
    return c.json({ bots })
  })

  app.post('/bots', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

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
      void deps.botActors?.onBotCreated?.(bot.id).catch(() => undefined)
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

  app.get('/bots/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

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

  app.get('/bots/:id/history', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)
    if (!deps.botActors?.getRecentHistory) {
      return c.json(
        { error: { code: 'ACTOR_UNAVAILABLE', message: 'Bot actor gateway is not configured.' } },
        503,
      )
    }

    const user = c.get('user')
    const botId = c.req.param('id')
    const bot = await repo.getBotById(botId)
    if (!bot || bot.ownerId !== user.id) {
      return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404)
    }

    const rawLimit = Number(c.req.query('limit') ?? 50)
    const limit = Number.isFinite(rawLimit) ? Math.min(100, Math.max(1, Math.round(rawLimit))) : 50
    const page = await deps.botActors.getRecentHistory(botId, limit)
    c.header('Cache-Control', 'private, max-age=15')
    return c.json(page)
  })

  app.patch('/bots/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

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

  app.delete('/bots/:id', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

    const botId = c.req.param('id')
    const deleted = await repo.deleteBot(botId)
    if (!deleted) return c.json({ error: { code: 'NOT_FOUND', message: 'Bot not found.' } }, 404)
    await deps.botActors?.onBotDeleted?.(botId)
    return c.body(null, 204)
  })

  app.patch('/bots/:id/schedules/:sid', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo) return c.json(DB_UNAVAILABLE_ERROR, 503)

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
