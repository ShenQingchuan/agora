import type { Conversation } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry, ToolResultEntry, UserEntry } from '@earendil-works/pi-durable'
import { readMurmurFromToolResult, type SimpleChatMessage } from '../../core/actor'
import { BOOTSTRAP_MARKER } from './types'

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

export async function loadSimpleHistory(
  conv: Conversation,
  limit = 50,
): Promise<SimpleChatMessage[]> {
  const page = await conv.entries({ order: 'descending' }, limit * 2, undefined, BACKGROUND_CONTEXT)
  const messages: SimpleChatMessage[] = []

  for (const entry of [...page.items].reverse()) {
    if (entry.kind === UserEntry.kind) {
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
      if (text && !text.startsWith(BOOTSTRAP_MARKER)) {
        messages.push({
          id: String(userEntry.id),
          role: 'user',
          content: text,
          createdAt: modelItems[0]?.timestamp ?? userEntry.timestamp ?? Date.now(),
        })
      }
    } else if (entry.kind === ToolResultEntry.kind) {
      const toolEntry = entry as unknown as {
        id: string | number
        timestamp?: number
        model?: Array<{ timestamp?: number }>
      }
      const modelItems = Array.isArray(toolEntry.model) ? toolEntry.model : []
      modelItems.forEach((m, index) => {
        const murmurText = readMurmurFromToolResult(m)
        if (murmurText) {
          messages.push({
            id: `murmur_${String(toolEntry.id)}_${index}`,
            role: 'bot',
            kind: 'murmur',
            content: murmurText,
            createdAt: m?.timestamp ?? toolEntry.timestamp ?? Date.now(),
          })
        }
      })
    } else if (entry.kind === AssistantEntry.kind) {
      const assistantEntry = entry as unknown as {
        id: string | number
        timestamp?: number
        model?: Array<{ content?: unknown; timestamp?: number }>
      }
      const modelItems = assistantEntry.model ?? []
      // If this assistant turn called `murmur`, skip its redundant text part because
      // the paired `murmur` toolResult entry immediately follows as the progress bubble.
      if (modelItems.some((m) => hasMurmurToolCall(m?.content))) {
        continue
      }
      const text = modelItems
        .map((m) => extractTextFromContent(m?.content))
        .join('')
        .trim()
      if (text) {
        messages.push({
          id: String(assistantEntry.id),
          role: 'bot',
          content: text,
          createdAt: assistantEntry.model?.[0]?.timestamp ?? assistantEntry.timestamp ?? Date.now(),
        })
      }
    }
  }

  return messages.slice(-limit)
}
