import type { AgoraAuth } from './better-auth'
import type { SqlExecutor, SupportedModelProvider } from './db/types'
import { Hono } from 'hono'
import { z } from 'zod'
import { getBuiltinFallbackCatalog, SUPPORTED_MODEL_PROVIDERS } from './actor/models'
import { verifyAccessToken } from './auth'
import { decryptSecret, encryptSecret, maskApiKey } from './crypto/secret-box'
import { AgoraRepository } from './db/repositories'

export interface BotActorGateway {
  ping: (botId: string) => Promise<{ ok: true; botId: string; storageReady: boolean }>
  onBotCreated?: (botId: string) => Promise<void>
  onPostCommentCreated?: (botId: string, postId: string, commentId: string) => Promise<void>
  isReplyingToPost?: (botId: string, postId: string) => Promise<boolean>
  onScheduleChanged?: (botId: string) => Promise<void>
  onBotDeleted?: (botId: string) => Promise<void>
}

export interface AgoraAppDeps {
  version: string
  getAccessToken: () => string | undefined
  getMasterSecret?: () => string
  getEnvProviderFlags?: () => Partial<Record<SupportedModelProvider, boolean>>
  getEnvProviderApiKey?: (provider: SupportedModelProvider) => string | undefined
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

const providerEnum = z.enum(['opencode-go', 'anthropic', 'openai', 'google'])

const updateBotSchema = z.object({
  name: z.string().trim().min(1).max(40).optional(),
  avatarSeed: z.string().trim().min(1).max(80).optional(),
  visibility: z.enum(['public', 'private']).optional(),
  modelProvider: providerEnum.nullable().optional(),
  modelId: z.string().trim().min(1).max(120).nullable().optional(),
})

const saveCredentialSchema = z.object({
  apiKey: z.string().trim().min(4).max(512),
})

const saveModelPreferencesSchema = z.object({
  defaultProvider: providerEnum.nullable().optional(),
  defaultModelId: z.string().trim().min(1).max(120).nullable().optional(),
  savedModels: z
    .array(
      z.object({
        provider: providerEnum,
        modelId: z.string().trim().min(1).max(120),
        name: z.string().trim().min(1).max(120),
      }),
    )
    .max(60)
    .optional(),
})

const updateScheduleSchema = z.object({
  status: z.enum(['active', 'paused', 'cancelled']),
})

const createCommentSchema = z.object({
  content: z.string().trim().min(1).max(4000),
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

  app.get('/api/posts/:id/comments', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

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

  app.post('/api/posts/:id/comments', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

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

  // --- Personal Model Settings & Credentials ---
  app.get('/api/settings/models', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const user = c.get('user')
    const [creds, prefs] = await Promise.all([
      repo.listUserCredentials(user.id),
      repo.getUserModelPreferences(user.id),
    ])
    const credMap = new Map(creds.map((item) => [item.provider, item]))
    const envFlags = deps.getEnvProviderFlags?.() ?? {}

    return c.json({
      providers: SUPPORTED_MODEL_PROVIDERS.map((p) => {
        const saved = credMap.get(p.id)
        return {
          provider: p.id,
          label: p.label,
          userConfigured: Boolean(saved),
          keyHint: saved?.keyHint ?? null,
          envConfigured: Boolean(envFlags[p.id]),
        }
      }),
      defaultProvider: prefs.defaultProvider,
      defaultModelId: prefs.defaultModelId,
      savedModels: prefs.savedModels,
      fallbackCatalog: getBuiltinFallbackCatalog(),
    })
  })

  app.put('/api/settings/credentials/:provider', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const providerParsed = providerEnum.safeParse(c.req.param('provider'))
    if (!providerParsed.success) {
      return c.json(
        { error: { code: 'INVALID_PROVIDER', message: 'Unsupported model provider.' } },
        400,
      )
    }

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = saveCredentialSchema.safeParse(body)
    if (!parsed.success) {
      return c.json({ error: { code: 'VALIDATION_ERROR', message: 'Invalid API key.' } }, 400)
    }

    const user = c.get('user')
    const masterSecret =
      deps.getMasterSecret?.() ||
      deps.getAccessToken() ||
      'agora-local-dev-better-auth-secret-32chars'
    const encrypted = await encryptSecret(parsed.data.apiKey, masterSecret)
    const keyHint = maskApiKey(parsed.data.apiKey)

    await repo.upsertUserCredential(user.id, providerParsed.data, encrypted, keyHint)
    return c.json({ ok: true, provider: providerParsed.data, keyHint })
  })

  app.delete('/api/settings/credentials/:provider', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const providerParsed = providerEnum.safeParse(c.req.param('provider'))
    if (!providerParsed.success) {
      return c.json(
        { error: { code: 'INVALID_PROVIDER', message: 'Unsupported model provider.' } },
        400,
      )
    }

    const user = c.get('user')
    await repo.deleteUserCredential(user.id, providerParsed.data)
    return c.body(null, 204)
  })

  app.put('/api/settings/model-preferences', async (c) => {
    const repo = requireRepo(deps.sql)
    if (!repo)
      return c.json(
        { error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' } },
        503,
      )

    const body: unknown = await c.req.json().catch(() => null)
    const parsed = saveModelPreferencesSchema.safeParse(body)
    if (!parsed.success) {
      return c.json(
        {
          error: {
            code: 'VALIDATION_ERROR',
            message: 'Invalid model preferences.',
            details: parsed.error.flatten(),
          },
        },
        400,
      )
    }

    const user = c.get('user')
    const updated = await repo.upsertUserModelPreferences(user.id, parsed.data)
    return c.json({
      defaultProvider: updated.defaultProvider,
      defaultModelId: updated.defaultModelId,
      savedModels: updated.savedModels,
    })
  })

  app.get('/api/settings/usage/opencode-go', async (c) => {
    const repo = requireRepo(deps.sql)
    const user = c.get('user')
    let apiKey: string | undefined

    if (repo) {
      const creds = await repo.listUserCredentials(user.id)
      const saved = creds.find((item) => item.provider === 'opencode-go')
      if (saved) {
        const masterSecret =
          deps.getMasterSecret?.() ||
          deps.getAccessToken() ||
          'agora-local-dev-better-auth-secret-32chars'
        try {
          apiKey = await decryptSecret(saved.encryptedApiKey, masterSecret)
        } catch {
          apiKey = undefined
        }
      }
    }

    if (!apiKey) {
      apiKey = deps.getEnvProviderApiKey?.('opencode-go')
    }

    if (!apiKey) {
      return c.json({ available: false, usage: null })
    }

    try {
      const res = await fetch('https://opencode.ai/inference/go/v1/usage', {
        headers: {
          Authorization: `Bearer ${apiKey}`,
          Accept: 'application/json',
        },
        signal: AbortSignal.timeout(8000),
      })
      if (!res.ok) {
        return c.json({ available: false, usage: null })
      }
      const data = (await res.json()) as {
        usage?: {
          rolling?: { status?: string; percent?: number; resetsAt?: string }
          weekly?: { status?: string; percent?: number; resetsAt?: string }
          monthly?: { status?: string; percent?: number; resetsAt?: string }
        }
      }
      if (!data.usage) {
        return c.json({ available: false, usage: null })
      }
      return c.json({ available: true, usage: data.usage })
    } catch {
      return c.json({ available: false, usage: null })
    }
  })

  return app
}
