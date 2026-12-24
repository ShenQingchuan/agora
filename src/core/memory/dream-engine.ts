import { z } from 'zod'
import type { SqlExecutor } from '../db/types'
import { type EpisodesStore } from './episodes-store'
import {
  formatAlias,
  formatIsoDateBeijing,
  isBlacklistedContent,
  MEMORY_CONSOLIDATED_MAX_CHARS,
  MEMORY_ITEM_MAX_CHARS,
  MEMORY_MAX_NOTES,
  MEMORY_NOTE_MAX_CHARS,
  MEMORY_SECTIONS,
  type MemoryForgottenRecord,
  type MemoryItemRecord,
  type MemoryNoteRecord,
  type MemoryPairScope,
  type MemorySection,
  type MemoryStore,
  NOTE_NAME_REGEX,
  parseAlias,
  renderMemoryPrompt,
} from './memory-store'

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

interface ProjectedItem {
  aliasNo: number
  section: MemorySection
  content: string
  noteName: string | null
  confirmations: number
  lastConfirmed: string | null
  isNew?: boolean
}

interface ProjectedNote {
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

interface ConsolidationRow extends Record<string, unknown> {
  id: string
  bot_id: string
  user_id: string
  night_date: string
  status: string
  reason: string
  episode_from_seq: number | null
  episode_to_seq: number | null
  snapshot_json: string | null
  draft_json: string | null
  changes_json: string | null
  failure_reason: string | null
  started_at: number
  finished_at: number | null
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

function defaultIdFactory(): string {
  return crypto.randomUUID()
}

function mapConsolidationRow(row: ConsolidationRow): DreamConsolidationRecord {
  return {
    id: row.id,
    botId: row.bot_id,
    userId: row.user_id,
    nightDate: row.night_date,
    status: row.status as DreamConsolidationRecord['status'],
    reason: row.reason,
    episodeFromSeq: row.episode_from_seq === null ? null : Number(row.episode_from_seq),
    episodeToSeq: row.episode_to_seq === null ? null : Number(row.episode_to_seq),
    snapshot: row.snapshot_json ? (JSON.parse(row.snapshot_json) as DreamSnapshot) : null,
    draft: row.draft_json ? (JSON.parse(row.draft_json) as DreamOperation[]) : [],
    changes: row.changes_json ? (JSON.parse(row.changes_json) as DreamChangeEntry[]) : [],
    failureReason: row.failure_reason ?? null,
    startedAt: Number(row.started_at),
    finishedAt: row.finished_at === null ? null : Number(row.finished_at),
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new DreamError('INVALID_INPUT', result.error.issues.map((i) => i.message).join('; '))
  }
  return result.data
}

function projectDraft(
  snapshot: DreamSnapshot,
  draft: readonly DreamOperation[],
  confirmDate: string,
): { items: ProjectedItem[]; notes: ProjectedNote[]; addedContents: string[] } {
  const items: ProjectedItem[] = snapshot.items.map((item) => ({
    aliasNo: item.aliasNo,
    section: item.section,
    content: item.content,
    noteName: item.noteName,
    confirmations: item.confirmations,
    lastConfirmed: item.lastConfirmed,
  }))
  const notes: ProjectedNote[] = snapshot.notes.map((note) => ({
    name: note.name,
    type: note.type,
    summary: note.summary,
    validFrom: note.validFrom,
    validUntil: note.validUntil,
    body: note.body,
    confirmations: note.confirmations,
    lastConfirmed: note.lastConfirmed,
  }))

  let nextAlias = items.reduce((max, i) => Math.max(max, i.aliasNo), 0) + 1
  const addedContents: string[] = []

  for (const op of draft) {
    switch (op.op) {
      case 'dream_add_item': {
        addedContents.push(op.content)
        items.push({
          aliasNo: nextAlias++,
          section: op.section,
          content: op.content,
          noteName: op.noteName ?? null,
          confirmations: 0,
          lastConfirmed: null,
          isNew: true,
        })
        break
      }
      case 'dream_replace_item': {
        addedContents.push(op.content)
        const aliasNo = parseAlias(op.alias)
        const idx = items.findIndex((i) => i.aliasNo === aliasNo)
        if (idx !== -1 && items[idx]) {
          items[idx] = {
            ...items[idx],
            content: op.content,
            noteName:
              op.noteName === ''
                ? null
                : op.noteName !== undefined
                  ? op.noteName
                  : items[idx].noteName,
          }
        }
        break
      }
      case 'dream_remove_item': {
        const aliasNo = parseAlias(op.alias)
        const idx = items.findIndex((i) => i.aliasNo === aliasNo)
        if (idx !== -1) items.splice(idx, 1)
        break
      }
      case 'dream_move_item_to_note': {
        const aliasNo = parseAlias(op.alias)
        const idx = items.findIndex((i) => i.aliasNo === aliasNo)
        const existingItem = idx !== -1 ? items[idx] : undefined
        const noteBody = op.body ?? existingItem?.content ?? op.summary
        addedContents.push(op.summary, noteBody)
        const noteIdx = notes.findIndex((n) => n.name === op.noteName)
        if (noteIdx !== -1 && notes[noteIdx]) {
          notes[noteIdx] = {
            ...notes[noteIdx],
            summary: op.summary,
            body: noteBody,
          }
        } else {
          notes.push({
            name: op.noteName,
            type: op.type ?? 'general',
            summary: op.summary,
            validFrom: null,
            validUntil: null,
            body: noteBody,
            confirmations: 0,
            lastConfirmed: null,
            isNew: true,
          })
        }
        if (idx !== -1) items.splice(idx, 1)
        break
      }
      case 'dream_promote_note': {
        addedContents.push(op.content)
        items.push({
          aliasNo: nextAlias++,
          section: op.section,
          content: op.content,
          noteName: op.keepNote ? op.noteName : null,
          confirmations: 0,
          lastConfirmed: null,
          isNew: true,
        })
        if (!op.keepNote) {
          const noteIdx = notes.findIndex((n) => n.name === op.noteName)
          if (noteIdx !== -1) notes.splice(noteIdx, 1)
        }
        break
      }
      case 'dream_write_note': {
        addedContents.push(op.summary, op.body)
        const noteIdx = notes.findIndex((n) => n.name === op.name)
        if (noteIdx !== -1 && notes[noteIdx]) {
          notes[noteIdx] = {
            ...notes[noteIdx],
            type: op.type ?? notes[noteIdx].type,
            summary: op.summary,
            validFrom: op.validFrom !== undefined ? op.validFrom : notes[noteIdx].validFrom,
            validUntil: op.validUntil !== undefined ? op.validUntil : notes[noteIdx].validUntil,
            body: op.body,
          }
        } else {
          notes.push({
            name: op.name,
            type: op.type ?? 'general',
            summary: op.summary,
            validFrom: op.validFrom ?? null,
            validUntil: op.validUntil ?? null,
            body: op.body,
            confirmations: 0,
            lastConfirmed: null,
            isNew: true,
          })
        }
        break
      }
      case 'dream_remove_note': {
        const noteIdx = notes.findIndex((n) => n.name === op.name)
        if (noteIdx !== -1) notes.splice(noteIdx, 1)
        for (let i = 0; i < items.length; i++) {
          const item = items[i]
          if (item && item.noteName === op.name) {
            items[i] = { ...item, noteName: null }
          }
        }
        break
      }
      case 'dream_confirm': {
        if (op.targetType === 'item') {
          const aliasNo = parseAlias(op.target)
          const idx = items.findIndex((i) => i.aliasNo === aliasNo)
          if (idx !== -1 && items[idx]) {
            items[idx] = {
              ...items[idx],
              confirmations: items[idx].confirmations + 1,
              lastConfirmed: confirmDate,
            }
          }
        } else {
          const idx = notes.findIndex((n) => n.name === String(op.target))
          if (idx !== -1 && notes[idx]) {
            notes[idx] = {
              ...notes[idx],
              confirmations: notes[idx].confirmations + 1,
              lastConfirmed: confirmDate,
            }
          }
        }
        break
      }
    }
  }

  return { items, notes, addedContents }
}

export class DreamEngine {
  private readonly sql: SqlExecutor
  private readonly memoryStore: MemoryStore
  private readonly episodesStore: EpisodesStore
  private readonly now: () => number
  private readonly idFactory: () => string
  private readonly maxConsolidatedChars: number
  private readonly maxItemChars: number
  private readonly maxNoteChars: number
  private readonly maxNotes: number
  private readonly runInTransaction: <T>(fn: () => Promise<T>) => Promise<T>

