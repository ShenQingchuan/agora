import type { BotActorEnv, BotDurableObject } from './bot-do'
import { drizzle } from 'drizzle-orm/d1'
import { createAgoraApp } from '../core/app'
import { verifyAccessToken } from '../core/auth'
import { createAgoraAuth } from '../core/better-auth'
import { authSchema } from '../core/db/auth-schema'
import { createR2MediaStore } from '../core/media/store'
import { createD1Executor } from './d1-executor'

export { BotDurableObject } from './bot-do'

export interface WorkerEnv extends BotActorEnv {
  BOT_ACTOR?: DurableObjectNamespace<BotDurableObject>
  EMAIL?: SendEmail
  BETTER_AUTH_SECRET?: string
  BETTER_AUTH_URL?: string
  EMAIL_FROM?: string
}

const LOCAL_FALLBACK_SECRET = 'agora-local-dev-better-auth-secret-32chars'

function buildAuth(request: Request, env: WorkerEnv) {
  if (!env.DB) return undefined
  const url = new URL(request.url)
  const baseURL = env.BETTER_AUTH_URL || `${url.protocol}//${url.host}`
  const secret = env.BETTER_AUTH_SECRET || env.AGORA_ACCESS_TOKEN || LOCAL_FALLBACK_SECRET
  const db = drizzle(env.DB, { schema: authSchema })
  return createAgoraAuth({
    db,
    secret,
    baseURL,
    trustedOrigins: [
      baseURL,
      'http://localhost:5173',
      'https://agora.dokduk.cc',
      'https://localhost',
      'http://localhost',
      'capacitor://localhost',
    ],
    emailFrom: env.EMAIL_FROM || 'noreply@mail.agora.dokduk.cc',
    sendEmail: env.EMAIL
      ? async (message) => {
          await env.EMAIL!.send({
            from: { email: message.from, name: 'Agora' },
            to: message.to,
            subject: message.subject,
            text: message.text,
            html: message.html,
          })
        }
      : undefined,
  })
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)
    const auth = buildAuth(request, env)

    // Route WebSocket upgrades directly to the target BotDurableObject
    const wsMatch = /^\/ws\/bots\/([^/]+)$/.exec(url.pathname)
    if (wsMatch) {
      let authorized = false
      let userId = 'owner'

      if (auth) {
        const session = await auth.api.getSession({ headers: request.headers })
        if (session?.user) {
          authorized = true
          userId = session.user.id
        } else {
          const queryToken = url.searchParams.get('token')
          if (queryToken) {
            const headers = new Headers(request.headers)
            headers.set('authorization', `Bearer ${queryToken}`)
            const tokenSession = await auth.api.getSession({ headers })
            if (tokenSession?.user) {
              authorized = true
              userId = tokenSession.user.id
            }
          }
        }
      }

      if (!authorized) {
        authorized = verifyAccessToken(
          env.AGORA_ACCESS_TOKEN,
          request.headers.get('authorization') ?? undefined,
          request.headers.get('cookie') ?? undefined,
        )
      }

      if (!authorized) {
        return Response.json(
          { error: { code: 'UNAUTHORIZED', message: 'Authentication required.' } },
          { status: 401 },
        )
      }
      if (!env.BOT_ACTOR) {
        return Response.json(
          { error: { code: 'ACTOR_UNAVAILABLE', message: 'Bot actor namespace is not bound.' } },
          { status: 503 },
        )
      }
      const botId = decodeURIComponent(wsMatch[1]!)
      const id = env.BOT_ACTOR.idFromName(botId)
      const stub = env.BOT_ACTOR.get(id)
      const forwardedUrl = new URL(request.url)
      forwardedUrl.searchParams.set('botId', botId)
      forwardedUrl.searchParams.set('userId', userId)
      return stub.fetch(new Request(forwardedUrl.toString(), request))
    }

    const app = createAgoraApp({
      version: '0.1.0',
      getAccessToken: () => env.AGORA_ACCESS_TOKEN,
      getMasterSecret: () =>
        env.BETTER_AUTH_SECRET || env.AGORA_ACCESS_TOKEN || LOCAL_FALLBACK_SECRET,
      getTavilyApiKey: () => env.TAVILY_API_KEY,
      getEnvProviderFlags: () => ({
        'opencode-go': Boolean(env.OPENCODE_API_KEY),
        anthropic: Boolean(env.ANTHROPIC_API_KEY),
        openai: Boolean(env.OPENAI_API_KEY),
        google: Boolean(env.GEMINI_API_KEY),
      }),
      getEnvProviderApiKey: (provider) => {
        if (provider === 'opencode-go') return env.OPENCODE_API_KEY
        if (provider === 'anthropic') return env.ANTHROPIC_API_KEY
        if (provider === 'openai') return env.OPENAI_API_KEY
        if (provider === 'google') return env.GEMINI_API_KEY
        return undefined
      },
      auth,
      sql: env.DB ? createD1Executor(env.DB) : undefined,
      mediaStore: env.MEDIA ? createR2MediaStore(env.MEDIA) : undefined,
      botActors: env.BOT_ACTOR
        ? {
            ping: async (botId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              return stub.ping(botId)
            },
            getRecentHistory: async (botId: string, limit?: number) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              return stub.getRecentHistory(botId, limit)
            },
            onBotCreated: async (botId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              ctx.waitUntil(stub.bootstrapGreeting(botId))
            },
            onPostCommentCreated: async (botId: string, postId: string, commentId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              ctx.waitUntil(stub.replyToPostComment(botId, postId, commentId))
            },
            isReplyingToPost: async (botId: string, postId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              return stub.isReplyingToPost(postId)
            },
            onScheduleChanged: async (botId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              await stub.onScheduleChanged(botId)
            },
            onBotDeleted: async (botId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              await stub.onBotDeleted(botId)
            },
          }
        : undefined,
    })
    return app.fetch(request, env, ctx)
  },
}
