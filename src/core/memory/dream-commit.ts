import type { SqlExecutor } from '../db/types'
import { type DreamProjection, projectDreamDraft } from './dream-draft'
import {
  type DreamChangeEntry,
  type DreamCommitResult,
  type DreamConsolidationRecord,
  DreamError,
  type DreamOperation,
  type DreamSnapshot,
} from './dream-schema'
import type { EpisodesStore } from './episodes-store'
import {
  formatAlias,
  formatIsoDateBeijing,
  isBlacklistedContent,
  parseAlias,
  renderMemoryPrompt,
} from './memory-format'
import type {
  MemoryForgottenRecord,
  MemoryItemRecord,
  MemoryNoteRecord,
  MemoryPairScope,
  MemorySection,
} from './memory-schema'
import type { MemoryStore } from './memory-store'

export interface DreamCommitLimits {
  maxConsolidatedChars: number
  maxItemChars: number
  maxNoteChars: number
  maxNotes: number
}

export interface DreamCommitContext extends DreamCommitLimits {
  sql: SqlExecutor
  memoryStore: MemoryStore
  episodesStore: EpisodesStore
  idFactory: () => string
  runInTransaction: <T>(fn: () => Promise<T>) => Promise<T>
}

interface ApplyOpContext {
  sql: SqlExecutor
  memoryStore: MemoryStore
  idFactory: () => string
  scope: MemoryPairScope
  ts: number
  confirmDate: string
  snapItems: Map<number, MemoryItemRecord>
  snapNotes: Map<string, MemoryNoteRecord>
}

function validateDreamProjection(
  projected: DreamProjection,
  liveForgotten: readonly MemoryForgottenRecord[],
  limits: DreamCommitLimits,
): void {
  const renderedPrompt = renderMemoryPrompt(projected.items)

  for (const content of projected.addedContents) {
    if (isBlacklistedContent(content, liveForgotten)) {
      throw new DreamError('BLACKLISTED', `草稿内容命中遗忘黑名单，已阻止提交：${content}`)
    }
  }

  for (const item of projected.items) {
    if (item.content.length > limits.maxItemChars) {
      throw new DreamError(
        'BUDGET_EXCEEDED',
        `记忆条目 [${formatAlias(item.aliasNo)}] 超过 ${limits.maxItemChars} 字上限`,
      )
    }
  }

  if (renderedPrompt.length > limits.maxConsolidatedChars) {
    throw new DreamError(
      'BUDGET_EXCEEDED',
      `整理后索引总长为 ${renderedPrompt.length} 字，超过上限 ${limits.maxConsolidatedChars} 字`,
    )
  }

  if (projected.notes.length > limits.maxNotes) {
    throw new DreamError(
      'NOTE_LIMIT_EXCEEDED',
      `整理后笔记数量为 ${projected.notes.length} 篇，超过上限 ${limits.maxNotes} 篇`,
    )
  }

  for (const note of projected.notes) {
    if (note.body.length > limits.maxNoteChars) {
      throw new DreamError(
        'BUDGET_EXCEEDED',
        `笔记 "${note.name}" 正文超过 ${limits.maxNoteChars} 字上限`,
      )
    }
  }
}

async function insertMemoryItem(
  ctx: ApplyOpContext,
  section: MemorySection,
  content: string,
  noteName: string | null,
): Promise<number> {
  const aliasNo = await ctx.memoryStore.allocateAliasNo(ctx.scope)
  await ctx.sql.execute(
    `INSERT INTO memory_items
      (id, bot_id, user_id, alias_no, section, content, note_name,
       last_confirmed, confirmations, created_at, updated_at)
     VALUES (?, ?, ?, ?, ?, ?, ?, NULL, 0, ?, ?)`,
    [
      ctx.idFactory(),
      ctx.scope.botId,
      ctx.scope.userId,
      aliasNo,
      section,
      content,
      noteName,
      ctx.ts,
      ctx.ts,
    ],
  )
  return aliasNo
}

async function unlinkAndDeleteNote(ctx: ApplyOpContext, noteName: string): Promise<void> {
  await ctx.sql.execute(
    `UPDATE memory_items SET note_name = NULL, updated_at = ?
     WHERE bot_id = ? AND user_id = ? AND note_name = ?`,
    [ctx.ts, ctx.scope.botId, ctx.scope.userId, noteName],
  )
  await ctx.sql.execute(`DELETE FROM memory_notes WHERE bot_id = ? AND user_id = ? AND name = ?`, [
    ctx.scope.botId,
    ctx.scope.userId,
    noteName,
  ])
  ctx.snapNotes.delete(noteName)
}

