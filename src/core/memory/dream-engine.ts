import type { SqlExecutor } from '../db/types'
import { commitDreamConsolidation } from './dream-commit'
import { projectDreamDraft, validateDreamDraftOp } from './dream-draft'
import {
  DREAM_AGE_DAYS_THRESHOLD,
  DREAM_EPISODE_THRESHOLD,
  type DreamChangeEntry,
  type DreamCommitResult,
  dreamCommitSchema,
  type DreamConsolidationRecord,
  type DreamDraftOpName,
  type DreamDraftView,
  type DreamEngineOptions,
  DreamError,
  type DreamOperation,
  type DreamSnapshot,
  type DreamTriggerResult,
  dreamViewDraftSchema,
} from './dream-schema'
import type { EpisodesStore } from './episodes-store'
import { formatIsoDateBeijing, renderMemoryPrompt } from './memory-format'
import {
  MEMORY_CONSOLIDATED_MAX_CHARS,
  MEMORY_ITEM_MAX_CHARS,
  MEMORY_MAX_NOTES,
  MEMORY_NOTE_MAX_CHARS,
  type MemoryPairScope,
} from './memory-schema'
import type { MemoryStore } from './memory-store'

export {
  DREAM_AGE_DAYS_THRESHOLD,
  DREAM_EPISODE_THRESHOLD,
  dreamAddItemSchema,
  type DreamChangeEntry,
  type DreamCommitResult,
  dreamCommitSchema,
  dreamConfirmSchema,
  type DreamConsolidationRecord,
  type DreamDraftOpName,
  type DreamDraftView,
  type DreamEngineOptions,
  DreamError,
  dreamMoveItemToNoteSchema,
  type DreamOperation,
  dreamPromoteNoteSchema,
  dreamRemoveItemSchema,
  dreamRemoveNoteSchema,
  dreamReplaceItemSchema,
  type DreamSnapshot,
  type DreamTriggerResult,
  dreamViewDraftSchema,
  dreamWriteNoteSchema,
} from './dream-schema'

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
    const op = validateDreamDraftOp(opName, rawInput, record.snapshot.forgotten)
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
    const projected = projectDreamDraft(record.snapshot, record.draft, confirmDate)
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
    return commitDreamConsolidation(
      {
        sql: this.sql,
        memoryStore: this.memoryStore,
        episodesStore: this.episodesStore,
        idFactory: this.idFactory,
        runInTransaction: this.runInTransaction,
        maxConsolidatedChars: this.maxConsolidatedChars,
        maxItemChars: this.maxItemChars,
        maxNoteChars: this.maxNoteChars,
        maxNotes: this.maxNotes,
      },
      record,
      this.now(),
    )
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
