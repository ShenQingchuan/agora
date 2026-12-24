import { Hono } from 'hono'
import { verifyAccessToken } from './auth'

export interface BotActorGateway {
  ping: (botId: string) => Promise<{ ok: true; botId: string; storageReady: boolean }>
}

export interface AgoraAppDeps {
  version: string
  getAccessToken: () => string | undefined
  botActors?: BotActorGateway
}

export function createAgoraApp(deps: AgoraAppDeps): Hono {
  const app = new Hono()

  app.get('/api/health', (c) => {
    return c.json({
      ok: true,
      service: 'agora',
      version: deps.version,
      time: new Date().toISOString(),
    })
  })

  app.use('/api/*', async (c, next) => {
    if (c.req.path === '/api/health') return next()
    const authorized = verifyAccessToken(
      deps.getAccessToken(),
      c.req.header('authorization'),
      c.req.header('cookie'),
    )
    if (!authorized) {
      return c.json(
        {
          error: {
            code: 'UNAUTHORIZED',
            message: 'Missing or invalid access token.',
          },
        },
        401,
      )
    }
    return next()
  })

  app.get('/api/me', (c) => {
    return c.json({
      user: {
        id: 'owner',
        handle: 'owner',
        name: 'Owner',
      },
    })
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

  return app
}
