import type { SqlExecutor } from '../db/types'
import { formatIsoDateBeijing, isBlacklistedContent } from './memory-format'
import {
  memoryAppendNoteSchema,
  MemoryError,
  type MemoryForgottenRecord,
  memoryForgetNoteSchema,
  type MemoryNoteRecord,
  type MemoryPairScope,
  memoryReadNoteSchema,
  parseMemoryInput,
} from './memory-schema'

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

export interface MemoryNoteOpsContext {
  sql: SqlExecutor
  now: () => number
  idFactory: () => string
  maxNoteChars: number
  maxNotes: number
  listForgotten: (scope: MemoryPairScope) => Promise<MemoryForgottenRecord[]>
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

export async function listMemoryNotes(
  sql: SqlExecutor,
  scope: MemoryPairScope,
): Promise<MemoryNoteRecord[]> {
  const rows = await sql.query<NoteRow>(
    `SELECT bot_id, user_id, name, type, summary, valid_from, valid_until, body,
            last_confirmed, confirmations, created_at, updated_at
     FROM memory_notes
     WHERE bot_id = ? AND user_id = ?
     ORDER BY name ASC`,
    [scope.botId, scope.userId],
  )
  return rows.map(mapNoteRow)
}

export async function getMemoryNote(
  sql: SqlExecutor,
  scope: MemoryPairScope,
  name: string,
): Promise<MemoryNoteRecord | null> {
  const rows = await sql.query<NoteRow>(
    `SELECT bot_id, user_id, name, type, summary, valid_from, valid_until, body,
            last_confirmed, confirmations, created_at, updated_at
     FROM memory_notes
     WHERE bot_id = ? AND user_id = ? AND name = ?`,
    [scope.botId, scope.userId, name],
  )
  return rows[0] ? mapNoteRow(rows[0]) : null
}

export async function appendMemoryNote(
  ctx: MemoryNoteOpsContext,
  scope: MemoryPairScope,
  rawInput: unknown,
): Promise<MemoryNoteRecord> {
  const input = parseMemoryInput(memoryAppendNoteSchema, rawInput)
  const forgotten = await ctx.listForgotten(scope)
  if (
    isBlacklistedContent(input.summary, forgotten) ||
    isBlacklistedContent(input.content, forgotten)
  ) {
    throw new MemoryError('BLACKLISTED', '该笔记内容已在遗忘黑名单中，禁止重新写入')
  }

  const ts = ctx.now()
  const dateStr = formatIsoDateBeijing(ts)
  const entryLine = `[${dateStr}] ${input.content}`
  const existing = await getMemoryNote(ctx.sql, scope, input.name)

  if (!existing) {
    if (entryLine.length > ctx.maxNoteChars) {
      throw new MemoryError('BUDGET_EXCEEDED', `笔记正文超过 ${ctx.maxNoteChars} 字上限`)
    }
    const notes = await listMemoryNotes(ctx.sql, scope)
    if (notes.length >= ctx.maxNotes) {
      throw new MemoryError('NOTE_LIMIT_EXCEEDED', `笔记数量已达上限 ${ctx.maxNotes} 篇`)
    }
    const noteType = input.type ?? 'general'
    await ctx.sql.execute(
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
  if (nextBody.length > ctx.maxNoteChars) {
    throw new MemoryError(
      'BUDGET_EXCEEDED',
      `笔记 "${input.name}" 追加后将达 ${nextBody.length} 字，超过单篇上限 ${ctx.maxNoteChars} 字`,
    )
  }

  const nextSummary = input.summary || existing.summary
  await ctx.sql.execute(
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

export async function readMemoryNote(
  sql: SqlExecutor,
  scope: MemoryPairScope,
  rawInput: unknown,
): Promise<{ name: string; summary: string; body: string }> {
  const input = parseMemoryInput(memoryReadNoteSchema, rawInput)
  const note = await getMemoryNote(sql, scope, input.name)
  if (!note) {
    throw new MemoryError('NOTE_NOT_FOUND', `笔记 "${input.name}" 不存在`)
  }
  return {
    name: note.name,
    summary: note.summary,
    body: note.body,
  }
}

export async function forgetMemoryNote(
  ctx: MemoryNoteOpsContext,
  scope: MemoryPairScope,
  rawInput: unknown,
): Promise<{ forgotten: MemoryNoteRecord; clearedItems: number }> {
  const input = parseMemoryInput(memoryForgetNoteSchema, rawInput)
  const existing = await getMemoryNote(ctx.sql, scope, input.name)
  if (!existing) {
    throw new MemoryError('NOTE_NOT_FOUND', `笔记 "${input.name}" 不存在`)
  }

  const ts = ctx.now()
  const cleared = await ctx.sql.execute(
    `UPDATE memory_items
     SET note_name = NULL, updated_at = ?
     WHERE bot_id = ? AND user_id = ? AND note_name = ?`,
    [ts, scope.botId, scope.userId, input.name],
  )
  await ctx.sql.execute(`DELETE FROM memory_notes WHERE bot_id = ? AND user_id = ? AND name = ?`, [
    scope.botId,
    scope.userId,
    input.name,
  ])
  await ctx.sql.execute(
    `INSERT INTO memory_forgotten (id, bot_id, user_id, content, forgotten_at)
     VALUES (?, ?, ?, ?, ?)`,
    [ctx.idFactory(), scope.botId, scope.userId, `${existing.name}: ${existing.summary}`, ts],
  )

  return {
    forgotten: existing,
    clearedItems: cleared.changes,
  }
}
