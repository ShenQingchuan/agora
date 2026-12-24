import { z } from 'zod'
import type { SqlExecutor } from '../db/types'
import { type MemoryPairScope, toHalfWidth } from './memory-store'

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

export function normalizeSearchText(text: string): string {
  return toHalfWidth(text).toLowerCase().replace(/\s+/g, '')
}

export function extractBigrams(normalizedText: string): Set<string> {
  const bigrams = new Set<string>()
  for (let i = 0; i < normalizedText.length - 1; i++) {
    bigrams.add(normalizedText.slice(i, i + 2))
  }
  return bigrams
}

function matchRatio(keywordNorm: string, targetNorm: string): number {
  if (!keywordNorm || !targetNorm) return 0
  if (targetNorm.includes(keywordNorm)) return 1
  if (keywordNorm.length < 4) return 0

  const kwBigrams = extractBigrams(keywordNorm)
  if (kwBigrams.size === 0) return 0
  const targetBigrams = extractBigrams(targetNorm)
  let hit = 0
  for (const bg of kwBigrams) {
    if (targetBigrams.has(bg)) hit++
  }
  const ratio = hit / kwBigrams.size
  return ratio >= EPISODE_BIGRAM_MIN_COVERAGE ? ratio : 0
}

export function scoreEpisodeKeywords(
  keywords: readonly string[],
  summary: string,
  topics: readonly string[],
): number {
  const summaryNorm = normalizeSearchText(summary)
  const topicsNorm = topics.map(normalizeSearchText).filter((t) => t.length > 0)

  let total = 0
  for (const rawKw of keywords) {
    const kwNorm = normalizeSearchText(rawKw)
    if (!kwNorm) continue

    const summaryScore = matchRatio(kwNorm, summaryNorm)
    let topicBest = 0
    for (const topicNorm of topicsNorm) {
      const s = matchRatio(kwNorm, topicNorm)
      if (s > topicBest) topicBest = s
    }

    total += summaryScore + topicBest * 2
  }
  return total
}

export function truncateEpisodeInput(
  text: string,
  maxChars: number = EPISODE_SUMMARY_INPUT_CHARS,
): string {
  if (text.length <= maxChars) return text
  const headChars = Math.floor(maxChars * 0.6)
  const tailChars = maxChars - headChars
  return `${text.slice(0, headChars)}\n...（中间内容已省略）...\n${text.slice(text.length - tailChars)}`
}

export function parseEpisodeSummaryJson(raw: string): EpisodeSummaryPayload | null {
  const trimmed = raw.trim()
  if (!trimmed) return null

  const fenced = /^```(?:json)?\s*([\s\S]*?)\s*```$/i.exec(trimmed)
  const candidate = fenced?.[1] ?? trimmed
  const firstBrace = candidate.indexOf('{')
  const lastBrace = candidate.lastIndexOf('}')
  if (firstBrace === -1 || lastBrace <= firstBrace) return null

  let parsed: unknown
  try {
    parsed = JSON.parse(candidate.slice(firstBrace, lastBrace + 1))
  } catch {
    return null
  }

  const schema = z.object({
    summary: z.string().trim().min(1),
    topics: z.array(z.string().trim().min(1)).min(1),
  })
  const result = schema.safeParse(parsed)
  if (!result.success) return null

  const summary = result.data.summary.slice(0, EPISODE_SUMMARY_MAX_CHARS)
  const topics = result.data.topics.slice(0, 3).map((t) => t.slice(0, 10))
  return { summary, topics }
}

function formatMonthDayBeijing(timestampMs: number): string {
  const beijingMs = timestampMs + 8 * 60 * 60 * 1000
  const d = new Date(beijingMs)
  return `${d.getUTCMonth() + 1}月${d.getUTCDate()}日`
}

function defaultConversationLabel(conversationId: string, labels?: Record<string, string>): string {
  if (labels?.[conversationId]) return labels[conversationId]
  if (conversationId.startsWith('post:')) return '帖子讨论'
  if (conversationId.startsWith('schedule:') || conversationId.startsWith('patrol:')) {
    return '定时发帖'
  }
  if (conversationId === 'primary') return '主私聊'
  return '其他会话'
}

export function formatBackfillMessage(
  episodes: readonly EpisodeRecord[],
  conversationLabels?: Record<string, string>,
): string {
  if (episodes.length === 0) return ''
  const header = [
    '【你在别处的新进展】以下是你和使用者在其他场景最近发生的事。',
    '需要细节时，用 episode_read 工具按编号查看原文。',
  ]
  const lines = episodes.map((ep) => {
    const dateLabel = formatMonthDayBeijing(ep.createdAt)
    const scene = defaultConversationLabel(ep.conversationId, conversationLabels)
    return `  #${ep.seq}  ${dateLabel} ${scene}：${ep.summary}`
  })
  return [...header, ...lines].join('\n')
}

function parseDateStartBeijingMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10))
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) - 8 * 60 * 60 * 1000
}

function parseDateEndBeijingMs(dateStr: string): number {
  return parseDateStartBeijingMs(dateStr) + 24 * 60 * 60 * 1000 - 1
}

