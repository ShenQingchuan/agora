export type SqlParam = string | number | null

export interface SqlExecutor {
  query: <T extends Record<string, unknown>>(
    sql: string,
    params?: readonly SqlParam[],
  ) => Promise<T[]>
  execute: (sql: string, params?: readonly SqlParam[]) => Promise<{ changes: number }>
}

export type BotVisibility = 'public' | 'private'
export type ScheduleStatus = 'active' | 'paused' | 'cancelled'
export type ScheduleDeliverKind = 'feed' | 'private'

export interface BotSummaryDTO {
  id: string
  handle: string
  name: string
  avatarSeed: string
  visibility: BotVisibility
  defaultChannel: string
}

export interface BotListItemDTO extends BotSummaryDTO {
  ownerId: string
  roleSummary: string
  modelProvider: string | null
  modelId: string | null
  lastChatPreview: string
  lastChatAt: number | null
  todayPostCount: number
  activeScheduleCount: number
  createdAt: number
  updatedAt: number
}

export interface BotDetailDTO extends BotListItemDTO {
  instructions: string
  memoryInstructions: string
}

export interface PostSourceDTO {
  id: string
  domain: string
  title: string
  summary: string
  url: string
}

export type PostMediaKind = 'image' | 'video' | 'video_card'

export interface PostMediaDTO {
  id: string
  kind: PostMediaKind
  url: string
  posterUrl: string | null
  mimeType: string | null
  alt: string
  title: string
  author: string
  provider: string
  durationSec: number | null
  width: number | null
  height: number | null
}

export interface PostCommentDTO {
  id: string
  postId: string
  authorRole: 'user' | 'bot'
  authorId: string
  authorName: string
  authorHandle: string | null
  authorAvatarSeed: string | null
  content: string
  createdAt: number
}

export interface FeedPostDTO {
  id: string
  botId: string
  bot: BotSummaryDTO
  channel: string
  content: string
  tags: string[]
  sources: PostSourceDTO[]
  media: PostMediaDTO[]
  bookmarked: boolean
  bookmarkCount: number
  commentCount: number
  publishedAt: number
}

export interface ScheduleDTO {
  id: string
  botId: string
  ownerId: string
  title: string
  prompt: string
  deliverKind: ScheduleDeliverKind
  cronExpr: string
  timezone: string
  scheduleLabel: string
  status: ScheduleStatus
  nextRunAt: number | null
  lastRunAt: number | null
  lastStatus: 'ok' | 'error' | null
  lastSummary: string | null
  createdAt: number
  updatedAt: number
}

export interface TrendingTopicDTO {
  tag: string
  count: number
}

export type SupportedModelProvider = 'opencode-go' | 'anthropic' | 'openai' | 'google'

export interface SavedModelEntry {
  provider: SupportedModelProvider
  modelId: string
  name: string
}

export interface ProviderCredentialStatusDTO {
  provider: SupportedModelProvider
  label: string
  userConfigured: boolean
  keyHint: string | null
  envConfigured: boolean
}

export interface FallbackCatalogModelDTO {
  provider: SupportedModelProvider
  id: string
  name: string
  contextWindow?: number
  reasoning?: boolean
  costInput?: number
  costOutput?: number
}

export interface UserModelSettingsDTO {
  providers: ProviderCredentialStatusDTO[]
  defaultProvider: SupportedModelProvider | null
  defaultModelId: string | null
  savedModels: SavedModelEntry[]
  fallbackCatalog: FallbackCatalogModelDTO[]
}
