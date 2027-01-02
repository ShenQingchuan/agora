import type { JsonValue } from '@earendil-works/chord/json'
import type { Conversation, Cursor, EntryId } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry, defineEntry, UserEntry } from '@earendil-works/pi-durable'
import {
  BackgroundTaskAnchorEntry,
  BackgroundTaskReportEntry,
  type BackgroundTaskAnchorData,
  type BackgroundTaskReportData,
  type ChatImageRefDTO,
  type SimpleChatMessage,
} from '../../core/actor'
import {
  buildChatImageUrl,
  CHAT_IMAGE_REF_PREFIX,
  imageIdFromChatRef,
  mimeFromChatImageId,
} from '../../core/media/chat-resources'
import { BOOTSTRAP_MARKER } from './types'

export const DEFAULT_HISTORY_WINDOW_MS = 24 * 60 * 60 * 1000

export interface SimpleHistoryPage {
  messages: SimpleChatMessage[]
  hasMore: boolean
  nextBeforeEntryId?: string
  foldedOlderCount: number
  foldedOlderHasMore: boolean
}

export interface LoadSimpleHistoryPageOptions {
  limit?: number
  beforeEntryId?: string
  recentWindowMs?: number
  nowMs?: number
  botId?: string
}

export interface ChatUserMessageEntryData {
  [key: string]: JsonValue
  text: string
  createdAt: number
}

export const ChatUserMessageEntry = defineEntry<ChatUserMessageEntryData>('agora.user_message')

function extractImageRefsFromContent(content: unknown, botId?: string): ChatImageRefDTO[] {
  if (!Array.isArray(content)) return []
  const refs: ChatImageRefDTO[] = []
  for (const part of content) {
    if (!part || typeof part !== 'object') continue
    const rec = part as { type?: unknown; data?: unknown; mimeType?: unknown }
    if (rec.type !== 'image' || typeof rec.data !== 'string') continue
    if (!rec.data.startsWith(CHAT_IMAGE_REF_PREFIX)) continue
    const imageId = imageIdFromChatRef(rec.data)
    if (!imageId) continue
    const mimeType = mimeFromChatImageId(imageId) ?? 'image/png'
    refs.push({
      id: imageId,
      url: botId ? buildChatImageUrl(botId, imageId) : rec.data,
      mimeType,
      size: 1,
    })
  }
  return refs
}

function projectEntryToMessage(
  entry: unknown,
  botId?: string,
): {
  entryId: number
  message: SimpleChatMessage
} | null {
  if (!entry || typeof entry !== 'object') return null
  const record = entry as { id: string | number; kind?: string; timestamp?: number }
  const entryId = Number(record.id)
  if (!Number.isSafeInteger(entryId)) return null

  if (ChatUserMessageEntry.is(entry as never)) {
    const data = (entry as { data: ChatUserMessageEntryData }).data
    const text = typeof data?.text === 'string' ? data.text.trim() : ''
    if (text.startsWith(BOOTSTRAP_MARKER)) return null
    const rawImages = data?.images
    const images =
      Array.isArray(rawImages) && rawImages.length > 0
        ? (rawImages as unknown as ChatImageRefDTO[])
        : undefined
    const clientMessageId =
      typeof data?.clientMessageId === 'string' && data.clientMessageId
        ? data.clientMessageId
        : undefined
    if (!text && !images) return null
    return {
      entryId,
      message: {
        id: String(record.id),
        role: 'user',
        content: text,
        ...(images ? { images } : {}),
        ...(clientMessageId ? { clientMessageId } : {}),
        createdAt: data.createdAt || record.timestamp || Date.now(),
      },
    }
  }

  if (record.kind === UserEntry.kind) {
    const userEntry = entry as unknown as {
      id: string | number
      timestamp?: number
      model?:
        | { content?: unknown; timestamp?: number }
        | Array<{ content?: unknown; timestamp?: number }>
    }
    const modelItems = Array.isArray(userEntry.model)
      ? userEntry.model
      : userEntry.model
        ? [userEntry.model]
        : []
    const text = modelItems
      .map((m) => extractTextFromContent(m?.content))
      .join('')
      .trim()
    const images = modelItems.flatMap((m) => extractImageRefsFromContent(m?.content, botId))
    if (text.startsWith(BOOTSTRAP_MARKER)) return null
    if (!text && images.length === 0) return null
    return {
      entryId,
      message: {
        id: String(userEntry.id),
        role: 'user',
        content: text,
        ...(images.length > 0 ? { images } : {}),
        createdAt: modelItems[0]?.timestamp ?? userEntry.timestamp ?? Date.now(),
      },
    }
  }

  if (record.kind === AssistantEntry.kind) {
    const assistantEntry = entry as unknown as {
      id: string | number
      timestamp?: number
      model?: Array<{ content?: unknown; timestamp?: number }>
    }
    const modelItems = assistantEntry.model ?? []
    if (modelItems.some((m) => hasMurmurToolCall(m?.content))) {
      return null
    }
    const text = modelItems
      .map((m) => extractTextFromContent(m?.content))
      .join('')
      .trim()
    if (!text) return null
    return {
      entryId,
      message: {
        id: String(assistantEntry.id),
        role: 'bot',
        content: text,
        createdAt: assistantEntry.model?.[0]?.timestamp ?? assistantEntry.timestamp ?? Date.now(),
      },
    }
  }

  if (ScheduleReportEntry.is(entry as never)) {
    const reportText = (entry as { data: ScheduleReportData }).data.text.trim()
    if (!reportText) return null
    return {
      entryId,
      message: {
        id: String(record.id),
        role: 'bot',
        content: reportText,
        createdAt: (entry as { data: ScheduleReportData }).data.createdAt || Date.now(),
      },
    }
  }

  if (BackgroundTaskAnchorEntry.is(entry as never)) {
    const data = (entry as { data: BackgroundTaskAnchorData }).data
    if (!data?.taskId) return null
    return {
      entryId,
      message: {
        id: String(record.id),
        role: 'bot',
        kind: 'task',
        taskId: data.taskId,
        content: data.title,
        createdAt: data.createdAt || Date.now(),
      },
    }
  }

  if (BackgroundTaskReportEntry.is(entry as never)) {
    const data = (entry as { data: BackgroundTaskReportData }).data
    const reportText = data?.text?.trim()
    if (!reportText) return null
    return {
      entryId,
      message: {
        id: String(record.id),
        role: 'bot',
        content: reportText,
        createdAt: data.createdAt || Date.now(),
      },
    }
  }

  return null
}

