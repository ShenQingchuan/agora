import type { BackgroundTaskDTO, SimpleChatMessage } from '../actor/protocol'
import type { AgoraAuth } from '../better-auth'
import type { SqlExecutor, SupportedModelProvider } from '../db/types'
import type { MediaObjectStore } from '../media/store'
import { z } from 'zod'
import { AgoraRepository } from '../db/repositories'

export interface BotRecentHistoryDTO {
  messages: SimpleChatMessage[]
  tasks?: BackgroundTaskDTO[]
  hasMore: boolean
  nextBeforeEntryId?: string
  foldedOlderCount: number
  foldedOlderHasMore: boolean
}

export interface BotActorGateway {
  ping: (botId: string) => Promise<{ ok: true; botId: string; storageReady: boolean }>
  getRecentHistory?: (botId: string, limit?: number) => Promise<BotRecentHistoryDTO>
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
  getTavilyApiKey?: () => string | undefined
  getEnvProviderFlags?: () => Partial<Record<SupportedModelProvider, boolean>>
  getEnvProviderApiKey?: (provider: SupportedModelProvider) => string | undefined
  auth?: AgoraAuth
  sql?: SqlExecutor
  mediaStore?: MediaObjectStore
  botActors?: BotActorGateway
}

export interface AuthUser {
  id: string
  name: string
  email: string
}

export interface AgoraHonoEnv {
  Variables: {
    user: AuthUser
  }
}

export const providerEnum = z.enum(['opencode-go', 'anthropic', 'openai', 'google'])

export function requireRepo(sql: SqlExecutor | undefined): AgoraRepository | undefined {
  return sql ? new AgoraRepository(sql) : undefined
}

export const DB_UNAVAILABLE_ERROR = {
  error: { code: 'DB_UNAVAILABLE', message: 'Database is not configured.' },
} as const
