import type { SqlExecutor, SqlParam } from '../core/db/types'

export function createD1Executor(db: D1Database): SqlExecutor {
  return {
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql)
      const res = await stmt.all<T>()
      return res.results
    },
    async execute(sql: string, params: readonly SqlParam[] = []): Promise<{ changes: number }> {
      const stmt = params.length > 0 ? db.prepare(sql).bind(...params) : db.prepare(sql)
      const res = await stmt.run()
      return { changes: res.meta.changes ?? 0 }
    },
  }
}
