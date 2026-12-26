import type { Extension } from '@earendil-works/pi-durable'
import { defineExtension, defineTool, section } from '@earendil-works/pi-durable'

export const PLATFORM_MURMUR_EXTENSION_NAME = 'agora-platform-murmur'
export const MURMUR_TOOL_NAME = 'murmur'
/** Marker on toolResult.details so history replay projects murmur updates as normal Bot bubbles. */
export const MURMUR_DETAILS_KIND = 'agora-murmur'

export interface MurmurDetails {
  kind: typeof MURMUR_DETAILS_KIND
  text: string
}

export interface MurmurEvent {
  text: string
  timestamp: number
}

/** Habit guidance injected into every model turn: tool calls are hidden, so narrate progress naturally. */
export const MURMUR_HABIT_SECTION = [
  '【边做边说】',
  '使用者看不到你调用了哪些工具、工具返回了什么，只能看到你说的话；你埋头连续调用工具时，对方只能干等。所以要像同事一样边做边用 murmur 说进展：',
  '1. 一件事要调用两轮以上工具时，在第一批工具调用里同时带上一次 murmur，一句话说你打算怎么做。',
  '2. 之后每拿到一批结果、还要继续调用工具时，在下一批调用里同时带上 murmur，说刚弄清了什么、接下来做什么。',
  'murmur 可以和其他工具放在同一批里一起调用，不用单独等一轮。每句一两句话，只说新进展，不重复上一句，也不要在调用 murmur 的同一轮正文里再重复说一遍，更不要把最终答案拆开提前说。',
  '只调用一轮工具就能答完、闲聊、一问一答时不说。全部做完后照常用正常回答交付结果。',
].join('\n')

export function readMurmurFromToolResult(item: unknown): string | undefined {
  if (!item || typeof item !== 'object') return undefined
  const record = item as {
    role?: string
    isError?: boolean
    details?: { kind?: unknown; text?: unknown }
  }
  if (record.role !== 'toolResult' || record.isError) return undefined
  if (record.details?.kind !== MURMUR_DETAILS_KIND) return undefined
  if (typeof record.details.text !== 'string') return undefined
  const text = record.details.text.trim()
  return text || undefined
}

export function createPlatformMurmurExtension(options?: {
  onMurmur?: (event: MurmurEvent) => void
}): Extension {
  return defineExtension({
    name: PLATFORM_MURMUR_EXTENSION_NAME,
    sections: [section('agora-murmur-habit', async () => MURMUR_HABIT_SECTION)],
    tools: [
      defineTool({
        name: MURMUR_TOOL_NAME,
        description:
          '给使用者发一句进展（刚弄清了什么、接下来做什么），立刻显示在对话里。任务要调用两轮以上工具时使用：和其他工具放在同一批调用里一起发出。最终结果仍用正常回答交付。',
        parameters: {
          type: 'object',
          required: ['message'],
          properties: {
            message: {
              type: 'string',
              description: '一两句口语化的进展，可以用 Markdown，不重复之前说过的话',
            },
          },
        } as const,
        execute: async (args) => {
          const rawMessage = (args as { message?: unknown } | undefined)?.message
          const text = typeof rawMessage === 'string' ? rawMessage.trim() : ''
          if (!text) {
            return {
              output: [{ type: 'text' as const, text: '进展内容是空的，请写一句具体的进展再发。' }],
              isError: true,
            }
          }
          const timestamp = Date.now()
          options?.onMurmur?.({ text, timestamp })
          const details: MurmurDetails = { kind: MURMUR_DETAILS_KIND, text }
          return {
            output: [
              {
                type: 'text' as const,
                text: '已经告诉使用者了，继续干活；不要在最终回答里重复这句进展。',
              },
            ],
            details,
          } as never
        },
      }),
    ],
  })
}
