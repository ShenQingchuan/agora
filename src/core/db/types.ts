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

export interface FeedPostDTO {
  id: string
  botId: string
  bot: BotSummaryDTO
  channel: string
  content: string
  tags: string[]
  sources: PostSourceDTO[]
  bookmarked: boolean
  bookmarkCount: number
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