  constructor(
    sql: SqlExecutor,
    memoryStore: MemoryStore,
    episodesStore: EpisodesStore,
    options: DreamEngineOptions = {},
  ) {
    this.sql = sql
    this.memoryStore = memoryStore
    this.episodesStore = episodesStore
    this.now = options.now ?? (() => Date.now())
    this.idFactory = options.idFactory ?? defaultIdFactory
    this.maxConsolidatedChars = options.maxConsolidatedChars ?? MEMORY_CONSOLIDATED_MAX_CHARS
    this.maxItemChars = options.maxItemChars ?? MEMORY_ITEM_MAX_CHARS
    this.maxNoteChars = options.maxNoteChars ?? MEMORY_NOTE_MAX_CHARS
    this.maxNotes = options.maxNotes ?? MEMORY_MAX_NOTES
    this.runInTransaction = options.runInTransaction ?? (async (fn) => fn())
  }

  async checkTrigger(
    scope: MemoryPairScope,
    options: {
      currentPolicyHash?: string | null
      lastPolicyHash?: string | null
      episodeThreshold?: number
      ageDaysThreshold?: number
    } = {},
  ): Promise<DreamTriggerResult> {
    const episodeThreshold = options.episodeThreshold ?? DREAM_EPISODE_THRESHOLD
    const ageDaysThreshold = options.ageDaysThreshold ?? DREAM_AGE_DAYS_THRESHOLD
    const unconsolidated = await this.episodesStore.listUnconsolidatedEpisodes(scope)
    const count = unconsolidated.length
    const oldest = unconsolidated[0]
    const oldestAgeDays = oldest ? (this.now() - oldest.createdAt) / (24 * 60 * 60 * 1000) : 0

    if (options.currentPolicyHash && options.currentPolicyHash !== options.lastPolicyHash) {
      return {
        shouldRun: true,
        reason: 'policy',
        unconsolidatedCount: count,
        oldestAgeDays,
      }
    }

    if (count >= episodeThreshold) {
      return {
        shouldRun: true,
        reason: 'episodes',
        unconsolidatedCount: count,
        oldestAgeDays,
      }
    }

    if (count > 0 && oldestAgeDays >= ageDaysThreshold) {
      return {
        shouldRun: true,
        reason: 'age',
        unconsolidatedCount: count,
        oldestAgeDays,
      }
    }

    return {
      shouldRun: false,
      reason: 'none',
      unconsolidatedCount: count,
      oldestAgeDays,
    }
  }

