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
  conversationId?: string
}

/** Habit guidance injected into every model turn: tool calls are hidden, so narrate progress naturally. */
export const MURMUR_HABIT_SECTION = [
  '【边做边说】',
  '使用者看不到你调用了哪些工具、工具返回了什么，只能看到你说的话；你埋头连续调用工具时，对方只能干等。所以要像同事一样边做边用 murmur 说进展：',
  '1. 一件事要调用两轮以上工具时，在第一批工具调用里同时带上一次 murmur，简短说明打算怎么做。',
  '2. 之后每拿到一批结果、还要继续调用工具时，在下一批调用里同时带上 murmur，交代刚确认的关键点或下一步动作。',
  '3. 每次 murmur 必须极简短：只写 1 句纯文本短话（中文尽量控制在 10–25 字内，不超过 35 字），不要用 Markdown、不要分点或展开细节，不重复上一句，也不要把最终答案拆开提前说。',
  'murmur 可以和其他工具放在同一批里一起调用，不用单独等一轮。只调用一轮工具就能答完、闲聊、一问一答时不说；全部做完后照常用正常回答交付结果。',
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
          '给使用者发一句极简短的进展提示（中文 10–25 字内、纯文本单句，说明刚弄清了什么或下一步做什么），实时显示在等待态。任务要调用两轮以上工具时与其他工具同批调用；最终结果仍用正常回答交付。',
        parameters: {
          type: 'object',
          required: ['message'],
          properties: {
            message: {
              type: 'string',
              description:
                '一句极简短的纯文本进展（中文尽量 10–25 字、不超过 35 字，不要 Markdown 或长句），不重复之前说过的话',
            },
          },
        } as const,
        execute: async (args, api) => {
          const rawMessage = (args as { message?: unknown } | undefined)?.message
          const text = typeof rawMessage === 'string' ? rawMessage.trim() : ''
          if (!text) {
            return {
              output: [{ type: 'text' as const, text: '进展内容是空的，请写一句具体的进展再发。' }],
              isError: true,
            }
          }
          const timestamp = Date.now()
          options?.onMurmur?.({
            text,
            timestamp,
            conversationId: api ? String(api.conversationId) : undefined,
          })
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
