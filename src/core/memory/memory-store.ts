import { z } from 'zod'
import type { SqlExecutor } from '../db/types'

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

export function formatAlias(aliasNo: number): string {
  return `m${aliasNo}`
}

export function parseAlias(input: string | number): number | null {
  if (typeof input === 'number') {
    if (!Number.isInteger(input) || input <= 0) return null
    return input
  }
  const trimmed = input.trim()
  const match = /^\[?\s*m?(\d+)\s*\]?$/i.exec(trimmed)
  if (!match?.[1]) return null
  const num = Number.parseInt(match[1], 10)
  return Number.isInteger(num) && num > 0 ? num : null
}

export function toHalfWidth(str: string): string {
  let out = ''
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i)
    if (code === 0x3000) {
      out += ' '
    } else if (code >= 0xff01 && code <= 0xff5e) {
      out += String.fromCharCode(code - 0xfee0)
    } else {
      out += str.charAt(i)
    }
  }
  return out
}

export function normalizeMemoryText(text: string): string {
  return toHalfWidth(text).toLowerCase().replace(/\s+/g, '')
}

export function isBlacklistedContent(
  content: string,
  forgotten: readonly Pick<MemoryForgottenRecord, 'content'>[],
): boolean {
  const normalized = normalizeMemoryText(content)
  if (!normalized) return false
  for (const entry of forgotten) {
    const entryNorm = normalizeMemoryText(entry.content)
    if (!entryNorm) continue
    if (normalized === entryNorm) return true
    if (entryNorm.length >= 4 && normalized.includes(entryNorm)) return true
  }
  return false
}