/**
 * Loads chat history in pages:
 * - Initial load (no `beforeEntryId`): loads at most `recentWindowMs` (default 24h) of messages
 *   and stops right after crossing the 24h boundary, returning `foldedOlderCount` + `nextBeforeEntryId`
 *   for the manual "Collapsed N(+) messages older than 24h" button.
 * - Earlier page (`beforeEntryId` set): loads up to `limit` older visible messages using `maxEntryId`
 *   cursor pagination for the manual "Earlier messages" button.
 */
export async function loadSimpleHistoryPage(
  conv: Conversation,
  options: LoadSimpleHistoryPageOptions = {},
): Promise<SimpleHistoryPage> {
  const limit = Math.max(1, Math.min(100, options.limit ?? 50))
  const batchSize = Math.max(24, Math.min(80, limit))
  const nowMs = options.nowMs ?? Date.now()

  // Mode B: explicit earlier page load (clicked "collapsed >24h" or "earlier messages")
  if (options.beforeEntryId !== undefined) {
    const parsedMax = Number(options.beforeEntryId)
    if (!Number.isSafeInteger(parsedMax) || parsedMax < 0) {
      return {
        messages: [],
        hasMore: false,
        foldedOlderCount: 0,
        foldedOlderHasMore: false,
      }
    }

    const collected: Array<{ entryId: number; message: SimpleChatMessage }> = []
    let cursor: Cursor | undefined
    let hasMoreVisible = false

    for (let rounds = 0; rounds < 8; rounds++) {
      const page = await conv.entries(
        { order: 'descending', maxEntryId: parsedMax as EntryId },
        batchSize,
        cursor,
        BACKGROUND_CONTEXT,
      )
      for (const entry of page.items) {
        const projected = projectEntryToMessage(entry, options.botId)
        if (!projected) continue
        if (collected.length < limit) {
          collected.push(projected)
        } else {
          hasMoreVisible = true
          break
        }
      }
      if (hasMoreVisible || !page.next) {
        if (!hasMoreVisible && page.next && collected.length >= limit) {
          hasMoreVisible = true
        }
        break
      }
      cursor = page.next
    }

    const oldestEntryId = collected.at(-1)?.entryId
    return {
      messages: collected.map((c) => c.message).reverse(),
      hasMore: hasMoreVisible && oldestEntryId !== undefined && oldestEntryId > 0,
      nextBeforeEntryId:
        hasMoreVisible && oldestEntryId !== undefined && oldestEntryId > 0
          ? String(oldestEntryId - 1)
          : undefined,
      foldedOlderCount: 0,
      foldedOlderHasMore: false,
    }
  }

  // Mode A: initial load capped to the recent 24-hour window
  const cutoffMs =
    options.recentWindowMs === undefined
      ? nowMs - DEFAULT_HISTORY_WINDOW_MS
      : nowMs - options.recentWindowMs
  const recent: Array<{ entryId: number; message: SimpleChatMessage }> = []
  let foldedOlderCount = 0
  let foldedOlderHasMore = false
  let firstOlderEntryId: number | undefined
  let hitLimitWithinWindow = false
  let cursor: Cursor | undefined

  for (let rounds = 0; rounds < 8; rounds++) {
    const page = await conv.entries({ order: 'descending' }, batchSize, cursor, BACKGROUND_CONTEXT)

    let crossedCutoff = false
    for (const entry of page.items) {
      const projected = projectEntryToMessage(entry, options.botId)
      if (!projected) continue

      if (!crossedCutoff && projected.message.createdAt >= cutoffMs) {
        if (recent.length < limit) {
          recent.push(projected)
        } else {
          hitLimitWithinWindow = true
          break
        }
      } else {
        crossedCutoff = true
        if (firstOlderEntryId === undefined) {
          firstOlderEntryId = projected.entryId
        }
        foldedOlderCount += 1
      }
    }

    if (hitLimitWithinWindow) {
      break
    }

    if (crossedCutoff) {
      foldedOlderHasMore = Boolean(page.next)
      break
    }

    if (!page.next) {
      break
    }
    cursor = page.next
  }

  if (hitLimitWithinWindow) {
    const oldestRecentId = recent.at(-1)?.entryId
    const canLoadMore = oldestRecentId !== undefined && oldestRecentId > 0
    return {
      messages: recent.map((c) => c.message).reverse(),
      hasMore: canLoadMore,
      nextBeforeEntryId: canLoadMore ? String(oldestRecentId - 1) : undefined,
      foldedOlderCount: 0,
      foldedOlderHasMore: false,
    }
  }

  if (foldedOlderCount > 0 && firstOlderEntryId !== undefined) {
    return {
      messages: recent.map((c) => c.message).reverse(),
      hasMore: true,
      nextBeforeEntryId: String(firstOlderEntryId),
      foldedOlderCount,
      foldedOlderHasMore,
    }
  }

  return {
    messages: recent.map((c) => c.message).reverse(),
    hasMore: false,
    foldedOlderCount: 0,
    foldedOlderHasMore: false,
  }
}