  async getConsolidation(id: string): Promise<DreamConsolidationRecord | null> {
    const rows = await this.sql.query<ConsolidationRow>(
      `SELECT id, bot_id, user_id, night_date, status, reason,
              episode_from_seq, episode_to_seq, snapshot_json, draft_json,
              changes_json, failure_reason, started_at, finished_at
       FROM bot_memory_consolidations
       WHERE id = ?`,
      [id],
    )
    return rows[0] ? mapConsolidationRow(rows[0]) : null
  }

  async startConsolidation(
    scope: MemoryPairScope,
    nightDate: string,
    reason: string,
    options: { policyHash?: string | null } = {},
  ): Promise<DreamConsolidationRecord> {
    const ts = this.now()
    const [items, notes, forgotten, unconsolidated] = await Promise.all([
      this.memoryStore.listItems(scope),
      this.memoryStore.listNotes(scope),
      this.memoryStore.listForgotten(scope),
      this.episodesStore.listUnconsolidatedEpisodes(scope),
    ])

    const episodeFromSeq = unconsolidated.length > 0 ? (unconsolidated[0]?.seq ?? null) : null
    const episodeToSeq =
      unconsolidated.length > 0 ? (unconsolidated[unconsolidated.length - 1]?.seq ?? null) : null

    const snapshot: DreamSnapshot = {
      capturedAt: ts,
      policyHash: options.policyHash ?? null,
      episodeFromSeq,
      episodeToSeq,
      items,
      notes,
      forgotten,
    }

    const id = this.idFactory()
    await this.sql.execute(
      `INSERT INTO bot_memory_consolidations
        (id, bot_id, user_id, night_date, status, reason, episode_from_seq, episode_to_seq,
         snapshot_json, draft_json, changes_json, failure_reason, started_at, finished_at)
       VALUES (?, ?, ?, ?, 'running', ?, ?, ?, ?, '[]', NULL, NULL, ?, NULL)`,
      [
        id,
        scope.botId,
        scope.userId,
        nightDate,
        reason,
        episodeFromSeq,
        episodeToSeq,
        JSON.stringify(snapshot),
        ts,
      ],
    )

    return {
      id,
      botId: scope.botId,
      userId: scope.userId,
      nightDate,
      status: 'running',
      reason,
      episodeFromSeq,
      episodeToSeq,
      snapshot,
      draft: [],
      changes: [],
      failureReason: null,
      startedAt: ts,
      finishedAt: null,
    }
  }

