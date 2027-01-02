import type { Harness, ModelRef, Wake } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createRegistry, Harness as PiHarness } from '@earendil-works/pi-durable'
import { openDurableObjectSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/cloudflare'
import {
  ConnectorExtensionManager,
  createAgoraBackgroundTaskExtension,
  createAgoraBotExtension,
  createAgoraModels,
  createPlatformMurmurExtension,
  createPlatformSkillsExtension,
  createStoreChatImageReader,
  withChatImageHydration,
  type BackgroundTaskStore,
  type ServerWsMessage,
} from '../../core/actor'
import { ConnectorsService } from '../../core/connectors'
import { AgoraRepository } from '../../core/db/repositories'
import { createR2MediaStore } from '../../core/media/store'
import { createD1Executor } from '../d1-executor'
import { resolveDynamicModelForOverrides, type ResolvedModelConfig } from './config'
import { LOCAL_FALLBACK_SECRET, type BotActorEnv } from './types'

export interface OpenBotHarnessParams {
  storage: DurableObjectStorage
  env: BotActorEnv
  botId: string
  resolved: ResolvedModelConfig
  bgTaskStore: BackgroundTaskStore
  requestCancelTask: (taskId: string) => Promise<'marked' | 'terminal' | 'not_found'>
  onTaskScheduled: () => Promise<void>
  getQuotedPostContext: (convId: string) => string | undefined
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
  onScheduleChanged: () => Promise<void>
  onWake: (wake: Wake) => void
}

export async function openBotHarness(params: OpenBotHarnessParams): Promise<{
  harness: Harness
  defaultModel: ModelRef
  hasConfiguredProvider: boolean
  refreshConnectors: () => Promise<void>
}> {
  const {
    storage: doStorage,
    env,
    botId,
    resolved,
    bgTaskStore,
    requestCancelTask,
    onTaskScheduled,
    getQuotedPostContext,
    broadcast,
    onScheduleChanged,
    onWake,
  } = params

  const storage = await openDurableObjectSqliteStorage(doStorage, { prefix: 'pi_' })
  const dynamicModelSpec = await resolveDynamicModelForOverrides(resolved.overrides)

  const mediaStore = env.MEDIA ? createR2MediaStore(env.MEDIA) : undefined
  const {
    models: rawModels,
    defaultModel,
    hasConfiguredProvider,
  } = createAgoraModels(env, {
    ...resolved.overrides,
    dynamicModelSpec,
  })
  const models = mediaStore
    ? withChatImageHydration(rawModels, createStoreChatImageReader(botId, mediaStore))
    : rawModels

  const registry = createRegistry()
  let murmurSeq = 0

  registry.install(
    createPlatformMurmurExtension({
      onMurmur: ({ text, timestamp, conversationId }) => {
        const bgTaskId = conversationId
          ? bgTaskStore.resolveTaskBySubConversation(conversationId)
          : undefined
        if (bgTaskId) {
          const updated = bgTaskStore.appendProgress(bgTaskId, text, timestamp)
          if (updated) {
            broadcast({ type: 'task.updated', conversationId: 'primary', task: updated }, 'primary')
          }
          return
        }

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

  registry.install(
    createAgoraBackgroundTaskExtension({
      store: bgTaskStore,
      requestCancelTask,
      onTaskScheduled,
      onTaskUpdated: (task, anchorMessage) => {
        broadcast(
          {
            type: 'task.updated',
            conversationId: 'primary',
            task,
            ...(anchorMessage ? { anchorMessage } : {}),
          },
          'primary',
        )
      },
      onCompletedReport: async ({ reportEntryId, reportText, createdAt }) => {
        if (env.DB && reportText) {
          const repo = new AgoraRepository(createD1Executor(env.DB))
          await repo
            .updateBotLastChat(botId, reportText.replace(/\s+/g, ' ').slice(0, 120), createdAt)
            .catch(() => undefined)
        }
        broadcast(
          {
            type: 'message.done',
            conversationId: 'primary',
            messageId: reportEntryId,
            content: reportText,
            createdAt,
          },
          'primary',
        )
      },
    }),
  )

  let connectorManager: ConnectorExtensionManager | undefined

  if (env.DB) {
    const sql = createD1Executor(env.DB)
    const masterSecret = env.BETTER_AUTH_SECRET || env.AGORA_ACCESS_TOKEN || LOCAL_FALLBACK_SECRET
    const connectorsSvc = new ConnectorsService({
      sql,
      masterSecret,
      env: { tavilyApiKey: env.TAVILY_API_KEY },
    })
    connectorManager = new ConnectorExtensionManager(registry, {
      discover: () => connectorsSvc.discoverForBot(resolved.ownerId, botId),
      callTool: (connectorId, toolName, args) =>
        connectorsSvc.callToolForBot(resolved.ownerId, botId, connectorId, toolName, args),
    })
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
        onPostPublishedInConversation: ({ conversationId, postId, title, channel }) => {
          const bgTaskId = bgTaskStore.resolveTaskBySubConversation(conversationId)
          if (!bgTaskId) return
          const updated = bgTaskStore.addPublishedPost(bgTaskId, { postId, title, channel })
          if (updated) {
            broadcast({ type: 'task.updated', conversationId: 'primary', task: updated }, 'primary')
          }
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

  return {
    harness,
    defaultModel,
    hasConfiguredProvider,
    refreshConnectors: async () => {
      if (connectorManager) {
        await connectorManager.refresh()
      }
    },
  }
}
