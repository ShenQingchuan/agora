import type {
  BotDetailDTO,
  BotListItemDTO,
  BotSummaryDTO,
  BotVisibility,
  FeedPostDTO,
  PostCommentDTO,
  PostSourceDTO,
  SavedModelEntry,
  ScheduleDeliverKind,
  ScheduleDTO,
  ScheduleStatus,
  SqlExecutor,
  SqlParam,
  SupportedModelProvider,
  TrendingTopicDTO,
} from './types'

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

interface UserCredentialRow extends Record<string, unknown> {
  user_id: string
  provider: string
  encrypted_api_key: string
  key_hint: string
  updated_at: number
}

interface UserModelPrefRow extends Record<string, unknown> {
  user_id: string
  default_provider: string | null
  default_model_id: string | null
  saved_models_json: string
  updated_at: number
}

interface FeedPostRow extends Record<string, unknown> {
  id: string
  bot_id: string
  channel: string
  content: string
  tags_json: string
  published_at: number
  created_at: number
  bot_handle: string
  bot_name: string
  bot_avatar_seed: string
  bot_visibility: string
  bot_default_channel: string
}

interface SourceRow extends Record<string, unknown> {
  id: string
  post_id: string
  ord: number
  domain: string
  title: string
  summary: string
  url: string
}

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

export interface CreateBotInput {
  id: string
  ownerId: string
  name: string
  handle: string
  avatarSeed: string
  visibility: BotVisibility
  defaultChannel?: string
}

