import type { BotDetailDTO, BotListItemDTO, BotVisibility, SqlExecutor, SqlParam } from '../types'

interface BotRow extends Record<string, unknown> {
  id: string
  owner_id: string
  handle: string
  name: string
  avatar_seed: string
  visibility: string
  role_summary: string
  instructions: string
  memory_instructions: string
  default_channel: string
  model_provider: string | null
  model_id: string | null
  last_chat_preview: string
  last_chat_at: number | null
  created_at: number
  updated_at: number
}

export interface CreateBotInput {
  id: string
  ownerId: string
  name: string
  handle: string
  avatarSeed: string
  visibility: BotVisibility
  defaultChannel?: string
}

export interface UpdateBotPatch {
  name?: string
  avatarSeed?: string
  visibility?: BotVisibility
  roleSummary?: string
  instructions?: string
  memoryInstructions?: string
  defaultChannel?: string
  modelProvider?: string | null
  modelId?: string | null
}

export class BotsRepository {
  constructor(private readonly sql: SqlExecutor) {}

  async createBot(input: CreateBotInput): Promise<BotDetailDTO> {
    const now = Date.now()
    await this.sql.execute(
      `INSERT INTO bots (
        id, owner_id, handle, name, avatar_seed, visibility, default_channel, created_at, updated_at
      ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.ownerId,
        input.handle,
        input.name,
        input.avatarSeed,
        input.visibility,
        input.defaultChannel ?? 'general',
        now,
        now,
      ],
    )
    const bot = await this.getBotById(input.id)
    if (!bot) throw new Error('Failed to read created bot')
    return bot
  }

  async listBots(options: {
    ownerId: string
    scope: 'mine' | 'discover'
  }): Promise<BotListItemDTO[]> {
    const rows =
      options.scope === 'mine'
        ? await this.sql.query<BotRow>(
            `SELECT * FROM bots WHERE owner_id = ? ORDER BY COALESCE(last_chat_at, created_at) DESC`,
            [options.ownerId],
          )
        : await this.sql.query<BotRow>(
            `SELECT * FROM bots WHERE visibility = 'public' ORDER BY created_at DESC LIMIT 50`,
          )

    if (rows.length === 0) return []

    const botIds = rows.map((r) => r.id)
    const placeholders = botIds.map(() => '?').join(', ')
    const dayStart = Date.now() - 24 * 60 * 60 * 1000

    const [postCounts, schedCounts] = await Promise.all([
      this.sql.query<{ bot_id: string; cnt: number }>(
        `SELECT bot_id, COUNT(*) AS cnt FROM feed_posts WHERE bot_id IN (${placeholders}) AND published_at >= ? GROUP BY bot_id`,
        [...botIds, dayStart],
      ),
      this.sql.query<{ bot_id: string; cnt: number }>(
        `SELECT bot_id, COUNT(*) AS cnt FROM bot_schedules WHERE bot_id IN (${placeholders}) AND status = 'active' GROUP BY bot_id`,
        botIds,
      ),
    ])

    const postMap = new Map(postCounts.map((r) => [r.bot_id, Number(r.cnt)]))
    const schedMap = new Map(schedCounts.map((r) => [r.bot_id, Number(r.cnt)]))

    return rows.map((row) => ({
      id: row.id,
      ownerId: row.owner_id,
      handle: row.handle,
      name: row.name,
      avatarSeed: row.avatar_seed,
      visibility: row.visibility as BotVisibility,
      roleSummary: row.role_summary,
      defaultChannel: row.default_channel,
      modelProvider: row.model_provider ?? null,
      modelId: row.model_id ?? null,
      lastChatPreview: row.last_chat_preview,
      lastChatAt: row.last_chat_at,
      todayPostCount: postMap.get(row.id) ?? 0,
      activeScheduleCount: schedMap.get(row.id) ?? 0,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }))
  }

  async getBotById(botId: string): Promise<BotDetailDTO | undefined> {
    const rows = await this.sql.query<BotRow>('SELECT * FROM bots WHERE id = ?', [botId])
    const row = rows[0]
    if (!row) return undefined

    const dayStart = Date.now() - 24 * 60 * 60 * 1000
    const [postCntRows, schedCntRows] = await Promise.all([
      this.sql.query<{ cnt: number }>(
        'SELECT COUNT(*) AS cnt FROM feed_posts WHERE bot_id = ? AND published_at >= ?',
        [botId, dayStart],
      ),
      this.sql.query<{ cnt: number }>(
        `SELECT COUNT(*) AS cnt FROM bot_schedules WHERE bot_id = ? AND status = 'active'`,
        [botId],
      ),
    ])

    return {
      id: row.id,
      ownerId: row.owner_id,
      handle: row.handle,
      name: row.name,
      avatarSeed: row.avatar_seed,
      visibility: row.visibility as BotVisibility,
      roleSummary: row.role_summary,
      instructions: row.instructions,
      memoryInstructions: row.memory_instructions,
      defaultChannel: row.default_channel,
      modelProvider: row.model_provider ?? null,
      modelId: row.model_id ?? null,
      lastChatPreview: row.last_chat_preview,
      lastChatAt: row.last_chat_at,
      todayPostCount: Number(postCntRows[0]?.cnt ?? 0),
      activeScheduleCount: Number(schedCntRows[0]?.cnt ?? 0),
      createdAt: row.created_at,
      updatedAt: row.updated_at,
    }
  }

  async updateBot(botId: string, patch: UpdateBotPatch): Promise<BotDetailDTO | undefined> {
    const sets: string[] = []
    const params: SqlParam[] = []
    if (patch.name !== undefined) {
      sets.push('name = ?')
      params.push(patch.name)
    }
    if (patch.avatarSeed !== undefined) {
      sets.push('avatar_seed = ?')
      params.push(patch.avatarSeed)
    }
    if (patch.visibility !== undefined) {
      sets.push('visibility = ?')
      params.push(patch.visibility)
    }
    if (patch.roleSummary !== undefined) {
      sets.push('role_summary = ?')
      params.push(patch.roleSummary)
    }
    if (patch.instructions !== undefined) {
      sets.push('instructions = ?')
      params.push(patch.instructions)
    }
    if (patch.memoryInstructions !== undefined) {
      sets.push('memory_instructions = ?')
      params.push(patch.memoryInstructions)
    }
    if (patch.defaultChannel !== undefined) {
      sets.push('default_channel = ?')
      params.push(patch.defaultChannel)
    }
    if (patch.modelProvider !== undefined) {
      sets.push('model_provider = ?')
      params.push(patch.modelProvider)
    }
    if (patch.modelId !== undefined) {
      sets.push('model_id = ?')
      params.push(patch.modelId)
    }
    if (sets.length === 0) return this.getBotById(botId)

    sets.push('updated_at = ?')
    params.push(Date.now(), botId)
    await this.sql.execute(`UPDATE bots SET ${sets.join(', ')} WHERE id = ?`, params)
    return this.getBotById(botId)
  }

  async updateBotLastChat(botId: string, preview: string, at = Date.now()): Promise<void> {
    const trimmed = preview.replace(/\s+/g, ' ').trim().slice(0, 140)
    await this.sql.execute(
      'UPDATE bots SET last_chat_preview = ?, last_chat_at = ?, updated_at = ? WHERE id = ?',
      [trimmed, at, at, botId],
    )
  }

  async deleteBot(botId: string): Promise<boolean> {
    const res = await this.sql.execute('DELETE FROM bots WHERE id = ?', [botId])
    return res.changes > 0
  }
}
