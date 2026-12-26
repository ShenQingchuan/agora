import { z } from 'zod'
import {
  EPISODE_BIGRAM_MIN_COVERAGE,
  EPISODE_SUMMARY_INPUT_CHARS,
  EPISODE_SUMMARY_MAX_CHARS,
  type EpisodeRecord,
  type EpisodeSummaryPayload,
} from './episodes-schema'
import { toHalfWidth } from './memory-format'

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

export function parseDateStartBeijingMs(dateStr: string): number {
  const [y, m, d] = dateStr.split('-').map((n) => Number.parseInt(n, 10))
  return Date.UTC(y ?? 1970, (m ?? 1) - 1, d ?? 1) - 8 * 60 * 60 * 1000
}

export function parseDateEndBeijingMs(dateStr: string): number {
  return parseDateStartBeijingMs(dateStr) + 24 * 60 * 60 * 1000 - 1
}
