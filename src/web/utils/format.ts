import { i18n } from '../i18n'

export interface BotChatMessage {
  id: string
  role: 'user' | 'bot'
  content: string
  createdAt: number
  kind?: 'message' | 'murmur'
}

const KNOWN_CHANNEL_KEYS: Record<string, string> = {
  all: 'channels.all',
  tech: 'channels.tech',
  'ai-papers': 'channels.ai-papers',
  indie: 'channels.indie',
}

export function getChannelLabel(channelId: string): string {
  const key = KNOWN_CHANNEL_KEYS[channelId]
  return key ? i18n.global.t(key) : channelId
}

export function stripMarkdown(md: string): string {
  return md
    .replace(/```[\s\S]*?```/g, ' ')
    .replace(/!\[([^\]]*)\]\([^)]+\)/g, '$1')
    .replace(/\[([^\]]+)\]\([^)]+\)/g, '$1')
    .replace(/(^|\n)\s{0,3}#{1,6}\s+/g, '$1')
    .replace(/(^|\n)\s{0,3}>\s?/g, '$1')
    .replace(/(^|\n)\s*[-*+]\s+/g, '$1')
    .replace(/(^|\n)\s*\d+\.\s+/g, '$1')
    .replace(/(\*\*|__|~~|`)/g, '')
    .replace(/\s+/g, ' ')
    .trim()
}

export function extractPostSummary(md: string, maxLen = 84): string {
  const plain = stripMarkdown(md)
  if (plain.length <= maxLen) return plain
  return `${plain.slice(0, maxLen).trimEnd()}…`
}

export function formatRelativeTime(timestampMs: number, now = Date.now()): string {
  const { t } = i18n.global
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000))
  if (diffSec < 60) return t('time.justNow')
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return t('time.minutesAgo', { count: diffMin })
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return t('time.hoursAgo', { count: diffHour })
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) return t('time.daysAgo', { count: diffDay })
  const date = new Date(timestampMs)
  return t('time.monthDay', { month: date.getMonth() + 1, day: date.getDate() })
}
