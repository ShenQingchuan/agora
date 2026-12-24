import type { BotDurableObject } from './bot-do'
import { createAgoraApp } from '../core/app'
import { createD1Executor } from './d1-executor'

export { BotDurableObject } from './bot-do'

export interface WorkerEnv {
  AGORA_ACCESS_TOKEN?: string
  DB?: D1Database
  BOT_ACTOR?: DurableObjectNamespace<BotDurableObject>
}

export default {
  async fetch(request: Request, env: WorkerEnv, ctx: ExecutionContext): Promise<Response> {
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
          }
        : undefined,
    })
    return app.fetch(request, env, ctx)
  },
}
