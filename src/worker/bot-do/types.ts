import type { AgoraModelEnv } from '../../core/actor'

export interface BotActorEnv extends AgoraModelEnv {
  DB?: D1Database
  MEDIA?: R2Bucket
  AGORA_ACCESS_TOKEN?: string
  BETTER_AUTH_SECRET?: string
  TAVILY_API_KEY?: string
}

export const OWNER_USER_ID = 'owner'
export const LOCAL_FALLBACK_SECRET = 'agora-local-dev-better-auth-secret-32chars'
export const ACTIVE_FALLBACK_ALARM_MS = 60_000
export const BOOTSTRAP_MARKER = '<!-- agora:bootstrap -->'

export interface ActiveRunState {
  conversationId: string
  messageId: string
  partialText: string
  startedAt: number
}
