import type { BotChatMessage } from '../../utils/format'
import type { ThinkingPhase } from '../BotThinkingRow.vue'

export interface ParsedUserMessage {
  refLabel?: string
  refSummary?: string
  refPostId?: string
  body: string
}

export interface UserMessageRefMeta {
  label: string
  summary?: string
  postId?: string
}

export type ChatTimelineItem =
  | { kind: 'user'; key: string; createdAt: number; message: BotChatMessage }
  | {
      kind: 'bot'
      key: string
      createdAt: number
      message: BotChatMessage
      murmurs: BotChatMessage[]
      isLastBot: boolean
    }
  | { kind: 'murmurs'; key: string; createdAt: number; murmurs: BotChatMessage[] }

export interface ChatTimelineState {
  items: ChatTimelineItem[]
  showThinking: boolean
  activeMurmurText: string
  liveStepCount: number
  thinkingPhase: ThinkingPhase
}

const USER_REF_RE = /^<!--\s*agora:ref\s+(\{[^\n]+\})\s*-->\n?/

export function parseUserMessage(raw: string): ParsedUserMessage {
  const match = USER_REF_RE.exec(raw)
  if (!match) return { body: raw }
  try {
    const meta = JSON.parse(match[1]!) as {
      label?: string
      summary?: string
      postId?: string
    }
    return {
      refLabel: meta.label,
      refSummary: meta.summary,
      refPostId: meta.postId,
      body: raw.slice(match[0].length),
    }
  } catch {
    return { body: raw }
  }
}

export function encodeUserMessageRef(meta: UserMessageRefMeta, body: string): string {
  return `<!-- agora:ref ${JSON.stringify(meta)} -->\n${body}`
}

export function formatTimeStamp(ts: number): string {
  const date = new Date(ts)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

export function buildChatTimeline(
  messages: readonly BotChatMessage[],
  streaming: boolean,
): ChatTimelineState {
  const items: ChatTimelineItem[] = []
  let pendingMurmurs: BotChatMessage[] = []
  let liveMurmurs: BotChatMessage[] = []
  let hasInlineThinking = false

  let lastNonEmptyBotIdx = -1
  for (let i = messages.length - 1; i >= 0; i -= 1) {
    const m = messages[i]!
    if (m.role === 'bot' && m.kind !== 'murmur' && m.content.trim()) {
      lastNonEmptyBotIdx = i
      break
    }
  }

  for (let i = 0; i < messages.length; i += 1) {
    const msg = messages[i]!
    if (msg.role === 'bot' && msg.kind === 'murmur') {
      if (msg.content.trim()) pendingMurmurs.push(msg)
      continue
    }

    if (msg.role === 'user') {
      if (pendingMurmurs.length > 0) {
        items.push({
          kind: 'murmurs',
          key: `murmurs-${pendingMurmurs[0]!.id}`,
          createdAt: pendingMurmurs[0]!.createdAt,
          murmurs: pendingMurmurs,
        })
        pendingMurmurs = []
      }
      items.push({ kind: 'user', key: msg.id, createdAt: msg.createdAt, message: msg })
      continue
    }

    if (!msg.content.trim()) {
      if (streaming && i === messages.length - 1) {
        liveMurmurs = pendingMurmurs
        pendingMurmurs = []
        hasInlineThinking = true
      }
      continue
    }

    items.push({
      kind: 'bot',
      key: msg.id,
      createdAt: pendingMurmurs[0]?.createdAt ?? msg.createdAt,
      message: msg,
      murmurs: pendingMurmurs,
      isLastBot: i === lastNonEmptyBotIdx,
    })
    pendingMurmurs = []
  }

  if (pendingMurmurs.length > 0) {
    if (streaming) {
      liveMurmurs = pendingMurmurs
    } else {
      items.push({
        kind: 'murmurs',
        key: `murmurs-${pendingMurmurs[0]!.id}`,
        createdAt: pendingMurmurs[0]!.createdAt,
        murmurs: pendingMurmurs,
      })
    }
  }

  const lastMsg = messages.at(-1)
  const isActivelyStreamingReply =
    streaming &&
    Boolean(
      lastMsg && lastMsg.role === 'bot' && lastMsg.kind !== 'murmur' && lastMsg.content.trim(),
    )
  const showThinking =
    streaming &&
    (hasInlineThinking ||
      liveMurmurs.length > 0 ||
      !lastMsg ||
      lastMsg.role === 'user' ||
      isActivelyStreamingReply)

  return {
    items,
    showThinking,
    activeMurmurText: liveMurmurs.at(-1)?.content ?? '',
    liveStepCount: liveMurmurs.length,
    thinkingPhase: isActivelyStreamingReply
      ? 'streaming'
      : liveMurmurs.length > 0
        ? 'working'
        : 'thinking',
  }
}
