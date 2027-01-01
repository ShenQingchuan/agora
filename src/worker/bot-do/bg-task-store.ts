import {
  isBackgroundTaskActive,
  MAX_PROGRESS_ITEMS,
  type BackgroundTaskDTO,
  type BackgroundTaskPostRef,
  type BackgroundTaskProgressItem,
  type BackgroundTaskStatus,
  type BackgroundTaskStore,
  type SimpleChatMessage,
} from '../../core/actor'

interface BgTaskRow {
  [key: string]: SqlStorageValue
  task_id: string
  sub_conversation_id: string | null
  title: string
  prompt: string
  status: string
  progress_json: string
  result_text: string | null
  error_message: string | null
  published_posts_json: string
  created_at: number
  started_at: number | null
  ended_at: number | null
  updated_at: number
}

export function ensureBgTaskTable(sql: SqlStorage): void {
  sql.exec(`
    CREATE TABLE IF NOT EXISTS agora_bg_tasks (
      task_id TEXT PRIMARY KEY,
      sub_conversation_id TEXT,
      title TEXT NOT NULL,
      prompt TEXT NOT NULL,
      status TEXT NOT NULL,
      progress_json TEXT NOT NULL DEFAULT '[]',
      result_text TEXT,
      error_message TEXT,
      published_posts_json TEXT NOT NULL DEFAULT '[]',
      created_at INTEGER NOT NULL,
      started_at INTEGER,
      ended_at INTEGER,
      updated_at INTEGER NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_agora_bg_tasks_sub_conv
      ON agora_bg_tasks (sub_conversation_id);
    CREATE INDEX IF NOT EXISTS idx_agora_bg_tasks_created_at
      ON agora_bg_tasks (created_at DESC);
  `)
}

function safeParseJson<T>(raw: string | null | undefined, fallback: T): T {
  if (!raw) return fallback
  try {
    return JSON.parse(raw) as T
  } catch {
    return fallback
  }
}

function rowToDto(row: BgTaskRow): BackgroundTaskDTO {
  return {
    id: row.task_id,
    title: row.title,
    prompt: row.prompt,
    status: row.status as BackgroundTaskStatus,
    progress: safeParseJson<BackgroundTaskProgressItem[]>(row.progress_json, []),
    ...(row.result_text ? { resultText: row.result_text } : {}),
    ...(row.error_message ? { errorMessage: row.error_message } : {}),
    publishedPosts: safeParseJson<BackgroundTaskPostRef[]>(row.published_posts_json, []),
    createdAt: row.created_at,
    ...(row.started_at !== null ? { startedAt: row.started_at } : {}),
    ...(row.ended_at !== null ? { endedAt: row.ended_at } : {}),
    updatedAt: row.updated_at,
  }
}

export class SqliteBackgroundTaskStore implements BackgroundTaskStore {
  #sql: SqlStorage
  #subConvCache = new Map<string, string>()

  constructor(sql: SqlStorage) {
    this.#sql = sql
    ensureBgTaskTable(sql)
  }

