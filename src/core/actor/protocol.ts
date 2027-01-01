import { z } from 'zod'

/**
 * Clean WebSocket protocol between Vue frontend and BotDurableObject (/ws/bots/:botId).
 * Strictly hides internal tool calls / thinking chains per Agora product spec.
 */

export const backgroundTaskStatusSchema = z.enum([
  'queued',
  'running',
  'sleeping',
  'completed',
  'failed',
  'cancelled',
])

export type BackgroundTaskStatus = z.infer<typeof backgroundTaskStatusSchema>

export const backgroundTaskProgressItemSchema = z.object({
  text: z.string(),
  at: z.number(),
})

export type BackgroundTaskProgressItem = z.infer<typeof backgroundTaskProgressItemSchema>

export const backgroundTaskPostRefSchema = z.object({
  postId: z.string(),
  title: z.string(),
  channel: z.string().optional(),
})

export type BackgroundTaskPostRef = z.infer<typeof backgroundTaskPostRefSchema>

export const backgroundTaskSchema = z.object({
  id: z.string(),
  title: z.string(),
  prompt: z.string(),
  status: backgroundTaskStatusSchema,
  progress: z.array(backgroundTaskProgressItemSchema),
  resultText: z.string().optional(),
  errorMessage: z.string().optional(),
  publishedPosts: z.array(backgroundTaskPostRefSchema),
  createdAt: z.number(),
  startedAt: z.number().optional(),
  endedAt: z.number().optional(),
  updatedAt: z.number(),
})

export type BackgroundTaskDTO = z.infer<typeof backgroundTaskSchema>

export const simpleChatMessageSchema = z.object({
  id: z.string(),
  role: z.enum(['user', 'bot']),
  kind: z.enum(['message', 'murmur', 'task']).optional(),
  taskId: z.string().optional(),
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
  z.object({
    type: z.literal('task.cancel'),
    conversationId: z.string().min(1).max(120).default('primary'),
    taskId: z.string().trim().min(1).max(120),
  }),
])

export type ClientWsMessage = z.infer<typeof clientWsMessageSchema>

export type ServerWsMessage =
  | {
      type: 'chat.history_page'
      conversationId: string
      mode?: 'initial' | 'prepend'
      messages: SimpleChatMessage[]
      tasks?: BackgroundTaskDTO[]
      hasMore: boolean
      nextBeforeEntryId?: string
      foldedOlderCount?: number
      foldedOlderHasMore?: boolean
      running?: boolean
      streamingMessage?: SimpleChatMessage
    }
  | {
      type: 'task.updated'
      conversationId: string
      task: BackgroundTaskDTO
      anchorMessage?: SimpleChatMessage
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