  async skipConsolidation(
    scope: MemoryPairScope,
    nightDate: string,
    reason: string,
  ): Promise<DreamConsolidationRecord> {
    const ts = this.now()
    const id = this.idFactory()
    await this.sql.execute(
      `INSERT INTO bot_memory_consolidations
        (id, bot_id, user_id, night_date, status, reason, episode_from_seq, episode_to_seq,
         snapshot_json, draft_json, changes_json, failure_reason, started_at, finished_at)
       VALUES (?, ?, ?, ?, 'skipped', ?, NULL, NULL, NULL, NULL, NULL, NULL, ?, ?)`,
      [id, scope.botId, scope.userId, nightDate, reason, ts, ts],
    )
    return {
      id,
      botId: scope.botId,
      userId: scope.userId,
      nightDate,
      status: 'skipped',
      reason,
      episodeFromSeq: null,
      episodeToSeq: null,
      snapshot: null,
      draft: [],
      changes: [],
      failureReason: null,
      startedAt: ts,
      finishedAt: ts,
    }
  }

  async failConsolidation(id: string, failureReason: string): Promise<void> {
    const ts = this.now()
    await this.sql.execute(
      `UPDATE bot_memory_consolidations
       SET status = 'failed', failure_reason = ?, finished_at = ?
       WHERE id = ?`,
      [failureReason, ts, id],
    )
  }

  private async loadRunning(
    id: string,
  ): Promise<DreamConsolidationRecord & { snapshot: DreamSnapshot }> {
    const record = await this.getConsolidation(id)
    if (!record) {
      throw new DreamError('NOT_FOUND', `Consolidation "${id}" not found`)
    }
    if (record.status !== 'running' || !record.snapshot) {
      throw new DreamError(
        'INVALID_STATE',
        `Consolidation "${id}" is not running (status=${record.status})`,
      )
    }
    return { ...record, snapshot: record.snapshot }
  }