  upsert(task: BackgroundTaskDTO): void {
    const existingSub =
      this.#sql
        .exec<{ sub_conversation_id: string | null }>(
          `SELECT sub_conversation_id FROM agora_bg_tasks WHERE task_id = ?`,
          task.id,
        )
        .toArray()[0]?.sub_conversation_id ?? null

    this.#sql.exec(
      `INSERT INTO agora_bg_tasks (
         task_id, sub_conversation_id, title, prompt, status,
         progress_json, result_text, error_message, published_posts_json,
         created_at, started_at, ended_at, updated_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
       ON CONFLICT(task_id) DO UPDATE SET
         title = excluded.title,
         prompt = excluded.prompt,
         status = excluded.status,
         progress_json = excluded.progress_json,
         result_text = excluded.result_text,
         error_message = excluded.error_message,
         published_posts_json = excluded.published_posts_json,
         started_at = excluded.started_at,
         ended_at = excluded.ended_at,
         updated_at = excluded.updated_at`,
      task.id,
      existingSub,
      task.title,
      task.prompt,
      task.status,
      JSON.stringify(task.progress.slice(-MAX_PROGRESS_ITEMS)),
      task.resultText ?? null,
      task.errorMessage ?? null,
      JSON.stringify(task.publishedPosts),
      task.createdAt,
      task.startedAt ?? null,
      task.endedAt ?? null,
      task.updatedAt,
    )
  }

  get(taskId: string): BackgroundTaskDTO | undefined {
    const row = this.#sql
      .exec<BgTaskRow>(`SELECT * FROM agora_bg_tasks WHERE task_id = ?`, taskId)
      .toArray()[0]
    return row ? rowToDto(row) : undefined
  }

  list(limit = 50): BackgroundTaskDTO[] {
    const rows = this.#sql
      .exec<BgTaskRow>(
        `SELECT * FROM agora_bg_tasks ORDER BY created_at DESC LIMIT ?`,
        Math.max(1, Math.min(100, limit)),
      )
      .toArray()
    return rows.map(rowToDto)
  }

  listActive(): BackgroundTaskDTO[] {
    const rows = this.#sql
      .exec<BgTaskRow>(
        `SELECT * FROM agora_bg_tasks
         WHERE status IN ('queued', 'running', 'sleeping')
         ORDER BY created_at DESC`,
      )
      .toArray()
    return rows.map(rowToDto).filter((t) => isBackgroundTaskActive(t.status))
  }

  appendProgress(taskId: string, text: string, at: number): BackgroundTaskDTO | undefined {
    const existing = this.get(taskId)
    const trimmed = text.trim()
    if (!existing || !trimmed) return undefined
    const updated: BackgroundTaskDTO = {
      ...existing,
      progress: [...existing.progress, { text: trimmed, at }].slice(-MAX_PROGRESS_ITEMS),
      updatedAt: at,
    }
    this.upsert(updated)
    return updated
  }

  addPublishedPost(taskId: string, post: BackgroundTaskPostRef): BackgroundTaskDTO | undefined {
    const existing = this.get(taskId)
    if (!existing) return undefined
    if (existing.publishedPosts.some((p) => p.postId === post.postId)) {
      return existing
    }
    const updated: BackgroundTaskDTO = {
      ...existing,
      publishedPosts: [...existing.publishedPosts, post],
      updatedAt: Date.now(),
    }
    this.upsert(updated)
    return updated
  }

  bindSubConversation(subConversationId: string, taskId: string): void {
    this.#subConvCache.set(subConversationId, taskId)
    this.#sql.exec(
      `UPDATE agora_bg_tasks SET sub_conversation_id = ? WHERE task_id = ?`,
      subConversationId,
      taskId,
    )
  }

  resolveTaskBySubConversation(subConversationId: string): string | undefined {
    const cached = this.#subConvCache.get(subConversationId)
    if (cached) return cached
    const row = this.#sql
      .exec<{ task_id: string }>(
        `SELECT task_id FROM agora_bg_tasks WHERE sub_conversation_id = ? LIMIT 1`,
        subConversationId,
      )
      .toArray()[0]
    if (row?.task_id) {
      this.#subConvCache.set(subConversationId, row.task_id)
      return row.task_id
    }
    return undefined
  }

  collectForHistory(
    messages: readonly SimpleChatMessage[],
    includeActive: boolean,
  ): BackgroundTaskDTO[] {
    const byId = new Map<string, BackgroundTaskDTO>()
    if (includeActive) {
      for (const active of this.listActive()) {
        byId.set(active.id, active)
      }
    }
    for (const msg of messages) {
      if (msg.kind === 'task' && msg.taskId && !byId.has(msg.taskId)) {
        const found = this.get(msg.taskId)
        if (found) byId.set(found.id, found)
      }
    }
    return [...byId.values()]
  }
}
