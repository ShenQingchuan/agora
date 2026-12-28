import type { Harness, ModelRef, Wake } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createRegistry, Harness as PiHarness } from '@earendil-works/pi-durable'
import { openDurableObjectSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/cloudflare'
import {
  createAgoraBotExtension,
  createAgoraModels,
  createPlatformMurmurExtension,
  createPlatformSkillsExtension,
  type ServerWsMessage,
} from '../../core/actor'
import { createR2MediaStore } from '../../core/media/store'
import { createD1Executor } from '../d1-executor'
import { resolveDynamicModelForOverrides, type ResolvedModelConfig } from './config'
import type { BotActorEnv } from './types'

export interface OpenBotHarnessParams {
  storage: DurableObjectStorage
  env: BotActorEnv
  botId: string
  resolved: ResolvedModelConfig
  getQuotedPostContext: (convId: string) => string | undefined
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
  onScheduleChanged: () => Promise<void>
  onWake: (wake: Wake) => void
}

export async function openBotHarness(params: OpenBotHarnessParams): Promise<{
  harness: Harness
  defaultModel: ModelRef
  hasConfiguredProvider: boolean
}> {
  const {
    storage: doStorage,
    env,
    botId,
    resolved,
    getQuotedPostContext,
    broadcast,
    onScheduleChanged,
    onWake,
  } = params

  const storage = await openDurableObjectSqliteStorage(doStorage, { prefix: 'pi_' })
  const dynamicModelSpec = await resolveDynamicModelForOverrides(resolved.overrides)

  const { models, defaultModel, hasConfiguredProvider } = createAgoraModels(env, {
    ...resolved.overrides,
    dynamicModelSpec,
  })

  const registry = createRegistry()
  let murmurSeq = 0

  registry.install(
    createPlatformMurmurExtension({
      onMurmur: ({ text, timestamp }) => {
        murmurSeq += 1
        broadcast(
          {
            type: 'message.murmur',
            conversationId: 'primary',
            messageId: `murmur_${timestamp}_${murmurSeq}`,
            content: text,
            createdAt: timestamp,
          },
          'primary',
        )
      },
    }),
  )

  if (env.DB) {
    const sql = createD1Executor(env.DB)
    const mediaStore = env.MEDIA ? createR2MediaStore(env.MEDIA) : undefined
    registry.install(
      createAgoraBotExtension({
        botId,
        ownerId: resolved.ownerId,
        sql,
        mediaStore,
        tavilyApiKey: env.TAVILY_API_KEY,
        getQuotedPostContext,
        onStateChanged: (changedBotId) => {
          broadcast({ type: 'bot.state_changed', botId: changedBotId })
        },
        onScheduleChanged,
        onPostPublished: (event) => {
          broadcast({ type: 'feed.post_published', ...event })
        },
      }),
    )
    registry.install(
      createPlatformSkillsExtension({
        botId,
        ownerId: resolved.ownerId,
        sql,
        onSkillChanged: () => {
          broadcast({ type: 'bot.state_changed', botId })
        },
      }),
    )
  }

  const harness = await PiHarness.open(
    storage,
    {
      models,
      registry,
      settings: {
        retry: {
          enabled: true,
          maxRetries: 5,
          baseDelayMs: 800,
          maxAgentDelayMs: 10_000,
        },
      },
      onWake,
    },
    BACKGROUND_CONTEXT,
  )

  const rootConv = await harness.root(BACKGROUND_CONTEXT, {
    agent: { model: defaultModel },
  })
  if (hasConfiguredProvider) {
    await rootConv.configure({ model: defaultModel }, BACKGROUND_CONTEXT)
  }

  return { harness, defaultModel, hasConfiguredProvider }
}