export async function loadSimpleHistory(
  conv: Conversation,
  limit = 50,
  botId?: string,
): Promise<SimpleChatMessage[]> {
  const page = await conv.entries({ order: 'descending' }, limit * 2, undefined, BACKGROUND_CONTEXT)
  const messages: SimpleChatMessage[] = []

  for (const entry of [...page.items].reverse()) {
    const projected = projectEntryToMessage(entry, botId)
    if (projected) {
      messages.push(projected.message)
    }
  }

  return messages.slice(-limit)
}

export interface ScheduleReportData {
  [key: string]: string | number
  scheduleId: string
  title: string
  status: 'ok' | 'error'
  text: string
  createdAt: number
}

export const ScheduleReportEntry = defineEntry<ScheduleReportData>('agora.schedule_report')

export function hasMurmurToolCall(content: unknown): boolean {
  if (!Array.isArray(content)) return false
  return content.some(
    (b) =>
      b &&
      typeof b === 'object' &&
      (b as { type?: string; name?: string }).type === 'toolCall' &&
      (b as { name?: string }).name === 'murmur',
  )
}

export function extractTextFromContent(content: unknown): string {
  if (typeof content === 'string') return content
  if (!Array.isArray(content)) return ''
  return content
    .filter(
      (b): b is { type: 'text'; text: string } =>
        Boolean(b) &&
        typeof b === 'object' &&
        (b as { type?: unknown }).type === 'text' &&
        typeof (b as { text?: unknown }).text === 'string',
    )
    .map((b) => b.text)
    .join('')
}

export function extractAssistantEntryTextAndError(entry: unknown): {
  text: string
  errorMessage: string
} {
  const modelMsgs = (
    entry as
      | { model?: Array<{ content?: unknown; errorMessage?: string; stopReason?: string }> }
      | undefined
  )?.model
  const text = (modelMsgs ?? [])
    .map((m) => extractTextFromContent(m?.content))
    .join('')
    .trim()
  const errorMessage = (modelMsgs ?? []).find((m) => m?.errorMessage)?.errorMessage ?? ''
  return { text, errorMessage }
}
