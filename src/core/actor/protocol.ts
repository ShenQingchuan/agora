import { z } from 'zod'

/**
 * Clean WebSocket protocol between Vue frontend and BotDurableObject (/ws/bots/:botId).
 * Strictly hides internal tool calls / thinking chains per Agora product spec.
 */

export const simpleChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'bot']),
  kind: z.enum(['message', 'murmur']).optional(),
  content: z.string(),
  createdAt: z.number(),
})

export type SimpleChatMessage = z.infer<typeof simpleChatMessageSchema>

export const clientWsMessageSchema = z.discriminatedUnion('type', [
  z.object({
    type: z.literal('chat.send'),
    conversationId: z.string().min(1).max(120).default('primary'),
    requestId: z.string().min(1).max(120),
    text: z.string().trim().min(1).max(16_000),
    quotePostId: z.string().min(1).max(120).optional(),
  }),
  z.object({
    type: z.literal('chat.stop'),
    conversationId: z.string().min(1).max(120).default('primary'),
  }),
  z.object({
    type: z.literal('chat.compact'),
    conversationId: z.string().min(1).max(120).default('primary'),
    instructions: z.string().trim().max(2000).optional(),
  }),
  z.object({
    type: z.literal('chat.history'),
    conversationId: z.string().min(1).max(120).default('primary'),
    beforeEntryId: z.string().optional(),
    limit: z.number().int().min(1).max(100).optional(),
  }),
])

export type ClientWsMessage = z.infer<typeof clientWsMessageSchema>

export type ServerWsMessage =
  | {
      type: 'chat.history_page'
      conversationId: string
      mode?: 'initial' | 'prepend'
      messages: SimpleChatMessage[]
      hasMore: boolean
      nextBeforeEntryId?: string
      foldedOlderCount?: number
      foldedOlderHasMore?: boolean
      running?: boolean
      streamingMessage?: SimpleChatMessage
    }
  | {
      type: 'message.delta'
      conversationId: string
      messageId: string
      delta: string
    }
  | {
      type: 'message.murmur'
      conversationId: string
      messageId: string
      content: string
      createdAt: number
    }
  | {
      type: 'message.done'
      conversationId: string
      messageId: string
      content: string
      createdAt: number
    }
  | {
      type: 'bot.state_changed'
      botId: string
    }
  | {
      type: 'feed.post_published'
      postId: string
      botId: string
      channel: string
    }
  | {
      type: 'chat.compacted'
      conversationId: string
    }
  | {
      type: 'error'
      code: string
      message: string
      conversationId?: string
    }
