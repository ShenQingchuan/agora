import { z } from 'zod'
import {
  MEMORY_ITEM_MAX_CHARS,
  MEMORY_NOTE_MAX_CHARS,
  MEMORY_SECTIONS,
  type MemoryForgottenRecord,
  type MemoryItemRecord,
  type MemoryNoteRecord,
  type MemorySection,
  NOTE_NAME_REGEX,
} from './memory-schema'

export const DREAM_EPISODE_THRESHOLD = 5
export const DREAM_AGE_DAYS_THRESHOLD = 3

const dreamMetaSchema = {
  reason: z.string().trim().min(1).max(300),
  episodes: z.array(z.number().int().min(1)),
}

export const dreamAddItemSchema = z.object({
  section: z.enum(MEMORY_SECTIONS),
  content: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  noteName: z.string().regex(NOTE_NAME_REGEX).optional(),
  ...dreamMetaSchema,
})

export const dreamReplaceItemSchema = z.object({
  alias: z.union([z.string(), z.number()]),
  content: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  noteName: z
    .string()
    .refine((v) => v === '' || NOTE_NAME_REGEX.test(v), {
      message: 'noteName must be empty or match /^[a-z0-9-]+$/',
    })
    .optional(),
  ...dreamMetaSchema,
})

export const dreamRemoveItemSchema = z.object({
  alias: z.union([z.string(), z.number()]),
  ...dreamMetaSchema,
})

export const dreamMoveItemToNoteSchema = z.object({
  alias: z.union([z.string(), z.number()]),
  noteName: z.string().regex(NOTE_NAME_REGEX),
  summary: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  body: z.string().trim().max(MEMORY_NOTE_MAX_CHARS).optional(),
  type: z.string().trim().min(1).max(40).optional(),
  ...dreamMetaSchema,
})

export const dreamPromoteNoteSchema = z.object({
  noteName: z.string().regex(NOTE_NAME_REGEX),
  section: z.enum(MEMORY_SECTIONS),
  content: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  keepNote: z.boolean().optional(),
  ...dreamMetaSchema,
})

export const dreamWriteNoteSchema = z.object({
  name: z.string().regex(NOTE_NAME_REGEX),
  summary: z.string().trim().min(1).max(MEMORY_ITEM_MAX_CHARS),
  body: z.string().trim().min(1).max(MEMORY_NOTE_MAX_CHARS),
  type: z.string().trim().min(1).max(40).optional(),
  validFrom: z.string().nullable().optional(),
  validUntil: z.string().nullable().optional(),
  ...dreamMetaSchema,
})

export const dreamRemoveNoteSchema = z.object({
  name: z.string().regex(NOTE_NAME_REGEX),
  ...dreamMetaSchema,
})

export const dreamConfirmSchema = z.object({
  targetType: z.enum(['item', 'note']),
  target: z.union([z.string(), z.number()]),
  ...dreamMetaSchema,
})

export const dreamViewDraftSchema = z.object({})
export const dreamCommitSchema = z.object({})

export type DreamOperation =
  | ({ op: 'dream_add_item' } & z.infer<typeof dreamAddItemSchema>)
  | ({ op: 'dream_replace_item' } & z.infer<typeof dreamReplaceItemSchema>)
  | ({ op: 'dream_remove_item' } & z.infer<typeof dreamRemoveItemSchema>)
  | ({ op: 'dream_move_item_to_note' } & z.infer<typeof dreamMoveItemToNoteSchema>)
  | ({ op: 'dream_promote_note' } & z.infer<typeof dreamPromoteNoteSchema>)
  | ({ op: 'dream_write_note' } & z.infer<typeof dreamWriteNoteSchema>)
  | ({ op: 'dream_remove_note' } & z.infer<typeof dreamRemoveNoteSchema>)
  | ({ op: 'dream_confirm' } & z.infer<typeof dreamConfirmSchema>)

export type DreamDraftOpName = DreamOperation['op']

export interface DreamSnapshot {
  capturedAt: number
  policyHash: string | null
  episodeFromSeq: number | null
  episodeToSeq: number | null
  items: MemoryItemRecord[]
  notes: MemoryNoteRecord[]
  forgotten: MemoryForgottenRecord[]
}

export interface DreamChangeEntry {
  op: DreamDraftOpName
  target: string
  status: 'applied' | 'conflict' | 'skipped'
  detail?: string
}

export interface DreamConsolidationRecord {
  id: string
  botId: string
  userId: string
  nightDate: string
  status: 'running' | 'completed' | 'skipped' | 'failed'
  reason: string
  episodeFromSeq: number | null
  episodeToSeq: number | null
  snapshot: DreamSnapshot | null
  draft: DreamOperation[]
  changes: DreamChangeEntry[]
  failureReason: string | null
  startedAt: number
  finishedAt: number | null
}

export interface DreamTriggerResult {
  shouldRun: boolean
  reason: 'episodes' | 'age' | 'policy' | 'none'
  unconsolidatedCount: number
  oldestAgeDays: number
}

export interface ProjectedItem {
  aliasNo: number
  section: MemorySection
  content: string
  noteName: string | null
  confirmations: number
  lastConfirmed: string | null
  isNew?: boolean
}

export interface ProjectedNote {
  name: string
  type: string
  summary: string
  validFrom: string | null
  validUntil: string | null
  body: string
  confirmations: number
  lastConfirmed: string | null
  isNew?: boolean
}

export interface DreamDraftView {
  items: ProjectedItem[]
  notes: ProjectedNote[]
  renderedPrompt: string
  charCount: number
  maxChars: number
  noteCount: number
  maxNotes: number
  opsCount: number
}

export interface DreamCommitResult {
  consolidationId: string
  status: 'completed'
  changes: DreamChangeEntry[]
  appliedCount: number
  conflictCount: number
  skippedCount: number
  consolidatedEpisodes: number
}

export interface DreamEngineOptions {
  now?: () => number
  idFactory?: () => string
  maxConsolidatedChars?: number
  maxItemChars?: number
  maxNoteChars?: number
  maxNotes?: number
  runInTransaction?: <T>(fn: () => Promise<T>) => Promise<T>
}

export class DreamError extends Error {
  readonly code:
    | 'INVALID_INPUT'
    | 'NOT_FOUND'
    | 'INVALID_STATE'
    | 'BUDGET_EXCEEDED'
    | 'BLACKLISTED'
    | 'NOTE_LIMIT_EXCEEDED'

  constructor(code: DreamError['code'], message: string) {
    super(message)
    this.name = 'DreamError'
    this.code = code
  }
}

export function parseDreamInput<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new DreamError('INVALID_INPUT', result.error.issues.map((i) => i.message).join('; '))
  }
  return result.data
}
