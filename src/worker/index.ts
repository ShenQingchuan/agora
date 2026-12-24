import type { BotActorEnv, BotDurableObject } from './bot-do'
import { createAgoraApp } from '../core/app'
import { verifyAccessToken } from '../core/auth'
import { createD1Executor } from './d1-executor'

export { BotDurableObject } from './bot-do'

export interface WorkerEnv extends BotActorEnv {
  BOT_ACTOR?: DurableObjectNamespace<BotDurableObject>
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
    const url = new URL(request.url)

    // Route WebSocket upgrades directly to the target BotDurableObject
    const wsMatch = /^\/ws\/bots\/([^/]+)$/.exec(url.pathname)
    if (wsMatch) {
      const authorized = verifyAccessToken(
        env.AGORA_ACCESS_TOKEN,
        request.headers.get('authorization') ?? undefined,
        request.headers.get('cookie') ?? undefined,
      )
      if (!authorized) {
        return Response.json(
          { error: { code: 'UNAUTHORIZED', message: 'Missing or invalid access token.' } },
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
      return stub.fetch(new Request(forwardedUrl.toString(), request))
    }

    const app = createAgoraApp({
      version: '0.1.0',
      getAccessToken: () => env.AGORA_ACCESS_TOKEN,
      sql: env.DB ? createD1Executor(env.DB) : undefined,
      botActors: env.BOT_ACTOR
        ? {
            ping: async (botId: string) => {
              const id = env.BOT_ACTOR!.idFromName(botId)
              const stub = env.BOT_ACTOR!.get(id)
              return stub.ping(botId)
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