export interface CreatePostInput {
  id: string
  botId: string
  channel: string
  content: string
  tags?: string[]
  publishedAt?: number
  sources?: Array<{
    id: string
    domain: string
    title: string
    summary?: string
    url: string
  }>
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

function parseTags(raw: string): string[] {
  try {
    const parsed: unknown = JSON.parse(raw)
    return Array.isArray(parsed)
      ? parsed.filter((item): item is string => typeof item === 'string')
      : []
  } catch {
    return []
  }
}

export function encodeCursor(publishedAt: number, id: string): string {
  return `${publishedAt}_${id}`
}

export function decodeCursor(
  cursor: string | undefined,
): { publishedAt: number; id: string } | undefined {
  if (!cursor) return undefined
  const idx = cursor.indexOf('_')
  if (idx <= 0) return undefined
  const publishedAt = Number(cursor.slice(0, idx))
  const id = cursor.slice(idx + 1)
  if (!Number.isFinite(publishedAt) || !id) return undefined
  return { publishedAt, id }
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

export class AgoraRepository {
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

  async updateBot(
    botId: string,
    patch: {
      name?: string
      avatarSeed?: string
      visibility?: BotVisibility
      roleSummary?: string
      instructions?: string
      memoryInstructions?: string
      defaultChannel?: string
      modelProvider?: string | null
      modelId?: string | null
    },
  ): Promise<BotDetailDTO | undefined> {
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

  async deleteBot(botId: string): Promise<boolean> {
    const res = await this.sql.execute('DELETE FROM bots WHERE id = ?', [botId])
    return res.changes > 0
  }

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

  async createPost(input: CreatePostInput, userId: string): Promise<FeedPostDTO> {
    const now = Date.now()
    const publishedAt = input.publishedAt ?? now
    await this.sql.execute(
      `INSERT INTO feed_posts (id, bot_id, channel, content, tags_json, published_at, created_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.botId,
        input.channel,
        input.content,
        JSON.stringify(input.tags ?? []),
        publishedAt,
        now,
      ],
    )
    const sources = input.sources ?? []
    for (let i = 0; i < sources.length; i++) {
      const s = sources[i]!
      await this.sql.execute(
        `INSERT INTO post_sources (id, post_id, ord, domain, title, summary, url)
         VALUES (?, ?, ?, ?, ?, ?, ?)`,
        [s.id, input.id, i, s.domain, s.title, s.summary ?? '', s.url],
      )
    }
    const post = await this.getPostById(input.id, userId)
    if (!post) throw new Error('Failed to load created post')
    return post
  }

  async updatePost(
    botId: string,
    postId: string,
    patch: {
      content?: string
      channel?: string
      tags?: string[]
      sources?: Array<{
        id: string
        domain: string
        title: string
        summary?: string
        url: string
      }>
    },
    userId: string,
  ): Promise<FeedPostDTO | undefined> {
    const existing = await this.sql.query<FeedPostRow>(
      'SELECT * FROM feed_posts WHERE id = ? AND bot_id = ?',
      [postId, botId],
    )
    if (existing.length === 0) return undefined

    const sets: string[] = []
    const params: SqlParam[] = []
    if (patch.content !== undefined) {
      sets.push('content = ?')
      params.push(patch.content)
    }
    if (patch.channel !== undefined) {
      sets.push('channel = ?')
      params.push(patch.channel)
    }
    if (patch.tags !== undefined) {
      sets.push('tags_json = ?')
      params.push(JSON.stringify(patch.tags))
    }

    if (sets.length > 0) {
      await this.sql.execute(
        `UPDATE feed_posts SET ${sets.join(', ')} WHERE id = ? AND bot_id = ?`,
        [...params, postId, botId],
      )
    }

    if (patch.sources !== undefined) {
      await this.sql.execute('DELETE FROM post_sources WHERE post_id = ?', [postId])
      for (let i = 0; i < patch.sources.length; i++) {
        const s = patch.sources[i]!
        await this.sql.execute(
          `INSERT INTO post_sources (id, post_id, ord, domain, title, summary, url)
           VALUES (?, ?, ?, ?, ?, ?, ?)`,
          [s.id, postId, i, s.domain, s.title, s.summary ?? '', s.url],
        )
      }
    }

    return this.getPostById(postId, userId)
  }

  async getPostById(postId: string, userId: string): Promise<FeedPostDTO | undefined> {
    const rows = await this.sql.query<FeedPostRow>(
      `SELECT p.*, b.handle AS bot_handle, b.name AS bot_name, b.avatar_seed AS bot_avatar_seed,
              b.visibility AS bot_visibility, b.default_channel AS bot_default_channel
       FROM feed_posts p
       JOIN bots b ON b.id = p.bot_id
       WHERE p.id = ?`,
      [postId],
    )
    if (rows.length === 0) return undefined
    const hydrated = await this.hydratePosts(rows, userId)
    return hydrated[0]
  }

  async listFeed(options: {
    userId: string
    channel?: string
    botId?: string
    q?: string
    cursor?: string
    limit: number
  }): Promise<{ items: FeedPostDTO[]; nextCursor: string | null }> {
    const where: string[] = []
    const params: SqlParam[] = []
    let joinFts = ''

    if (options.q?.trim()) {
      joinFts = 'JOIN feed_posts_fts fts ON fts.rowid = p.rowid'
      where.push('feed_posts_fts MATCH ?')
      params.push(options.q.trim())
    }
    if (options.channel) {
      where.push('p.channel = ?')
      params.push(options.channel)
    }
    if (options.botId) {
      where.push('p.bot_id = ?')
      params.push(options.botId)
    }
    const decoded = decodeCursor(options.cursor)
    if (decoded) {
      where.push('(p.published_at < ? OR (p.published_at = ? AND p.id < ?))')
      params.push(decoded.publishedAt, decoded.publishedAt, decoded.id)
    }

    const whereClause = where.length > 0 ? `WHERE ${where.join(' AND ')}` : ''
    const rows = await this.sql.query<FeedPostRow>(
      `SELECT p.*, b.handle AS bot_handle, b.name AS bot_name, b.avatar_seed AS bot_avatar_seed,
              b.visibility AS bot_visibility, b.default_channel AS bot_default_channel
       FROM feed_posts p
       ${joinFts}
       JOIN bots b ON b.id = p.bot_id
       ${whereClause}
       ORDER BY p.published_at DESC, p.id DESC
       LIMIT ?`,
      [...params, options.limit + 1],
    )

    const hasMore = rows.length > options.limit
    const pageRows = hasMore ? rows.slice(0, options.limit) : rows
    const items = await this.hydratePosts(pageRows, options.userId)
    const last = pageRows.at(-1)
    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.published_at, last.id) : null,
    }
  }

  async addBookmark(userId: string, postId: string): Promise<boolean> {
    const exists = await this.sql.query<{ id: string }>('SELECT id FROM feed_posts WHERE id = ?', [
      postId,
    ])
    if (exists.length === 0) return false
    await this.sql.execute(
      'INSERT OR IGNORE INTO bookmarks (user_id, post_id, created_at) VALUES (?, ?, ?)',
      [userId, postId, Date.now()],
    )
    return true
  }

  async removeBookmark(userId: string, postId: string): Promise<void> {
    await this.sql.execute('DELETE FROM bookmarks WHERE user_id = ? AND post_id = ?', [
      userId,
      postId,
    ])
  }

  async listBookmarks(options: {
    userId: string
    cursor?: string
    limit: number
  }): Promise<{ items: FeedPostDTO[]; nextCursor: string | null }> {
    const where = ['bm.user_id = ?']
    const params: SqlParam[] = [options.userId]
    const decoded = decodeCursor(options.cursor)
    if (decoded) {
      where.push('(bm.created_at < ? OR (bm.created_at = ? AND p.id < ?))')
      params.push(decoded.publishedAt, decoded.publishedAt, decoded.id)
    }

    const rows = await this.sql.query<FeedPostRow & { bm_created_at: number }>(
      `SELECT p.*, bm.created_at AS bm_created_at,
              b.handle AS bot_handle, b.name AS bot_name, b.avatar_seed AS bot_avatar_seed,
              b.visibility AS bot_visibility, b.default_channel AS bot_default_channel
       FROM bookmarks bm
       JOIN feed_posts p ON p.id = bm.post_id
       JOIN bots b ON b.id = p.bot_id
       WHERE ${where.join(' AND ')}
       ORDER BY bm.created_at DESC, p.id DESC
       LIMIT ?`,
      [...params, options.limit + 1],
    )

    const hasMore = rows.length > options.limit
    const pageRows = hasMore ? rows.slice(0, options.limit) : rows
    const items = await this.hydratePosts(pageRows, options.userId)
    const last = pageRows.at(-1)
    return {
      items,
      nextCursor: hasMore && last ? encodeCursor(last.bm_created_at, last.id) : null,
    }
  }

  async listTrendingTopics(hours = 24, limit = 10): Promise<TrendingTopicDTO[]> {
    const since = Date.now() - hours * 60 * 60 * 1000
    const rows = await this.sql.query<{ tags_json: string }>(
      'SELECT tags_json FROM feed_posts WHERE published_at >= ? ORDER BY published_at DESC LIMIT 500',
      [since],
    )
    const counts = new Map<string, number>()
    for (const row of rows) {
      for (const tag of parseTags(row.tags_json)) {
        const clean = tag.trim()
        if (clean) counts.set(clean, (counts.get(clean) ?? 0) + 1)
      }
    }
    return [...counts.entries()]
      .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
      .slice(0, limit)
      .map(([tag, count]) => ({ tag, count }))
  }

  async listPostComments(postId: string): Promise<PostCommentDTO[]> {
    const rows = await this.sql.query<{
      id: string
      post_id: string
      author_role: string
      author_id: string
      author_name: string
      author_handle: string | null
      author_avatar_seed: string | null
      content: string
      created_at: number
    }>(
      `SELECT id, post_id, author_role, author_id, author_name, author_handle, author_avatar_seed, content, created_at
       FROM post_comments
       WHERE post_id = ?
       ORDER BY created_at ASC`,
      [postId],
    )
    return rows.map((r) => ({
      id: r.id,
      postId: r.post_id,
      authorRole: r.author_role === 'bot' ? 'bot' : 'user',
      authorId: r.author_id,
      authorName: r.author_name,
      authorHandle: r.author_handle,
      authorAvatarSeed: r.author_avatar_seed,
      content: r.content,
      createdAt: r.created_at,
    }))
  }

  async createPostComment(input: {
    id: string
    postId: string
    authorRole: 'user' | 'bot'
    authorId: string
    authorName: string
    authorHandle?: string | null
    authorAvatarSeed?: string | null
    content: string
    createdAt?: number
  }): Promise<PostCommentDTO> {
    const createdAt = input.createdAt ?? Date.now()
    await this.sql.execute(
      `INSERT INTO post_comments (
         id, post_id, author_role, author_id, author_name, author_handle, author_avatar_seed, content, created_at
       ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)`,
      [
        input.id,
        input.postId,
        input.authorRole,
        input.authorId,
        input.authorName,
        input.authorHandle ?? null,
        input.authorAvatarSeed ?? null,
        input.content,
        createdAt,
      ],
    )
    return {
      id: input.id,
      postId: input.postId,
      authorRole: input.authorRole,
      authorId: input.authorId,
      authorName: input.authorName,
      authorHandle: input.authorHandle ?? null,
      authorAvatarSeed: input.authorAvatarSeed ?? null,
      content: input.content,
      createdAt,
    }
  }

  /** Constant 3 batch queries (sources + bookmarks + comment counts) to prevent N+1 on D1. */
  private async hydratePosts(rows: FeedPostRow[], userId: string): Promise<FeedPostDTO[]> {
    if (rows.length === 0) return []

    const postIds = rows.map((r) => r.id)
    const placeholders = postIds.map(() => '?').join(', ')

    const [sourceRows, bookmarkRows, commentRows] = await Promise.all([
      this.sql.query<SourceRow>(
        `SELECT * FROM post_sources WHERE post_id IN (${placeholders}) ORDER BY ord ASC`,
        postIds,
      ),
      this.sql.query<{ post_id: string; cnt: number; mine: number }>(
        `SELECT post_id, COUNT(*) AS cnt, MAX(CASE WHEN user_id = ? THEN 1 ELSE 0 END) AS mine
         FROM bookmarks
         WHERE post_id IN (${placeholders})
         GROUP BY post_id`,
        [userId, ...postIds],
      ),
      this.sql
        .query<{ post_id: string; cnt: number }>(
          `SELECT post_id, COUNT(*) AS cnt
           FROM post_comments
           WHERE post_id IN (${placeholders})
           GROUP BY post_id`,
          postIds,
        )
        .catch(() => [] as Array<{ post_id: string; cnt: number }>),
    ])

    const sourcesByPost = new Map<string, PostSourceDTO[]>()
    for (const s of sourceRows) {
      const list = sourcesByPost.get(s.post_id) ?? []
      list.push({ id: s.id, domain: s.domain, title: s.title, summary: s.summary, url: s.url })
      sourcesByPost.set(s.post_id, list)
    }

    const bookmarkByPost = new Map(
      bookmarkRows.map((b) => [b.post_id, { count: Number(b.cnt), mine: Number(b.mine) === 1 }]),
    )
    const commentCountByPost = new Map(commentRows.map((c) => [c.post_id, Number(c.cnt)]))

    return rows.map((row) => {
      const bm = bookmarkByPost.get(row.id)
      const bot: BotSummaryDTO = {
        id: row.bot_id,
        handle: row.bot_handle,
        name: row.bot_name,
        avatarSeed: row.bot_avatar_seed,
        visibility: row.bot_visibility as BotVisibility,
        defaultChannel: row.bot_default_channel,
      }
      return {
        id: row.id,
        botId: row.bot_id,
        bot,
        channel: row.channel,
        content: row.content,
        tags: parseTags(row.tags_json),
        sources: sourcesByPost.get(row.id) ?? [],
        bookmarked: bm?.mine ?? false,
        bookmarkCount: bm?.count ?? 0,
        commentCount: commentCountByPost.get(row.id) ?? 0,
        publishedAt: row.published_at,
      }
    })
  }

  async listUserCredentials(userId: string): Promise<
    Array<{
      provider: SupportedModelProvider
      encryptedApiKey: string
      keyHint: string
      updatedAt: number
    }>
  > {
    const rows = await this.sql.query<UserCredentialRow>(
      `SELECT user_id, provider, encrypted_api_key, key_hint, updated_at
       FROM user_provider_credentials
       WHERE user_id = ?`,
      [userId],
    )
    return rows.map((r) => ({
      provider: r.provider as SupportedModelProvider,
      encryptedApiKey: r.encrypted_api_key,
      keyHint: r.key_hint,
      updatedAt: r.updated_at,
    }))
  }

  async upsertUserCredential(
    userId: string,
    provider: SupportedModelProvider,
    encryptedApiKey: string,
    keyHint: string,
  ): Promise<void> {
    const now = Date.now()
    await this.sql.execute(
      `INSERT INTO user_provider_credentials (user_id, provider, encrypted_api_key, key_hint, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id, provider) DO UPDATE SET
         encrypted_api_key = excluded.encrypted_api_key,
         key_hint = excluded.key_hint,
         updated_at = excluded.updated_at`,
      [userId, provider, encryptedApiKey, keyHint, now],
    )
  }

  async deleteUserCredential(userId: string, provider: SupportedModelProvider): Promise<boolean> {
    const res = await this.sql.execute(
      'DELETE FROM user_provider_credentials WHERE user_id = ? AND provider = ?',
      [userId, provider],
    )
    return res.changes > 0
  }

  async getUserModelPreferences(userId: string): Promise<{
    defaultProvider: SupportedModelProvider | null
    defaultModelId: string | null
    savedModels: SavedModelEntry[]
    updatedAt: number
  }> {
    const rows = await this.sql.query<UserModelPrefRow>(
      `SELECT user_id, default_provider, default_model_id, saved_models_json, updated_at
       FROM user_model_preferences
       WHERE user_id = ?`,
      [userId],
    )
    const row = rows[0]
    if (!row) {
      return {
        defaultProvider: null,
        defaultModelId: null,
        savedModels: [],
        updatedAt: 0,
      }
    }
    let savedModels: SavedModelEntry[] = []
    try {
      const parsed = JSON.parse(row.saved_models_json)
      if (Array.isArray(parsed)) {
        savedModels = parsed.filter(
          (item): item is SavedModelEntry =>
            Boolean(item) &&
            typeof item.provider === 'string' &&
            typeof item.modelId === 'string' &&
            typeof item.name === 'string',
        )
      }
    } catch {
      savedModels = []
    }
    return {
      defaultProvider: (row.default_provider as SupportedModelProvider | null) ?? null,
      defaultModelId: row.default_model_id ?? null,
      savedModels,
      updatedAt: row.updated_at,
    }
  }

  async upsertUserModelPreferences(
    userId: string,
    patch: {
      defaultProvider?: SupportedModelProvider | null
      defaultModelId?: string | null
      savedModels?: SavedModelEntry[]
    },
  ): Promise<{
    defaultProvider: SupportedModelProvider | null
    defaultModelId: string | null
    savedModels: SavedModelEntry[]
    updatedAt: number
  }> {
    const current = await this.getUserModelPreferences(userId)
    const nextDefaultProvider =
      patch.defaultProvider !== undefined ? patch.defaultProvider : current.defaultProvider
    const nextDefaultModelId =
      patch.defaultModelId !== undefined ? patch.defaultModelId : current.defaultModelId
    const nextSavedModels =
      patch.savedModels !== undefined ? patch.savedModels : current.savedModels
    const now = Date.now()
    await this.sql.execute(
      `INSERT INTO user_model_preferences (user_id, default_provider, default_model_id, saved_models_json, updated_at)
       VALUES (?, ?, ?, ?, ?)
       ON CONFLICT(user_id) DO UPDATE SET
         default_provider = excluded.default_provider,
         default_model_id = excluded.default_model_id,
         saved_models_json = excluded.saved_models_json,
         updated_at = excluded.updated_at`,
      [userId, nextDefaultProvider, nextDefaultModelId, JSON.stringify(nextSavedModels), now],
    )
    return {
      defaultProvider: nextDefaultProvider,
      defaultModelId: nextDefaultModelId,
      savedModels: nextSavedModels,
      updatedAt: now,
    }
  }
}
