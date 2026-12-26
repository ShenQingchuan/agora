import type { SqlExecutor } from '../db/types'
import { formatAlias, isBlacklistedContent, parseAlias, renderMemoryPrompt } from './memory-format'
import {
  appendMemoryNote,
  forgetMemoryNote,
  getMemoryNote,
  listMemoryNotes,
  type MemoryNoteOpsContext,
  readMemoryNote,
} from './memory-notes'
import {
  MEMORY_BUFFER_MAX_CHARS,
  MEMORY_CONSOLIDATED_MAX_CHARS,
  MEMORY_ITEM_MAX_CHARS,
  MEMORY_MAX_NOTES,
  MEMORY_NOTE_MAX_CHARS,
  memoryAddItemSchema,
  MemoryError,
  memoryForgetItemSchema,
  type MemoryForgottenRecord,
  type MemoryItemRecord,
  type MemoryNoteRecord,
  type MemoryPairScope,
  memoryReplaceItemSchema,
  type MemorySection,
  type MemoryStoreOptions,
  parseMemoryInput,
} from './memory-schema'

export {
  formatAlias,
  formatIsoDateBeijing,
  isBlacklistedContent,
  normalizeMemoryText,
  parseAlias,
  renderMemoryPrompt,
  toHalfWidth,
} from './memory-format'
export {
  MEMORY_BUFFER_MAX_CHARS,
  MEMORY_CONSOLIDATED_MAX_CHARS,
  MEMORY_ITEM_MAX_CHARS,
  MEMORY_MAX_NOTES,
  MEMORY_NOTE_MAX_CHARS,
  MEMORY_SECTIONS,
  type MemoryAddItemInput,
  memoryAddItemSchema,
  type MemoryAppendNoteInput,
  memoryAppendNoteSchema,
  MemoryError,
  type MemoryForgetItemInput,
  memoryForgetItemSchema,
  type MemoryForgetNoteInput,
  memoryForgetNoteSchema,
  type MemoryForgottenRecord,
  type MemoryItemRecord,
  type MemoryNoteRecord,
  type MemoryPairScope,
  type MemoryReadNoteInput,
  memoryReadNoteSchema,
  type MemoryReplaceItemInput,
  memoryReplaceItemSchema,
  type MemorySection,
  type MemoryStoreOptions,
  NOTE_NAME_REGEX,
  SECTION_LABELS,
} from './memory-schema'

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

function mapForgottenRow(row: ForgottenRow): MemoryForgottenRecord {
  return {
    id: row.id,
    botId: row.bot_id,
    userId: row.user_id,
    content: row.content,
    forgottenAt: Number(row.forgotten_at),
  }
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

  private get noteOpsContext(): MemoryNoteOpsContext {
    return {
      sql: this.sql,
      now: this.now,
      idFactory: this.idFactory,
      maxNoteChars: this.maxNoteChars,
      maxNotes: this.maxNotes,
      listForgotten: (scope) => this.listForgotten(scope),
    }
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
    return listMemoryNotes(this.sql, scope)
  }

  async getNote(scope: MemoryPairScope, name: string): Promise<MemoryNoteRecord | null> {
    return getMemoryNote(this.sql, scope, name)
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
    const input = parseMemoryInput(memoryAddItemSchema, rawInput)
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
    const input = parseMemoryInput(memoryReplaceItemSchema, rawInput)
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
    const input = parseMemoryInput(memoryForgetItemSchema, rawInput)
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
    return appendMemoryNote(this.noteOpsContext, scope, rawInput)
  }

  async readNote(
    scope: MemoryPairScope,
    rawInput: unknown,
  ): Promise<{ name: string; summary: string; body: string }> {
    return readMemoryNote(this.sql, scope, rawInput)
  }

  async forgetNote(
    scope: MemoryPairScope,
    rawInput: unknown,
  ): Promise<{ forgotten: MemoryNoteRecord; clearedItems: number }> {
    return forgetMemoryNote(this.noteOpsContext, scope, rawInput)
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