export function formatIsoDateBeijing(timestampMs: number): string {
  const beijingMs = timestampMs + 8 * 60 * 60 * 1000
  const d = new Date(beijingMs)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function renderMemoryPrompt(
  items: readonly Pick<MemoryItemRecord, 'aliasNo' | 'section' | 'content' | 'noteName'>[],
): string {
  const grouped: Record<
    MemorySection,
    Pick<MemoryItemRecord, 'aliasNo' | 'content' | 'noteName'>[]
  > = {
    preference: [],
    ongoing: [],
    agreement: [],
  }

  const sorted = [...items].sort((a, b) => a.aliasNo - b.aliasNo)
  for (const item of sorted) {
    grouped[item.section].push(item)
  }

  const lines: string[] = []
  for (const section of MEMORY_SECTIONS) {
    const sectionItems = grouped[section]
    if (sectionItems.length === 0) continue
    lines.push(`## ${SECTION_LABELS[section]}`)
    for (const item of sectionItems) {
      const noteSuffix = item.noteName ? ` → 笔记：${item.noteName}` : ''
      lines.push(`- [${formatAlias(item.aliasNo)}] ${item.content}${noteSuffix}`)
    }
  }
  return lines.join('\n')
}

function defaultIdFactory(): string {
  return crypto.randomUUID()
}

interface ItemRow extends Record<string, unknown> {
  id: string
  bot_id: string
  user_id: string
  alias_no: number
  section: string
  content: string
  note_name: string | null
  last_confirmed: string | null
  confirmations: number
  created_at: number
  updated_at: number
}

interface NoteRow extends Record<string, unknown> {
  bot_id: string
  user_id: string
  name: string
  type: string
  summary: string
  valid_from: string | null
  valid_until: string | null
  body: string
  last_confirmed: string | null
  confirmations: number
  created_at: number
  updated_at: number
}

interface ForgottenRow extends Record<string, unknown> {
  id: string
  bot_id: string
  user_id: string
  content: string
  forgotten_at: number
}

function mapItemRow(row: ItemRow): MemoryItemRecord {
  return {
    id: row.id,
    botId: row.bot_id,
    userId: row.user_id,
    aliasNo: Number(row.alias_no),
    section: row.section as MemorySection,
    content: row.content,
    noteName: row.note_name ?? null,
    lastConfirmed: row.last_confirmed ?? null,
    confirmations: Number(row.confirmations),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function mapNoteRow(row: NoteRow): MemoryNoteRecord {
  return {
    botId: row.bot_id,
    userId: row.user_id,
    name: row.name,
    type: row.type,
    summary: row.summary,
    validFrom: row.valid_from ?? null,
    validUntil: row.valid_until ?? null,
    body: row.body,
    lastConfirmed: row.last_confirmed ?? null,
    confirmations: Number(row.confirmations),
    createdAt: Number(row.created_at),
    updatedAt: Number(row.updated_at),
  }
}

function mapForgottenRow(row: ForgottenRow): MemoryForgottenRecord {
  return {
    id: row.id,
    botId: row.bot_id,
    userId: row.user_id,
    content: row.content,
    forgottenAt: Number(row.forgotten_at),
  }
}

function parseOrThrow<T>(schema: z.ZodType<T>, raw: unknown): T {
  const result = schema.safeParse(raw)
  if (!result.success) {
    throw new MemoryError('INVALID_INPUT', result.error.issues.map((i) => i.message).join('; '))
  }
  return result.data
}

export class MemoryStore {
  private readonly sql: SqlExecutor
  private readonly now: () => number
  private readonly idFactory: () => string
  readonly maxConsolidatedChars: number
  readonly maxBufferChars: number
  readonly maxItemChars: number
  readonly maxNoteChars: number
  readonly maxNotes: number

  constructor(sql: SqlExecutor, options: MemoryStoreOptions = {}) {
    this.sql = sql
    this.now = options.now ?? (() => Date.now())
    this.idFactory = options.idFactory ?? defaultIdFactory
    this.maxConsolidatedChars = options.maxConsolidatedChars ?? MEMORY_CONSOLIDATED_MAX_CHARS
    this.maxBufferChars = options.maxBufferChars ?? MEMORY_BUFFER_MAX_CHARS
    this.maxItemChars = options.maxItemChars ?? MEMORY_ITEM_MAX_CHARS
    this.maxNoteChars = options.maxNoteChars ?? MEMORY_NOTE_MAX_CHARS
    this.maxNotes = options.maxNotes ?? MEMORY_MAX_NOTES
  }

  async allocateAliasNo(scope: MemoryPairScope): Promise<number> {
    const ts = this.now()
    const rows = await this.sql.query<{ last_alias_no: number }>(
      `INSERT INTO memory_pairs (bot_id, user_id, last_alias_no, last_episode_seq, updated_at)
       VALUES (?, ?, 1, 0, ?)
       ON CONFLICT (bot_id, user_id)
       DO UPDATE SET last_alias_no = last_alias_no + 1, updated_at = excluded.updated_at
       RETURNING last_alias_no`,
      [scope.botId, scope.userId, ts],
    )
    const value = rows[0]?.last_alias_no
    if (value === undefined) {
      throw new Error('Failed to allocate memory alias_no')
    }
    return Number(value)
  }

  async listItems(scope: MemoryPairScope): Promise<MemoryItemRecord[]> {
    const rows = await this.sql.query<ItemRow>(
      `SELECT id, bot_id, user_id, alias_no, section, content, note_name,
              last_confirmed, confirmations, created_at, updated_at
       FROM memory_items
       WHERE bot_id = ? AND user_id = ?
       ORDER BY alias_no ASC`,
      [scope.botId, scope.userId],
    )
    return rows.map(mapItemRow)
  }

  async getItemByAlias(scope: MemoryPairScope, aliasNo: number): Promise<MemoryItemRecord | null> {
    const rows = await this.sql.query<ItemRow>(
      `SELECT id, bot_id, user_id, alias_no, section, content, note_name,
              last_confirmed, confirmations, created_at, updated_at
       FROM memory_items
       WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
      [scope.botId, scope.userId, aliasNo],
    )
    return rows[0] ? mapItemRow(rows[0]) : null
  }

  async listNotes(scope: MemoryPairScope): Promise<MemoryNoteRecord[]> {
    const rows = await this.sql.query<NoteRow>(
      `SELECT bot_id, user_id, name, type, summary, valid_from, valid_until, body,
              last_confirmed, confirmations, created_at, updated_at
       FROM memory_notes
       WHERE bot_id = ? AND user_id = ?
       ORDER BY name ASC`,
      [scope.botId, scope.userId],
    )
    return rows.map(mapNoteRow)
  }

  async getNote(scope: MemoryPairScope, name: string): Promise<MemoryNoteRecord | null> {
    const rows = await this.sql.query<NoteRow>(
      `SELECT bot_id, user_id, name, type, summary, valid_from, valid_until, body,
              last_confirmed, confirmations, created_at, updated_at
       FROM memory_notes
       WHERE bot_id = ? AND user_id = ? AND name = ?`,
      [scope.botId, scope.userId, name],
    )
    return rows[0] ? mapNoteRow(rows[0]) : null
  }

  async listForgotten(scope: MemoryPairScope): Promise<MemoryForgottenRecord[]> {
    const rows = await this.sql.query<ForgottenRow>(
      `SELECT id, bot_id, user_id, content, forgotten_at
       FROM memory_forgotten
       WHERE bot_id = ? AND user_id = ?
       ORDER BY forgotten_at DESC`,
      [scope.botId, scope.userId],
    )
    return rows.map(mapForgottenRow)
  }

  async renderSystemPrompt(scope: MemoryPairScope): Promise<string> {
    const items = await this.listItems(scope)
    return renderMemoryPrompt(items)
  }

  async addItem(scope: MemoryPairScope, rawInput: unknown): Promise<MemoryItemRecord> {
    const input = parseOrThrow(memoryAddItemSchema, rawInput)
    if (input.content.length > this.maxItemChars) {
      throw new MemoryError('BUDGET_EXCEEDED', `记忆条目超过 ${this.maxItemChars} 字上限`)
    }

    const forgotten = await this.listForgotten(scope)
    if (isBlacklistedContent(input.content, forgotten)) {
      throw new MemoryError('BLACKLISTED', '该内容已在遗忘黑名单中，禁止重新写入')
    }

    if (input.noteName) {
      const note = await this.getNote(scope, input.noteName)
      if (!note) {
        throw new MemoryError('NOTE_NOT_FOUND', `笔记 "${input.noteName}" 不存在`)
      }
    }

    const existingItems = await this.listItems(scope)
    const nextAliasEstimate =
      existingItems.reduce((max, item) => Math.max(max, item.aliasNo), 0) + 1
    const projectedLength = renderMemoryPrompt([
      ...existingItems,
      {
        aliasNo: nextAliasEstimate,
        section: input.section,
        content: input.content,
        noteName: input.noteName ?? null,
      },
    ]).length
    if (projectedLength > this.maxBufferChars) {
      throw new MemoryError(
        'BUDGET_EXCEEDED',
        `记忆索引总长将达 ${projectedLength} 字，超过即时缓冲上限 ${this.maxBufferChars} 字，请改写为笔记`,
      )
    }

    const aliasNo = await this.allocateAliasNo(scope)
    const ts = this.now()
    const id = this.idFactory()
    await this.sql.execute(
      `INSERT INTO memory_items
        (id, bot_id, user_id, alias_no, section, content, note_name, last_confirmed, confirmations, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
      [
        id,
        scope.botId,
        scope.userId,
        aliasNo,
        input.section,
        input.content,
        input.noteName ?? null,
        ts,
        ts,
      ],
    )

    return {
      id,
      botId: scope.botId,
      userId: scope.userId,
      aliasNo,
      section: input.section,
      content: input.content,
      noteName: input.noteName ?? null,
      lastConfirmed: null,
      confirmations: 0,
      createdAt: ts,
      updatedAt: ts,
    }
  }

  async replaceItem(scope: MemoryPairScope, rawInput: unknown): Promise<MemoryItemRecord> {
    const input = parseOrThrow(memoryReplaceItemSchema, rawInput)
    const aliasNo = parseAlias(input.alias)
    if (aliasNo === null) {
      throw new MemoryError('INVALID_ALIAS', `无效的记忆编号：${String(input.alias)}`)
    }

    const existing = await this.getItemByAlias(scope, aliasNo)
    if (!existing) {
      throw new MemoryError('NOT_FOUND', `未找到记忆 [${formatAlias(aliasNo)}]`)
    }

    if (input.content.length > this.maxItemChars) {
      throw new MemoryError('BUDGET_EXCEEDED', `记忆条目超过 ${this.maxItemChars} 字上限`)
    }

    const forgotten = await this.listForgotten(scope)
    if (isBlacklistedContent(input.content, forgotten)) {
      throw new MemoryError('BLACKLISTED', '该内容已在遗忘黑名单中，禁止重新写入')
    }

    let nextNoteName = existing.noteName
    if (input.noteName === '') {
      nextNoteName = null
    } else if (input.noteName !== undefined) {
      const note = await this.getNote(scope, input.noteName)
      if (!note) {
        throw new MemoryError('NOTE_NOT_FOUND', `笔记 "${input.noteName}" 不存在`)
      }
      nextNoteName = input.noteName
    }

    const allItems = await this.listItems(scope)
    const projected = allItems.map((item) =>
      item.aliasNo === aliasNo ? { ...item, content: input.content, noteName: nextNoteName } : item,
    )
    const projectedLength = renderMemoryPrompt(projected).length
    if (projectedLength > this.maxBufferChars) {
      throw new MemoryError(
        'BUDGET_EXCEEDED',
        `记忆索引总长将达 ${projectedLength} 字，超过即时缓冲上限 ${this.maxBufferChars} 字，请改写为笔记`,
      )
    }

    const ts = this.now()
    await this.sql.execute(
      `UPDATE memory_items
       SET content = ?, note_name = ?, updated_at = ?
       WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
      [input.content, nextNoteName, ts, scope.botId, scope.userId, aliasNo],
    )

    return {
      ...existing,
      content: input.content,
      noteName: nextNoteName,
      updatedAt: ts,
    }
  }

  async forgetItem(
    scope: MemoryPairScope,
    rawInput: unknown,
  ): Promise<{ forgotten: MemoryItemRecord }> {
    const input = parseOrThrow(memoryForgetItemSchema, rawInput)
    const aliasNo = parseAlias(input.alias)
    if (aliasNo === null) {
      throw new MemoryError('INVALID_ALIAS', `无效的记忆编号：${String(input.alias)}`)
    }

    const existing = await this.getItemByAlias(scope, aliasNo)
    if (!existing) {
      throw new MemoryError('NOT_FOUND', `未找到记忆 [${formatAlias(aliasNo)}]`)
    }

    const ts = this.now()
    await this.sql.execute(
      `DELETE FROM memory_items WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
      [scope.botId, scope.userId, aliasNo],
    )
    await this.sql.execute(
      `INSERT INTO memory_forgotten (id, bot_id, user_id, content, forgotten_at)
       VALUES (?, ?, ?, ?, ?)`,
      [this.idFactory(), scope.botId, scope.userId, existing.content, ts],
    )

    return { forgotten: existing }
  }

  async appendNote(scope: MemoryPairScope, rawInput: unknown): Promise<MemoryNoteRecord> {
    const input = parseOrThrow(memoryAppendNoteSchema, rawInput)
    const forgotten = await this.listForgotten(scope)
    if (
      isBlacklistedContent(input.summary, forgotten) ||
      isBlacklistedContent(input.content, forgotten)
    ) {
      throw new MemoryError('BLACKLISTED', '该笔记内容已在遗忘黑名单中，禁止重新写入')
    }

    const ts = this.now()
    const dateStr = formatIsoDateBeijing(ts)
    const entryLine = `[${dateStr}] ${input.content}`
    const existing = await this.getNote(scope, input.name)

    if (!existing) {
      if (entryLine.length > this.maxNoteChars) {
        throw new MemoryError('BUDGET_EXCEEDED', `笔记正文超过 ${this.maxNoteChars} 字上限`)
      }
      const notes = await this.listNotes(scope)
      if (notes.length >= this.maxNotes) {
        throw new MemoryError('NOTE_LIMIT_EXCEEDED', `笔记数量已达上限 ${this.maxNotes} 篇`)
      }
      const noteType = input.type ?? 'general'
      await this.sql.execute(
        `INSERT INTO memory_notes
          (bot_id, user_id, name, type, summary, valid_from, valid_until, body, last_confirmed, confirmations, created_at, updated_at)
         VALUES (?, ?, ?, ?, ?, NULL, NULL, ?, NULL, 0, ?, ?)`,
        [scope.botId, scope.userId, input.name, noteType, input.summary, entryLine, ts, ts],
      )
      return {
        botId: scope.botId,
        userId: scope.userId,
        name: input.name,
        type: noteType,
        summary: input.summary,
        validFrom: null,
        validUntil: null,
        body: entryLine,
        lastConfirmed: null,
        confirmations: 0,
        createdAt: ts,
        updatedAt: ts,
      }
    }

    const nextBody = existing.body ? `${existing.body}\n${entryLine}` : entryLine
    if (nextBody.length > this.maxNoteChars) {
      throw new MemoryError(
        'BUDGET_EXCEEDED',
        `笔记 "${input.name}" 追加后将达 ${nextBody.length} 字，超过单篇上限 ${this.maxNoteChars} 字`,
      )
    }

    const nextSummary = input.summary || existing.summary
    await this.sql.execute(
      `UPDATE memory_notes
       SET summary = ?, body = ?, updated_at = ?
       WHERE bot_id = ? AND user_id = ? AND name = ?`,
      [nextSummary, nextBody, ts, scope.botId, scope.userId, input.name],
    )
    return {
      ...existing,
      summary: nextSummary,
      body: nextBody,
      updatedAt: ts,
    }
  }

  async readNote(
    scope: MemoryPairScope,
    rawInput: unknown,
  ): Promise<{ name: string; summary: string; body: string }> {
    const input = parseOrThrow(memoryReadNoteSchema, rawInput)
    const note = await this.getNote(scope, input.name)
    if (!note) {
      throw new MemoryError('NOTE_NOT_FOUND', `笔记 "${input.name}" 不存在`)
    }
    return {
      name: note.name,
      summary: note.summary,
      body: note.body,
    }
  }

  async forgetNote(
    scope: MemoryPairScope,
    rawInput: unknown,
  ): Promise<{ forgotten: MemoryNoteRecord; clearedItems: number }> {
    const input = parseOrThrow(memoryForgetNoteSchema, rawInput)
    const existing = await this.getNote(scope, input.name)
    if (!existing) {
      throw new MemoryError('NOTE_NOT_FOUND', `笔记 "${input.name}" 不存在`)
    }

    const ts = this.now()
    const cleared = await this.sql.execute(
      `UPDATE memory_items
       SET note_name = NULL, updated_at = ?
       WHERE bot_id = ? AND user_id = ? AND note_name = ?`,
      [ts, scope.botId, scope.userId, input.name],
    )
    await this.sql.execute(
      `DELETE FROM memory_notes WHERE bot_id = ? AND user_id = ? AND name = ?`,
      [scope.botId, scope.userId, input.name],
    )
    await this.sql.execute(
      `INSERT INTO memory_forgotten (id, bot_id, user_id, content, forgotten_at)
       VALUES (?, ?, ?, ?, ?)`,
      [this.idFactory(), scope.botId, scope.userId, `${existing.name}: ${existing.summary}`, ts],
    )

    return {
      forgotten: existing,
      clearedItems: cleared.changes,
    }
  }

  async executeTool(
    scope: MemoryPairScope,
    toolName:
      | 'memory_add_item'
      | 'memory_replace_item'
      | 'memory_forget_item'
      | 'memory_append_note'
      | 'memory_read_note'
      | 'memory_forget_note',
    rawInput: unknown,
  ): Promise<unknown> {
    switch (toolName) {
      case 'memory_add_item':
        return this.addItem(scope, rawInput)
      case 'memory_replace_item':
        return this.replaceItem(scope, rawInput)
      case 'memory_forget_item':
        return this.forgetItem(scope, rawInput)
      case 'memory_append_note':
        return this.appendNote(scope, rawInput)
      case 'memory_read_note':
        return this.readNote(scope, rawInput)
      case 'memory_forget_note':
        return this.forgetNote(scope, rawInput)
    }
  }
}