interface EpisodeRow extends Record<string, unknown> {
  bot_id: string
  user_id: string
  seq: number
  conversation_id: string
  first_entry_id: number
  answer_entry_id: number
  summary: string
  topics_json: string
  created_at: number
  consolidated_at: number | null
}

function mapEpisodeRow(row: EpisodeRow): EpisodeRecord {
  let topics: string[] = []
  try {
    const parsed = JSON.parse(row.topics_json)
    if (Array.isArray(parsed)) {
      topics = parsed.filter((t): t is string => typeof t === 'string')
    }
  } catch {
    topics = []
  }
  return {
    botId: row.bot_id,
    userId: row.user_id,
    seq: Number(row.seq),
    conversationId: row.conversation_id,
    firstEntryId: Number(row.first_entry_id),
    answerEntryId: Number(row.answer_entry_id),
    summary: row.summary,
    topics,
    createdAt: Number(row.created_at),
    consolidatedAt: row.consolidated_at === null ? null : Number(row.consolidated_at),
  }
}

export class EpisodesStore {
  private readonly sql: SqlExecutor
  private readonly now: () => number

  constructor(sql: SqlExecutor, options: { now?: () => number } = {}) {
    this.sql = sql
    this.now = options.now ?? (() => Date.now())
  }

  async allocateEpisodeSeq(scope: MemoryPairScope): Promise<number> {
    const ts = this.now()
    const rows = await this.sql.query<{ last_episode_seq: number }>(
      `INSERT INTO memory_pairs (bot_id, user_id, last_alias_no, last_episode_seq, updated_at)
       VALUES (?, ?, 0, 1, ?)
       ON CONFLICT (bot_id, user_id)
       DO UPDATE SET last_episode_seq = last_episode_seq + 1, updated_at = excluded.updated_at
       RETURNING last_episode_seq`,
      [scope.botId, scope.userId, ts],
    )
    const value = rows[0]?.last_episode_seq
    if (value === undefined) {
      throw new Error('Failed to allocate episode seq')
    }
    return Number(value)
  }

  private async findByAnswerKey(
    botId: string,
    conversationId: string,
    answerEntryId: number,
  ): Promise<EpisodeRecord | null> {
    const rows = await this.sql.query<EpisodeRow>(
      `SELECT bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
              summary, topics_json, created_at, consolidated_at
       FROM bot_episodes
       WHERE bot_id = ? AND conversation_id = ? AND answer_entry_id = ?`,
      [botId, conversationId, answerEntryId],
    )
    return rows[0] ? mapEpisodeRow(rows[0]) : null
  }

  async recordEpisode(
    input: RecordEpisodeInput,
  ): Promise<{ inserted: boolean; episode: EpisodeRecord }> {
    const existing = await this.findByAnswerKey(
      input.botId,
      input.conversationId,
      input.answerEntryId,
    )
    if (existing) {
      return { inserted: false, episode: existing }
    }

    const summary = input.summary.trim().slice(0, EPISODE_SUMMARY_MAX_CHARS)
    const topics = input.topics
      .map((t) => t.trim().slice(0, 10))
      .filter((t) => t.length > 0)
      .slice(0, 3)
    const createdAt = input.createdAt ?? this.now()
    const seq = await this.allocateEpisodeSeq({ botId: input.botId, userId: input.userId })

    try {
      await this.sql.execute(
        `INSERT INTO bot_episodes
          (bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
           summary, topics_json, created_at, consolidated_at)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, NULL)`,
        [
          input.botId,
          input.userId,
          seq,
          input.conversationId,
          input.firstEntryId,
          input.answerEntryId,
          summary,
          JSON.stringify(topics),
          createdAt,
        ],
      )
    } catch (err) {
      const raced = await this.findByAnswerKey(
        input.botId,
        input.conversationId,
        input.answerEntryId,
      )
      if (raced) {
        return { inserted: false, episode: raced }
      }
      throw err
    }

    return {
      inserted: true,
      episode: {
        botId: input.botId,
        userId: input.userId,
        seq,
        conversationId: input.conversationId,
        firstEntryId: input.firstEntryId,
        answerEntryId: input.answerEntryId,
        summary,
        topics,
        createdAt,
        consolidatedAt: null,
      },
    }
  }

  async getEpisodeBySeq(scope: MemoryPairScope, seq: number): Promise<EpisodeRecord | null> {
    const parsed = episodeReadSchema.safeParse({ seq })
    if (!parsed.success) return null
    const rows = await this.sql.query<EpisodeRow>(
      `SELECT bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
              summary, topics_json, created_at, consolidated_at
       FROM bot_episodes
       WHERE bot_id = ? AND user_id = ? AND seq = ?`,
      [scope.botId, scope.userId, parsed.data.seq],
    )
    return rows[0] ? mapEpisodeRow(rows[0]) : null
  }