async function applyDreamOperation(
  ctx: ApplyOpContext,
  op: DreamOperation,
): Promise<DreamChangeEntry> {
  const { sql, memoryStore, scope, ts, confirmDate, snapItems, snapNotes } = ctx

  switch (op.op) {
    case 'dream_add_item': {
      const aliasNo = await insertMemoryItem(ctx, op.section, op.content, op.noteName ?? null)
      return { op: op.op, target: formatAlias(aliasNo), status: 'applied' }
    }
    case 'dream_replace_item': {
      const aliasNo = parseAlias(op.alias)!
      const snap = snapItems.get(aliasNo)
      const live = await memoryStore.getItemByAlias(scope, aliasNo)
      if (!snap || !live) {
        return {
          op: op.op,
          target: formatAlias(aliasNo),
          status: 'conflict',
          detail: 'item deleted or missing since snapshot',
        }
      }
      if (live.updatedAt !== snap.updatedAt) {
        return {
          op: op.op,
          target: formatAlias(aliasNo),
          status: 'conflict',
          detail: 'item modified after snapshot',
        }
      }
      const nextNoteName =
        op.noteName === '' ? null : op.noteName !== undefined ? op.noteName : live.noteName
      await sql.execute(
        `UPDATE memory_items
         SET content = ?, note_name = ?, updated_at = ?
         WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
        [op.content, nextNoteName, ts, scope.botId, scope.userId, aliasNo],
      )
      snap.updatedAt = ts
      return { op: op.op, target: formatAlias(aliasNo), status: 'applied' }
    }
    case 'dream_remove_item': {
      const aliasNo = parseAlias(op.alias)!
      const snap = snapItems.get(aliasNo)
      const live = await memoryStore.getItemByAlias(scope, aliasNo)
      if (!snap || !live) {
        return {
          op: op.op,
          target: formatAlias(aliasNo),
          status: 'conflict',
          detail: 'item already deleted since snapshot',
        }
      }
      if (live.updatedAt !== snap.updatedAt) {
        return {
          op: op.op,
          target: formatAlias(aliasNo),
          status: 'conflict',
          detail: 'item modified after snapshot',
        }
      }
      await sql.execute(
        `DELETE FROM memory_items WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
        [scope.botId, scope.userId, aliasNo],
      )
      snapItems.delete(aliasNo)
      return { op: op.op, target: formatAlias(aliasNo), status: 'applied' }
    }
    case 'dream_move_item_to_note': {
      const aliasNo = parseAlias(op.alias)!
      const target = `${formatAlias(aliasNo)}->${op.noteName}`
      const snap = snapItems.get(aliasNo)
      const live = await memoryStore.getItemByAlias(scope, aliasNo)
      if (!snap || !live || live.updatedAt !== snap.updatedAt) {
        return {
          op: op.op,
          target,
          status: 'conflict',
          detail: 'source item modified or deleted after snapshot',
        }
      }
      const noteBody = op.body ?? live.content
      const liveNote = await memoryStore.getNote(scope, op.noteName)
      const snapNote = snapNotes.get(op.noteName)
      if (liveNote && !snapNote) {
        return {
          op: op.op,
          target,
          status: 'conflict',
          detail: 'target note created concurrently after snapshot',
        }
      }
      if (liveNote && snapNote && liveNote.updatedAt !== snapNote.updatedAt) {
        return {
          op: op.op,
          target,
          status: 'conflict',
          detail: 'target note modified after snapshot',
        }
      }
      if (liveNote) {
        await sql.execute(
          `UPDATE memory_notes SET summary = ?, body = ?, updated_at = ?
           WHERE bot_id = ? AND user_id = ? AND name = ?`,
          [op.summary, noteBody, ts, scope.botId, scope.userId, op.noteName],
        )
        if (snapNote) snapNote.updatedAt = ts
      } else {
        await sql.execute(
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
      await sql.execute(
        `DELETE FROM memory_items WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
        [scope.botId, scope.userId, aliasNo],
      )
      snapItems.delete(aliasNo)
      return { op: op.op, target, status: 'applied' }
    }
    case 'dream_promote_note': {
      const snapNote = snapNotes.get(op.noteName)
      const liveNote = await memoryStore.getNote(scope, op.noteName)
      if (!snapNote || !liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
        return {
          op: op.op,
          target: op.noteName,
          status: 'conflict',
          detail: 'note modified or deleted after snapshot',
        }
      }
      const aliasNo = await insertMemoryItem(
        ctx,
        op.section,
        op.content,
        op.keepNote ? op.noteName : null,
      )
      if (!op.keepNote) {
        await unlinkAndDeleteNote(ctx, op.noteName)
      }
      return { op: op.op, target: `${op.noteName}->${formatAlias(aliasNo)}`, status: 'applied' }
    }
    case 'dream_write_note': {
      const snapNote = snapNotes.get(op.name)
      const liveNote = await memoryStore.getNote(scope, op.name)
      if (snapNote) {
        if (!liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
          return {
            op: op.op,
            target: op.name,
            status: 'conflict',
            detail: 'note modified or deleted after snapshot',
          }
        }
        await sql.execute(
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
        return {
          op: op.op,
          target: op.name,
          status: 'conflict',
          detail: 'note created concurrently after snapshot',
        }
      } else {
        await sql.execute(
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
      return { op: op.op, target: op.name, status: 'applied' }
    }
    case 'dream_remove_note': {
      const snapNote = snapNotes.get(op.name)
      const liveNote = await memoryStore.getNote(scope, op.name)
      if (!snapNote || !liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
        return {
          op: op.op,
          target: op.name,
          status: 'conflict',
          detail: 'note modified or deleted after snapshot',
        }
      }
      await unlinkAndDeleteNote(ctx, op.name)
      return { op: op.op, target: op.name, status: 'applied' }
    }
    case 'dream_confirm': {
      if (op.targetType === 'item') {
        const aliasNo = parseAlias(op.target)!
        const snap = snapItems.get(aliasNo)
        const live = await memoryStore.getItemByAlias(scope, aliasNo)
        if (!snap || !live || live.updatedAt !== snap.updatedAt) {
          return {
            op: op.op,
            target: formatAlias(aliasNo),
            status: 'conflict',
            detail: 'item modified or deleted after snapshot',
          }
        }
        await sql.execute(
          `UPDATE memory_items
           SET confirmations = confirmations + 1, last_confirmed = ?, updated_at = ?
           WHERE bot_id = ? AND user_id = ? AND alias_no = ?`,
          [confirmDate, ts, scope.botId, scope.userId, aliasNo],
        )
        snap.updatedAt = ts
        return { op: op.op, target: formatAlias(aliasNo), status: 'applied' }
      }

      const noteName = String(op.target)
      const snapNote = snapNotes.get(noteName)
      const liveNote = await memoryStore.getNote(scope, noteName)
      if (!snapNote || !liveNote || liveNote.updatedAt !== snapNote.updatedAt) {
        return {
          op: op.op,
          target: noteName,
          status: 'conflict',
          detail: 'note modified or deleted after snapshot',
        }
      }
      await sql.execute(
        `UPDATE memory_notes
         SET confirmations = confirmations + 1, last_confirmed = ?, updated_at = ?
         WHERE bot_id = ? AND user_id = ? AND name = ?`,
        [confirmDate, ts, scope.botId, scope.userId, noteName],
      )
      snapNote.updatedAt = ts
      return { op: op.op, target: noteName, status: 'applied' }
    }
  }
}

export async function commitDreamConsolidation(
  ctx: DreamCommitContext,
  record: DreamConsolidationRecord & { snapshot: DreamSnapshot },
  ts: number,
): Promise<DreamCommitResult> {
  const scope: MemoryPairScope = { botId: record.botId, userId: record.userId }
  const confirmDate = formatIsoDateBeijing(ts)

  const liveForgotten = await ctx.memoryStore.listForgotten(scope)
  const projected = projectDreamDraft(record.snapshot, record.draft, confirmDate)
  validateDreamProjection(projected, liveForgotten, ctx)

  const applyCtx: ApplyOpContext = {
    sql: ctx.sql,
    memoryStore: ctx.memoryStore,
    idFactory: ctx.idFactory,
    scope,
    ts,
    confirmDate,
    snapItems: new Map(record.snapshot.items.map((i) => [i.aliasNo, i])),
    snapNotes: new Map(record.snapshot.notes.map((n) => [n.name, n])),
  }

  const changes: DreamChangeEntry[] = []
  let consolidatedEpisodes = 0

  await ctx.runInTransaction(async () => {
    for (const op of record.draft) {
      changes.push(await applyDreamOperation(applyCtx, op))
    }

    if (record.episodeFromSeq !== null && record.episodeToSeq !== null) {
      consolidatedEpisodes = await ctx.episodesStore.markConsolidated(
        scope,
        record.episodeFromSeq,
        record.episodeToSeq,
        ts,
      )
    }

    await ctx.sql.execute(
      `UPDATE bot_memory_consolidations
       SET status = 'completed', changes_json = ?, finished_at = ?
       WHERE id = ?`,
      [JSON.stringify(changes), ts, record.id],
    )
  })

  const appliedCount = changes.filter((c) => c.status === 'applied').length
  const conflictCount = changes.filter((c) => c.status === 'conflict').length
  const skippedCount = changes.filter((c) => c.status === 'skipped').length

  return {
    consolidationId: record.id,
    status: 'completed',
    changes,
    appliedCount,
    conflictCount,
    skippedCount,
    consolidatedEpisodes,
  }
}
