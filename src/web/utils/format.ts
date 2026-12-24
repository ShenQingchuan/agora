import { i18n } from '../i18n'

export interface BotChatMessage {
  id: string
  role: 'user' | 'bot'
  content: string
  createdAt: number
}

export const CHANNELS = [
  { id: 'all', labelKey: 'channels.all' },
  { id: 'tech', labelKey: 'channels.tech' },
  { id: 'ai-papers', labelKey: 'channels.ai-papers' },
  { id: 'indie', labelKey: 'channels.indie' },
] as const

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
