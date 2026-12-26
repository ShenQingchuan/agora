import { z } from 'zod'
import type { MemoryPairScope } from './memory-schema'

export const EPISODE_SUMMARY_MAX_CHARS = 60
export const EPISODE_SUMMARY_INPUT_CHARS = 12000
export const EPISODE_READ_MAX_CHARS = 6000
export const EPISODE_BACKFILL_LIMIT = 20
export const EPISODE_BACKFILL_NEW_CONV_DAYS = 7
export const EPISODE_RETENTION_DAYS = 30
export const EPISODE_SEARCH_MAX_RESULTS = 10
export const EPISODE_BIGRAM_MIN_COVERAGE = 0.6

export interface EpisodeRecord {
  botId: string
  userId: string
  seq: number
  conversationId: string
  firstEntryId: number
  answerEntryId: number
  summary: string
  topics: string[]
  createdAt: number
  consolidatedAt: number | null
}

export interface EpisodeSummaryPayload {
  summary: string
  topics: string[]
}

export interface EpisodeSearchResult extends EpisodeRecord {
  score: number
}

export interface RecordEpisodeInput extends MemoryPairScope {
  conversationId: string
  firstEntryId: number
  answerEntryId: number
  summary: string
  topics: readonly string[]
  createdAt?: number
}

export interface BackfillOptions {
  limit?: number
  newConvDays?: number
  conversationLabels?: Record<string, string>
}

export interface BackfillResult {
  episodes: EpisodeRecord[]
  maxSeq: number
  requestId: string | null
  text: string
}

export const episodeListSchema = z.object({
  limit: z.number().int().min(1).max(20).optional(),
})

export const episodeSearchSchema = z.object({
  keywords: z.array(z.string().trim().min(1)).min(1).max(20),
  since: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
  until: z
    .string()
    .regex(/^\d{4}-\d{2}-\d{2}$/)
    .optional(),
})

export const episodeReadSchema = z.object({
  seq: z.number().int().min(1),
})
