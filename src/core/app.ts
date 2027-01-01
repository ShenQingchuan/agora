import type { AgoraAppDeps, AgoraHonoEnv } from './routes/context'
import { Hono } from 'hono'
import { cors } from 'hono/cors'
import { verifyAccessToken } from './auth'
import { createBotsRoutes } from './routes/bots'
import { createConnectorsRoutes } from './routes/connectors'
import { createFeedRoutes } from './routes/feed'
import { createMediaRoutes } from './routes/media'
import { createSettingsRoutes } from './routes/settings'
import { createSkillPacksRoutes } from './routes/skill-packs'

export type { AgoraAppDeps, BotActorGateway } from './routes/context'

const ALLOWED_CORS_ORIGINS = [
  'https://agora.dokduk.cc',
  'http://localhost:5173',
  'https://localhost',
  'http://localhost',
  'capacitor://localhost',
]

export function createAgoraApp(deps: AgoraAppDeps): Hono<AgoraHonoEnv> {
  const app = new Hono<AgoraHonoEnv>()

  app.use(
    '/api/*',
    cors({
      origin: ALLOWED_CORS_ORIGINS,
      credentials: true,
      allowMethods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowHeaders: ['Content-Type', 'Authorization'],
      exposeHeaders: ['set-auth-token'],
    }),
  )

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
    if (
      c.req.method === 'OPTIONS' ||
      c.req.path === '/api/health' ||
      c.req.path.startsWith('/api/auth/') ||
      ((c.req.method === 'GET' || c.req.method === 'HEAD') && c.req.path.startsWith('/api/media/'))
    ) {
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

  app.route('/api', createFeedRoutes(deps))
  app.route('/api', createMediaRoutes(deps))
  app.route('/api', createBotsRoutes(deps))
  app.route('/api', createConnectorsRoutes(deps))
  app.route('/api', createSettingsRoutes(deps))
  app.route('/api', createSkillPacksRoutes(deps))

  return app
}
