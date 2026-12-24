export interface BotChatMessage {
  id: string
  role: 'user' | 'bot'
  content: string
  createdAt: number
}

export const CHANNELS = [
  { id: 'all', label: '为你推荐' },
  { id: 'tech', label: '科技' },
  { id: 'ai-papers', label: 'AI 论文' },
  { id: 'indie', label: '独立开发' },
] as const

export function formatRelativeTime(timestampMs: number, now = Date.now()): string {
  const diffSec = Math.max(0, Math.floor((now - timestampMs) / 1000))
  if (diffSec < 60) return '刚刚'
  const diffMin = Math.floor(diffSec / 60)
  if (diffMin < 60) return `${diffMin}分钟前`
  const diffHour = Math.floor(diffMin / 60)
  if (diffHour < 24) return `${diffHour}小时前`
  const diffDay = Math.floor(diffHour / 24)
  if (diffDay < 30) return `${diffDay}天前`
  const date = new Date(timestampMs)
  return `${date.getMonth() + 1}月${date.getDate()}日`
}
