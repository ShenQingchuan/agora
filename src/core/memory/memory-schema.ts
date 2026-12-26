import { z } from 'zod'

export const MEMORY_CONSOLIDATED_MAX_CHARS = 2000
export const MEMORY_BUFFER_MAX_CHARS = 2500
export const MEMORY_ITEM_MAX_CHARS = 200
export const MEMORY_NOTE_MAX_CHARS = 3000
export const MEMORY_MAX_NOTES = 100

export const MEMORY_SECTIONS = ['preference', 'ongoing', 'agreement'] as const
export type MemorySection = (typeof MEMORY_SECTIONS)[number]

export const SECTION_LABELS: Record<MemorySection, string> = {
  preference: '偏好',
  ongoing: '进行中',
  agreement: '约定',
}

export const NOTE_NAME_REGEX = /^[a-z0-9-]+$/

export interface MemoryPairScope {
  botId: string
  userId: string
}

export interface MemoryItemRecord {
  id: string
  botId: string
  userId: string
  aliasNo: number
  section: MemorySection
  content: string
  noteName: string | null
  lastConfirmed: string | null
  confirmations: number
  createdAt: number
  updatedAt: number
}

export interface MemoryNoteRecord {
  botId: string
  userId: string
  name: string
  type: string
  summary: string
  validFrom: string | null
  validUntil: string | null
  body: string
  lastConfirmed: string | null
  confirmations: number
  createdAt: number
  updatedAt: number
}

export interface MemoryForgottenRecord {
  id: string
  botId: string
  userId: string
  content: string
  forgottenAt: number
}

export interface MemoryStoreOptions {
  now?: () => number
  idFactory?: () => string
  maxConsolidatedChars?: number
  maxBufferChars?: number
  maxItemChars?: number
  maxNoteChars?: number
  maxNotes?: number
}

export const memoryAddItemSchema = z.object({
  section: z.enum(MEMORY_SECTIONS),
  content: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  noteName: z.string().regex(NOTE_NAME_REGEX).optional(),
})

export const memoryReplaceItemSchema = z.object({
  alias: z.union([z.string(), z.number()]),
  content: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  noteName: z
    .string()
    .refine((v) => v === '' || NOTE_NAME_REGEX.test(v), {
      message: 'noteName must be empty or match /^[a-z0-9-]+$/',
    })
    .optional(),
})

export const memoryForgetItemSchema = z.object({
  alias: z.union([z.string(), z.number()]),
})

export const memoryAppendNoteSchema = z.object({
  name: z.string().regex(NOTE_NAME_REGEX),
  summary: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  content: z.string().trim().min(1).max(MEMORY_NOTE_MAX_CHARS),
  type: z.string().trim().min(1).max(40).optional(),
})

export const memoryReadNoteSchema = z.object({
  name: z.string().regex(NOTE_NAME_REGEX),
})

export const memoryForgetNoteSchema = z.object({
  name: z.string().regex(NOTE_NAME_REGEX),
})

export type MemoryAddItemInput = z.infer<typeof memoryAddItemSchema>
export type MemoryReplaceItemInput = z.infer<typeof memoryReplaceItemSchema>
export type MemoryForgetItemInput = z.infer<typeof memoryForgetItemSchema>
export type MemoryAppendNoteInput = z.infer<typeof memoryAppendNoteSchema>
export type MemoryReadNoteInput = z.infer<typeof memoryReadNoteSchema>
export type MemoryForgetNoteInput = z.infer<typeof memoryForgetNoteSchema>

export class MemoryError extends Error {
  readonly code:
    | 'INVALID_INPUT'
    | 'NOT_FOUND'
    | 'BUDGET_EXCEEDED'
    | 'BLACKLISTED'
    | 'INVALID_ALIAS'
    | 'NOTE_NOT_FOUND'
    | 'NOTE_LIMIT_EXCEEDED'

  constructor(code: MemoryError['code'], message: string) {
    super(message)
    this.name = 'MemoryError'
    this.code = code
  }
}

export function parseMemoryInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new MemoryError('INVALID_INPUT', result.error.issues.map((i) => i.message).join('; '))
  }
  return result.data
}