  async listEpisodes(scope: MemoryPairScope, rawInput: unknown = {}): Promise<EpisodeRecord[]> {
    const input = episodeListSchema.parse(rawInput)
    const limit = input.limit ?? 20
    const rows = await this.sql.query<EpisodeRow>(
      `SELECT bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
              summary, topics_json, created_at, consolidated_at
       FROM bot_episodes
       WHERE bot_id = ? AND user_id = ?
       ORDER BY seq DESC
       LIMIT ?`,
      [scope.botId, scope.userId, limit],
    )
    return rows.map(mapEpisodeRow)
  }

  async searchEpisodes(scope: MemoryPairScope, rawInput: unknown): Promise<EpisodeSearchResult[]> {
    const input = episodeSearchSchema.parse(rawInput)
    const conditions = ['bot_id = ?', 'user_id = ?']
    const params: (string | number)[] = [scope.botId, scope.userId]

    if (input.since) {
      conditions.push('created_at >= ?')
      params.push(parseDateStartBeijingMs(input.since))
    }
    if (input.until) {
      conditions.push('created_at <= ?')
      params.push(parseDateEndBeijingMs(input.until))
    }

    const rows = await this.sql.query<EpisodeRow>(
      `SELECT bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
              summary, topics_json, created_at, consolidated_at
       FROM bot_episodes
       WHERE ${conditions.join(' AND ')}
       ORDER BY seq DESC`,
      params,
    )

    const scored: EpisodeSearchResult[] = []
    for (const row of rows) {
      const ep = mapEpisodeRow(row)
      const score = scoreEpisodeKeywords(input.keywords, ep.summary, ep.topics)
      if (score > 0) {
        scored.push({ ...ep, score })
      }
    }

    scored.sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score
      return b.seq - a.seq
    })

    return scored.slice(0, EPISODE_SEARCH_MAX_RESULTS)
  }

  async getBackfillEpisodes(
    scope: MemoryPairScope,
    currentConversationId: string,
    seenSeq: number,
    options: BackfillOptions = {},
  ): Promise<BackfillResult> {
    const limit = options.limit ?? EPISODE_BACKFILL_LIMIT
    const newConvDays = options.newConvDays ?? EPISODE_BACKFILL_NEW_CONV_DAYS

    const conditions = ['bot_id = ?', 'user_id = ?', 'seq > ?', 'conversation_id != ?']
    const params: (string | number)[] = [scope.botId, scope.userId, seenSeq, currentConversationId]

    if (seenSeq <= 0) {
      const cutoff = this.now() - newConvDays * 24 * 60 * 60 * 1000
      conditions.push('created_at >= ?')
      params.push(cutoff)
    }

    const rows = await this.sql.query<EpisodeRow>(
      `SELECT bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
              summary, topics_json, created_at, consolidated_at
       FROM bot_episodes
       WHERE ${conditions.join(' AND ')}
       ORDER BY seq DESC
       LIMIT ?`,
      [...params, limit],
    )

    const episodes = rows.map(mapEpisodeRow).sort((a, b) => a.seq - b.seq)
    const maxSeq = episodes.reduce((max, ep) => Math.max(max, ep.seq), seenSeq)
    const requestId = episodes.length > 0 ? `episodes:${currentConversationId}:${maxSeq}` : null
    const text = formatBackfillMessage(episodes, options.conversationLabels)

    return { episodes, maxSeq, requestId, text }
  }

  async listUnconsolidatedEpisodes(
    scope: MemoryPairScope,
    upToSeq?: number,
  ): Promise<EpisodeRecord[]> {
    const conditions = ['bot_id = ?', 'user_id = ?', 'consolidated_at IS NULL']
    const params: (string | number)[] = [scope.botId, scope.userId]
    if (upToSeq !== undefined) {
      conditions.push('seq <= ?')
      params.push(upToSeq)
    }
    const rows = await this.sql.query<EpisodeRow>(
      `SELECT bot_id, user_id, seq, conversation_id, first_entry_id, answer_entry_id,
              summary, topics_json, created_at, consolidated_at
       FROM bot_episodes
       WHERE ${conditions.join(' AND ')}
       ORDER BY seq ASC`,
      params,
    )
    return rows.map(mapEpisodeRow)
  }

  async markConsolidated(
    scope: MemoryPairScope,
    fromSeq: number,
    toSeq: number,
    consolidatedAt: number = this.now(),
  ): Promise<number> {
    const res = await this.sql.execute(
      `UPDATE bot_episodes
       SET consolidated_at = ?
       WHERE bot_id = ? AND user_id = ? AND seq >= ? AND seq <= ? AND consolidated_at IS NULL`,
      [consolidatedAt, scope.botId, scope.userId, fromSeq, toSeq],
    )
    return res.changes
  }

  async purgeExpiredConsolidated(
    scope: MemoryPairScope,
    olderThanDays: number = EPISODE_RETENTION_DAYS,
  ): Promise<number> {
    const cutoff = this.now() - olderThanDays * 24 * 60 * 60 * 1000
    const res = await this.sql.execute(
      `DELETE FROM bot_episodes
       WHERE bot_id = ? AND user_id = ? AND consolidated_at IS NOT NULL AND consolidated_at < ?`,
      [scope.botId, scope.userId, cutoff],
    )
    return res.changes
  }
}
