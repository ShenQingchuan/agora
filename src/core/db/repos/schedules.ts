import type {
  ScheduleDeliverKind,
  ScheduleDTO,
  ScheduleStatus,
  SqlExecutor,
  SqlParam,
} from '../types'

interface ScheduleRow extends Record<string, unknown> {
  id: string
  bot_id: string
  owner_id: string
  title: string
  prompt: string
  deliver_kind: string
  cron_expr: string
  timezone: string
  schedule_label: string
  status: string
  next_run_at: number | null
  last_run_at: number | null
  last_status: string | null
  last_summary: string | null
  created_at: number
  updated_at: number
}

export interface CreateScheduleInput {
  id: string
  botId: string
  ownerId: string
  title: string
  prompt: string
  deliverKind?: ScheduleDeliverKind
  cronExpr: string
  timezone?: string
  scheduleLabel: string
  nextRunAt?: number | null
}

function mapSchedule(row: ScheduleRow): ScheduleDTO {
  return {
    id: row.id,
    botId: row.bot_id,
    ownerId: row.owner_id,
    title: row.title,
    prompt: row.prompt,
    deliverKind: row.deliver_kind as ScheduleDeliverKind,
    cronExpr: row.cron_expr,
    timezone: row.timezone,
    scheduleLabel: row.schedule_label,
    status: row.status as ScheduleStatus,
    nextRunAt: row.next_run_at,
    lastRunAt: row.last_run_at,
    lastStatus: (row.last_status as 'ok' | 'error' | null) ?? null,
    lastSummary: row.last_summary,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }
}

export class SchedulesRepository {
  constructor(private readonly sql: SqlExecutor) {}

  async createSchedule(input: CreateScheduleInput): Promise<ScheduleDTO> {
    const now = Date.now()
    await this.sql.execute(
      `INSERT INTO bot_schedules (
        id, bot_id, owner_id, title, prompt, deliver_kind, cron_expr, timezone, schedule_label, status, next_run_at, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, 'active', ?, ?, ?)`,
      [
        input.id,
        input.botId,
        input.ownerId,
        input.title,
        input.prompt,
        input.deliverKind ?? 'feed',
        input.cronExpr,
        input.timezone ?? 'Asia/Shanghai',
        input.scheduleLabel,
        input.nextRunAt ?? null,
        now,
        now,
      ],
    )
    const rows = await this.sql.query<ScheduleRow>('SELECT * FROM bot_schedules WHERE id = ?', [
      input.id,
    ])
    return mapSchedule(rows[0]!)
  }

  async listBotSchedules(botId: string): Promise<ScheduleDTO[]> {
    const rows = await this.sql.query<ScheduleRow>(
      `SELECT * FROM bot_schedules WHERE bot_id = ? AND status != 'cancelled' ORDER BY created_at ASC`,
      [botId],
    )
    return rows.map(mapSchedule)
  }

  async updateScheduleStatus(
    botId: string,
    scheduleId: string,
    status: ScheduleStatus,
  ): Promise<ScheduleDTO | undefined> {
    const res = await this.sql.execute(
      'UPDATE bot_schedules SET status = ?, updated_at = ? WHERE id = ? AND bot_id = ?',
      [status, Date.now(), scheduleId, botId],
    )
    if (res.changes === 0) return undefined
    const rows = await this.sql.query<ScheduleRow>('SELECT * FROM bot_schedules WHERE id = ?', [
      scheduleId,
    ])
    return rows[0] ? mapSchedule(rows[0]) : undefined
  }

  async advanceScheduleRun(
    botId: string,
    scheduleId: string,
    update: {
      nextRunAt: number | null
      lastRunAt?: number
      lastStatus?: 'ok' | 'error'
      lastSummary?: string
    },
  ): Promise<void> {
    const sets: string[] = ['next_run_at = ?', 'updated_at = ?']
    const params: SqlParam[] = [update.nextRunAt, Date.now()]
    if (update.lastRunAt !== undefined) {
      sets.push('last_run_at = ?')
      params.push(update.lastRunAt)
    }
    if (update.lastStatus !== undefined) {
      sets.push('last_status = ?')
      params.push(update.lastStatus)
    }
    if (update.lastSummary !== undefined) {
      sets.push('last_summary = ?')
      params.push(update.lastSummary.slice(0, 240))
    }
    params.push(scheduleId, botId)
    await this.sql.execute(
      `UPDATE bot_schedules SET ${sets.join(', ')} WHERE id = ? AND bot_id = ?`,
      params,
    )
  }
}