  async appendDraftOp(
    consolidationId: string,
    opName: DreamDraftOpName,
    rawInput: unknown,
  ): Promise<DreamOperation> {
    const record = await this.loadRunning(consolidationId)
    let op: DreamOperation

    switch (opName) {
      case 'dream_add_item': {
        const data = parseOrThrow(dreamAddItemSchema, rawInput)
        if (isBlacklistedContent(data.content, record.snapshot.forgotten)) {
          throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
        }
        op = { op: 'dream_add_item', ...data }
        break
      }
      case 'dream_replace_item': {
        const data = parseOrThrow(dreamReplaceItemSchema, rawInput)
        if (parseAlias(data.alias) === null) {
          throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.alias)}`)
        }
        if (isBlacklistedContent(data.content, record.snapshot.forgotten)) {
          throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
        }
        op = { op: 'dream_replace_item', ...data }
        break
      }
      case 'dream_remove_item': {
        const data = parseOrThrow(dreamRemoveItemSchema, rawInput)
        if (parseAlias(data.alias) === null) {
          throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.alias)}`)
        }
        op = { op: 'dream_remove_item', ...data }
        break
      }
      case 'dream_move_item_to_note': {
        const data = parseOrThrow(dreamMoveItemToNoteSchema, rawInput)
        if (parseAlias(data.alias) === null) {
          throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.alias)}`)
        }
        if (
          isBlacklistedContent(data.summary, record.snapshot.forgotten) ||
          (data.body && isBlacklistedContent(data.body, record.snapshot.forgotten))
        ) {
          throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
        }
        op = { op: 'dream_move_item_to_note', ...data }
        break
      }
      case 'dream_promote_note': {
        const data = parseOrThrow(dreamPromoteNoteSchema, rawInput)
        if (isBlacklistedContent(data.content, record.snapshot.forgotten)) {
          throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
        }
        op = { op: 'dream_promote_note', ...data }
        break
      }
      case 'dream_write_note': {
        const data = parseOrThrow(dreamWriteNoteSchema, rawInput)
        if (
          isBlacklistedContent(data.summary, record.snapshot.forgotten) ||
          isBlacklistedContent(data.body, record.snapshot.forgotten)
        ) {
          throw new DreamError('BLACKLISTED', '内容命中遗忘黑名单')
        }
        op = { op: 'dream_write_note', ...data }
        break
      }
      case 'dream_remove_note': {
        const data = parseOrThrow(dreamRemoveNoteSchema, rawInput)
        op = { op: 'dream_remove_note', ...data }
        break
      }
      case 'dream_confirm': {
        const data = parseOrThrow(dreamConfirmSchema, rawInput)
        if (data.targetType === 'item' && parseAlias(data.target) === null) {
          throw new DreamError('INVALID_INPUT', `无效的编号：${String(data.target)}`)
        }
        op = { op: 'dream_confirm', ...data }
        break
      }
    }

    const nextDraft = [...record.draft, op]
    await this.sql.execute(`UPDATE bot_memory_consolidations SET draft_json = ? WHERE id = ?`, [
      JSON.stringify(nextDraft),
      consolidationId,
    ])
    return op
  }

  async viewDraft(consolidationId: string): Promise<DreamDraftView> {
    const record = await this.loadRunning(consolidationId)
    const confirmDate = formatIsoDateBeijing(this.now())
    const projected = projectDraft(record.snapshot, record.draft, confirmDate)
    const renderedPrompt = renderMemoryPrompt(projected.items)

    return {
      items: projected.items,
      notes: projected.notes,
      renderedPrompt,
      charCount: renderedPrompt.length,
      maxChars: this.maxConsolidatedChars,
      noteCount: projected.notes.length,
      maxNotes: this.maxNotes,
      opsCount: record.draft.length,
    }
  }

  async commitConsolidation(consolidationId: string): Promise<DreamCommitResult> {
    const record = await this.loadRunning(consolidationId)
    const scope: MemoryPairScope = { botId: record.botId, userId: record.userId }
    const ts = this.now()
    const confirmDate = formatIsoDateBeijing(ts)

    // Pre-commit validation against live blacklist and hard budgets
    const liveForgotten = await this.memoryStore.listForgotten(scope)
    const projected = projectDraft(record.snapshot, record.draft, confirmDate)
    const renderedPrompt = renderMemoryPrompt(projected.items)

    for (const content of projected.addedContents) {
      if (isBlacklistedContent(content, liveForgotten)) {
        throw new DreamError('BLACKLISTED', `草稿内容命中遗忘黑名单，已阻止提交：${content}`)
      }
    }

    for (const item of projected.items) {
      if (item.content.length > this.maxItemChars) {
        throw new DreamError(
          'BUDGET_EXCEEDED',
          `记忆条目 [${formatAlias(item.aliasNo)}] 超过 ${this.maxItemChars} 字上限`,
        )
      }
    }

    if (renderedPrompt.length > this.maxConsolidatedChars) {
      throw new DreamError(
        'BUDGET_EXCEEDED',
        `整理后索引总长为 ${renderedPrompt.length} 字，超过上限 ${this.maxConsolidatedChars} 字`,
      )
    }

    if (projected.notes.length > this.maxNotes) {
      throw new DreamError(
        'NOTE_LIMIT_EXCEEDED',
        `整理后笔记数量为 ${projected.notes.length} 篇，超过上限 ${this.maxNotes} 篇`,
      )
    }

    for (const note of projected.notes) {
      if (note.body.length > this.maxNoteChars) {
        throw new DreamError(
          'BUDGET_EXCEEDED',
          `笔记 "${note.name}" 正文超过 ${this.maxNoteChars} 字上限`,
        )
      }
    }

    const snapItems = new Map(record.snapshot.items.map((i) => [i.aliasNo, i]))
    const snapNotes = new Map(record.snapshot.notes.map((n) => [n.name, n]))

    const changes: DreamChangeEntry[] = []
    let consolidatedEpisodes = 0

    await this.runInTransaction(async () => {
      for (const op of record.draft) {
        switch (op.op) {
          case 'dream_add_item': {
            const aliasNo = await this.memoryStore.allocateAliasNo(scope)
            await this.sql.execute(
              `INSERT INTO memory_items
                (id, bot_id, user_id, alias_no, section, content, note_name,
                 last_confirmed, confirmations, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
              [
                this.idFactory(),
                scope.botId,
                scope.userId,
                aliasNo,
                op.section,
                op.content,
                op.noteName ?? null,
                ts,
                ts,
              ],
            )
            changes.push({ op: op.op, target: formatAlias(aliasNo), status: 'applied' })
            break
          }
          case 'dream_replace_item': {
            const aliasNo = parseAlias(op.alias)!
            const snap = snapItems.get(aliasNo)
            const live = await this.memoryStore.getItemByAlias(scope, aliasNo)
            if (!snap || !live) {
              changes.push({
                op: op.op,
                target: formatAlias(aliasNo),
                status: 'conflict',
                detail: 'item deleted or missing since snapshot',
              })
              break
            }
            if (live.updatedAt !== snap.updatedAt) {
              changes.push({
                op: op.op,
                target: formatAlias(aliasNo),
                status: 'conflict',
                detail: 'item modified after snapshot',
              })
              break
            }
            const nextNoteName =
              op.noteName === '' ? null : op.noteName !== undefined ? op.noteName : live.noteName
            await this.sql.execute(
              `UPDATE memory_items
               SET content = ?, note_name = ?, updated_at = ?
               WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
              [op.content, nextNoteName, ts, scope.botId, scope.userId, aliasNo],
            )
            snap.updatedAt = ts
            changes.push({ op: op.op, target: formatAlias(aliasNo), status: 'applied' })
            break
          }
          case 'dream_remove_item': {
            const aliasNo = parseAlias(op.alias)!
            const snap = snapItems.get(aliasNo)
            const live = await this.memoryStore.getItemByAlias(scope, aliasNo)
            if (!snap || !live) {
              changes.push({
                op: op.op,
                target: formatAlias(aliasNo),
                status: 'conflict',
                detail: 'item already deleted since snapshot',
              })
              break
            }
            if (live.updatedAt !== snap.updatedAt) {
              changes.push({
                op: op.op,
                target: formatAlias(aliasNo),
                status: 'conflict',
                detail: 'item modified after snapshot',
              })
              break
            }
            await this.sql.execute(
              `DELETE FROM memory_items WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
              [scope.botId, scope.userId, aliasNo],
            )
            snapItems.delete(aliasNo)
            changes.push({ op: op.op, target: formatAlias(aliasNo), status: 'applied' })
            break
          }
          case 'dream_move_item_to_note': {
            const aliasNo = parseAlias(op.alias)!
            const snap = snapItems.get(aliasNo)
            const live = await this.memoryStore.getItemByAlias(scope, aliasNo)
            if (!snap || !live || live.updatedAt !== snap.updatedAt) {
              changes.push({
                op: op.op,
                target: `${formatAlias(aliasNo)}->${op.noteName}`,
                status: 'conflict',
                detail: 'source item modified or deleted after snapshot',
              })
              break
            }
            const noteBody = op.body ?? live.content
            const liveNote = await this.memoryStore.getNote(scope, op.noteName)
            const snapNote = snapNotes.get(op.noteName)
            if (liveNote && !snapNote) {
              changes.push({
                op: op.op,
                target: `${formatAlias(aliasNo)}->${op.noteName}`,
                status: 'conflict',
                detail: 'target note created concurrently after snapshot',
              })
              break
            }
            if (liveNote && snapNote && liveNote.updatedAt !== snapNote.updatedAt) {
              changes.push({
                op: op.op,
                target: `${formatAlias(aliasNo)}->${op.noteName}`,
                status: 'conflict',
                detail: 'target note modified after snapshot',
              })
              break
            }
            if (liveNote) {
              await this.sql.execute(
                `UPDATE memory_notes SET summary = ?, body = ?, updated_at = ?
                 WHERE bot_id = ? AND user_id = ? AND name = ?`,
                [op.summary, noteBody, ts, scope.botId, scope.userId, op.noteName],
              )
              if (snapNote) snapNote.updatedAt = ts
            } else {
              await this.sql.execute(
                `INSERT INTO memory_notes
                  (bot_id, user_id, name, type, summary, valid_from, valid_until, body,
                   last_confirmed, confirmations, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, 0, ?, ?)`,
                [
                  scope.botId,
                  scope.userId,
                  op.noteName,
                  op.type ?? 'general',
                  op.summary,
                  noteBody,
                  ts,
                  ts,
                ],
              )
            }
            await this.sql.execute(
              `DELETE FROM memory_items WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
              [scope.botId, scope.userId, aliasNo],
            )
            snapItems.delete(aliasNo)
            changes.push({
              op: op.op,
              target: `${formatAlias(aliasNo)}->${op.noteName}`,
              status: 'applied',
            })
            break
          }
          case 'dream_promote_note': {
            const snapNote = snapNotes.get(op.noteName)
            const liveNote = await this.memoryStore.getNote(scope, op.noteName)
            if (!snapNote || !liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
              changes.push({
                op: op.op,
                target: op.noteName,
                status: 'conflict',
                detail: 'note modified or deleted after snapshot',
              })
              break
            }
            const aliasNo = await this.memoryStore.allocateAliasNo(scope)
            await this.sql.execute(
              `INSERT INTO memory_items
                (id, bot_id, user_id, alias_no, section, content, note_name,
                 last_confirmed, confirmations, created_at, updated_at)
               VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
              [
                this.idFactory(),
                scope.botId,
                scope.userId,
                aliasNo,
                op.section,
                op.content,
                op.keepNote ? op.noteName : null,
                ts,
                ts,
              ],
            )
            if (!op.keepNote) {
              await this.sql.execute(
                `UPDATE memory_items SET note_name = NULL, updated_at = ?
                 WHERE bot_id = ? AND user_id = ? AND note_name = ?`,
                [ts, scope.botId, scope.userId, op.noteName],
              )
              await this.sql.execute(
                `DELETE FROM memory_notes WHERE bot_id = ? AND user_id = ? AND name = ?`,
                [scope.botId, scope.userId, op.noteName],
              )
              snapNotes.delete(op.noteName)
            }
            changes.push({
              op: op.op,
              target: `${op.noteName}->${formatAlias(aliasNo)}`,
              status: 'applied',
            })
            break
          }
          case 'dream_write_note': {
            const snapNote = snapNotes.get(op.name)
            const liveNote = await this.memoryStore.getNote(scope, op.name)
            if (snapNote) {
              if (!liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
                changes.push({
                  op: op.op,
                  target: op.name,
                  status: 'conflict',
                  detail: 'note modified or deleted after snapshot',
                })
                break
              }
              await this.sql.execute(
                `UPDATE memory_notes
                 SET type = ?, summary = ?, valid_from = ?, valid_until = ?, body = ?, updated_at = ?
                 WHERE bot_id = ? AND user_id = ? AND name = ?`,
                [
                  op.type ?? liveNote.type,
                  op.summary,
                  op.validFrom !== undefined ? op.validFrom : liveNote.validFrom,
                  op.validUntil !== undefined ? op.validUntil : liveNote.validUntil,
                  op.body,
                  ts,
                  scope.botId,
                  scope.userId,
                  op.name,
                ],
              )
              snapNote.updatedAt = ts
            } else if (liveNote) {
              changes.push({
                op: op.op,
                target: op.name,
                status: 'conflict',
                detail: 'note created concurrently after snapshot',
              })
              break
            } else {
              await this.sql.execute(
                `INSERT INTO memory_notes
                  (bot_id, user_id, name, type, summary, valid_from, valid_until, body,
                   last_confirmed, confirmations, created_at, updated_at)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
                [
                  scope.botId,
                  scope.userId,
                  op.name,
                  op.type ?? 'general',
                  op.summary,
                  op.validFrom ?? null,
                  op.validUntil ?? null,
                  op.body,
                  ts,
                  ts,
                ],
              )
            }
            changes.push({ op: op.op, target: op.name, status: 'applied' })
            break
          }
          case 'dream_remove_note': {
            const snapNote = snapNotes.get(op.name)
            const liveNote = await this.memoryStore.getNote(scope, op.name)
            if (!snapNote || !liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
              changes.push({
                op: op.op,
                target: op.name,
                status: 'conflict',
                detail: 'note modified or deleted after snapshot',
              })
              break
            }
            await this.sql.execute(
              `UPDATE memory_items SET note_name = NULL, updated_at = ?
               WHERE bot_id = ? AND user_id = ? AND note_name = ?`,
              [ts, scope.botId, scope.userId, op.name],
            )
            await this.sql.execute(
              `DELETE FROM memory_notes WHERE bot_id = ? AND user_id = ? AND name = ?`,
              [scope.botId, scope.userId, op.name],
            )
            snapNotes.delete(op.name)
            changes.push({ op: op.op, target: op.name, status: 'applied' })
            break
          }
          case 'dream_confirm': {
            if (op.targetType === 'item') {
              const aliasNo = parseAlias(op.target)!
              const snap = snapItems.get(aliasNo)
              const live = await this.memoryStore.getItemByAlias(scope, aliasNo)
              if (!snap || !live || live.updatedAt !== snap.updatedAt) {
                changes.push({
                  op: op.op,
                  target: formatAlias(aliasNo),
                  status: 'conflict',
                  detail: 'item modified or deleted after snapshot',
                })
                break
              }
              await this.sql.execute(
                `UPDATE memory_items
                 SET confirmations = confirmations + 1, last_confirmed = ?, updated_at = ?
                 WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
                [confirmDate, ts, scope.botId, scope.userId, aliasNo],
              )
              snap.updatedAt = ts
              changes.push({ op: op.op, target: formatAlias(aliasNo), status: 'applied' })
            } else {
              const noteName = String(op.target)
              const snapNote = snapNotes.get(noteName)
              const liveNote = await this.memoryStore.getNote(scope, noteName)
              if (!snapNote || !liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
                changes.push({
                  op: op.op,
                  target: noteName,
                  status: 'conflict',
                  detail: 'note modified or deleted after snapshot',
                })
                break
              }
              await this.sql.execute(
                `UPDATE memory_notes
                 SET confirmations = confirmations + 1, last_confirmed = ?, updated_at = ?
                 WHERE bot_id = ? AND user_id = ? AND name = ?`,
                [confirmDate, ts, scope.botId, scope.userId, noteName],
              )
              snapNote.updatedAt = ts
              changes.push({ op: op.op, target: noteName, status: 'applied' })
            }
            break
          }
        }
      }

      if (record.episodeFromSeq !== null && record.episodeToSeq !== null) {
        consolidatedEpisodes = await this.episodesStore.markConsolidated(
          scope,
          record.episodeFromSeq,
          record.episodeToSeq,
          ts,
        )
      }

      await this.sql.execute(
        `UPDATE bot_memory_consolidations
         SET status = 'completed', changes_json = ?, finished_at = ?
         WHERE id = ?`,
        [JSON.stringify(changes), ts, consolidationId],
      )
    })

    const appliedCount = changes.filter((c) => c.status === 'applied').length
    const conflictCount = changes.filter((c) => c.status === 'conflict').length
    const skippedCount = changes.filter((c) => c.status === 'skipped').length

    return {
      consolidationId,
      status: 'completed',
      changes,
      appliedCount,
      conflictCount,
      skippedCount,
      consolidatedEpisodes,
    }
  }

  async executeTool(
    consolidationId: string,
    toolName: DreamDraftOpName | 'dream_view_draft' | 'dream_commit',
    rawInput: unknown = {},
  ): Promise<unknown> {
    switch (toolName) {
      case 'dream_view_draft':
        dreamViewDraftSchema.parse(rawInput)
        return this.viewDraft(consolidationId)
      case 'dream_commit':
        dreamCommitSchema.parse(rawInput)
        return this.commitConsolidation(consolidationId)
      default:
        return this.appendDraftOp(consolidationId, toolName, rawInput)
    }
  }
}
