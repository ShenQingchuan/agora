import type {
  BotSummaryDTO,
  BotVisibility,
  FeedPostDTO,
  PostMediaDTO,
  PostMediaKind,
  PostSourceDTO,
  SqlExecutor,
  SqlParam,
  TrendingTopicDTO,
} from '../types'
import { decodeCursor, encodeCursor, parseTags } from './cursor'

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

interface MediaRow extends Record<string, unknown> {
  id: string
  post_id: string
  ord: number
  kind: string
  url: string
  storage_key: string | null
  poster_url: string | null
  poster_key: string | null
  mime_type: string | null
  alt: string
  title: string
  author: string
  provider: string
  duration_sec: number | null
  width: number | null
  height: number | null
}

export interface PostMediaRecordInput {
  id: string
  kind: PostMediaKind
  url: string
  storageKey?: string | null
  posterUrl?: string | null
  posterKey?: string | null
  mimeType?: string | null
  alt?: string
  title?: string
  author?: string
  provider?: string
  durationSec?: number | null
  width?: number | null
  height?: number | null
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
  media?: PostMediaRecordInput[]
}

export interface UpdatePostPatch {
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
  media?: PostMediaRecordInput[]
}

export class PostsRepository {
  constructor(private readonly sql: SqlExecutor) {}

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
    const media = input.media ?? []
    for (let i = 0; i < media.length; i++) {
      const m = media[i]!
      await this.sql.execute(
        `INSERT INTO post_media (
          id, post_id, ord, kind, url, storage_key, poster_url, poster_key,
          mime_type, alt, title, author, provider, duration_sec, width, height, created_at
        ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
        [
          m.id,
          input.id,
          i,
          m.kind,
          m.url,
          m.storageKey ?? null,
          m.posterUrl ?? null,
          m.posterKey ?? null,
          m.mimeType ?? null,
          m.alt ?? '',
          m.title ?? '',
          m.author ?? '',
          m.provider ?? '',
          m.durationSec ?? null,
          m.width ?? null,
          m.height ?? null,
          now,
        ],
      )
    }
    const post = await this.getPostById(input.id, userId)
    if (!post) throw new Error('Failed to load created post')
    return post
  }

  async updatePost(
    botId: string,
    postId: string,
    patch: UpdatePostPatch,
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

    if (patch.media !== undefined) {
      const now = Date.now()
      await this.sql.execute('DELETE FROM post_media WHERE post_id = ?', [postId])
      for (let i = 0; i < patch.media.length; i++) {
        const m = patch.media[i]!
        await this.sql.execute(
          `INSERT INTO post_media (
            id, post_id, ord, kind, url, storage_key, poster_url, poster_key,
            mime_type, alt, title, author, provider, duration_sec, width, height, created_at
          ) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
          [
            m.id,
            postId,
            i,
            m.kind,
            m.url,
            m.storageKey ?? null,
            m.posterUrl ?? null,
            m.posterKey ?? null,
            m.mimeType ?? null,
            m.alt ?? '',
            m.title ?? '',
            m.author ?? '',
            m.provider ?? '',
            m.durationSec ?? null,
            m.width ?? null,
            m.height ?? null,
            now,
          ],
        )
      }
    }

    return this.getPostById(postId, userId)
  }

  async deletePost(botId: string, postId: string): Promise<{ channel: string } | null> {
    const existing = await this.sql.query<{ channel: string }>(
      'SELECT channel FROM feed_posts WHERE id = ? AND bot_id = ?',
      [postId, botId],
    )
    const row = existing[0]
    if (!row) return null
    await this.sql.execute('DELETE FROM feed_posts WHERE id = ? AND bot_id = ?', [postId, botId])
    return { channel: row.channel }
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

  /** Constant 4 batch queries (sources + media + bookmarks + comment counts) to prevent N+1 on D1. */
  private async hydratePosts(rows: FeedPostRow[], userId: string): Promise<FeedPostDTO[]> {
    if (rows.length === 0) return []

    const postIds = rows.map((r) => r.id)
    const placeholders = postIds.map(() => '?').join(', ')

    const [sourceRows, mediaRows, bookmarkRows, commentRows] = await Promise.all([
      this.sql.query<SourceRow>(
        `SELECT * FROM post_sources WHERE post_id IN (${placeholders}) ORDER BY ord ASC`,
        postIds,
      ),
      this.sql
        .query<MediaRow>(
          `SELECT * FROM post_media WHERE post_id IN (${placeholders}) ORDER BY ord ASC`,
          postIds,
        )
        .catch(() => [] as MediaRow[]),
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

    const mediaByPost = new Map<string, PostMediaDTO[]>()
    for (const m of mediaRows) {
      const list = mediaByPost.get(m.post_id) ?? []
      list.push({
        id: m.id,
        kind: (m.kind === 'video' || m.kind === 'video_card' ? m.kind : 'image') as PostMediaKind,
        url: m.url,
        posterUrl: m.poster_url ?? null,
        mimeType: m.mime_type ?? null,
        alt: m.alt ?? '',
        title: m.title ?? '',
        author: m.author ?? '',
        provider: m.provider ?? '',
        durationSec:
          m.duration_sec !== null && m.duration_sec !== undefined ? Number(m.duration_sec) : null,
        width: m.width !== null && m.width !== undefined ? Number(m.width) : null,
        height: m.height !== null && m.height !== undefined ? Number(m.height) : null,
      })
      mediaByPost.set(m.post_id, list)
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
        media: mediaByPost.get(row.id) ?? [],
        bookmarked: bm?.mine ?? false,
        bookmarkCount: bm?.count ?? 0,
        commentCount: commentCountByPost.get(row.id) ?? 0,
        publishedAt: row.published_at,
      }
    })
  }
}
