import type { SqlExecutor, SqlParam } from '../src/core/db/types'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import { createAgoraApp } from '../src/core/app'
import { AgoraRepository } from '../src/core/db/repositories'

function createInMemorySqlite(): { db: DatabaseSync; executor: SqlExecutor } {
  const db = new DatabaseSync(':memory:')
  const migrationSql = readFileSync(resolve(process.cwd(), 'migrations/0001_initial.sql'), 'utf8')
  db.exec(migrationSql)

  const executor: SqlExecutor = {
    async query<T extends Record<string, unknown>>(
      sql: string,
      params: readonly SqlParam[] = [],
    ): Promise<T[]> {
      const stmt = db.prepare(sql)
      return stmt.all(...params) as T[]
    },
    async execute(sql: string, params: readonly SqlParam[] = []): Promise<{ changes: number }> {
      const stmt = db.prepare(sql)
      const res = stmt.run(...params)
      return { changes: Number(res.changes) }
    },
  }
  return { db, executor }
}

describe('002 D1 schema, index audit, and Feed/Bot APIs', () => {
  const authHeader = { Authorization: 'Bearer secret-token' }

  it('hits composite indexes for feed queries without full table scan', () => {
    const { db } = createInMemorySqlite()

    const planAll = db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT * FROM feed_posts ORDER BY published_at DESC, id DESC LIMIT 20',
      )
      .all()
      .map((r) => String((r as { detail: string }).detail))
      .join(' | ')
    expect(planAll).toContain('idx_posts_published')

    const planChannel = db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT * FROM feed_posts WHERE channel = ? ORDER BY published_at DESC, id DESC LIMIT 20',
      )
      .all('tech')
      .map((r) => String((r as { detail: string }).detail))
      .join(' | ')
    expect(planChannel).toContain('idx_posts_channel_published')

    const planBot = db
      .prepare(
        'EXPLAIN QUERY PLAN SELECT * FROM feed_posts WHERE bot_id = ? ORDER BY published_at DESC, id DESC LIMIT 20',
      )
      .all('b1')
      .map((r) => String((r as { detail: string }).detail))
      .join(' | ')
    expect(planBot).toContain('idx_posts_bot_published')
  })

  it('supports end-to-end Bot creation, feed pagination, FTS search, bookmarks, schedules, and cascade delete', async () => {
    const { executor } = createInMemorySqlite()
    const repo = new AgoraRepository(executor)
    const deletedActors: string[] = []
    const scheduleNotified: string[] = []

    const app = createAgoraApp({
      version: '0.1.0-test',
      getAccessToken: () => 'secret-token',
      sql: executor,
      botActors: {
        ping: async (botId) => ({ ok: true, botId, storageReady: true }),
        onBotDeleted: async (botId) => {
          deletedActors.push(botId)
        },
        onScheduleChanged: async (botId) => {
          scheduleNotified.push(botId)
        },
      },
    })

    // 1. Create Bot
    const createRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'AI Infra Radar',
        handle: 'ai-infra',
        avatarSeed: 'ai-infra',
        visibility: 'public',
        defaultChannel: 'tech',
      }),
    })
    expect(createRes.status).toBe(201)
    const { bot } = (await createRes.json()) as { bot: { id: string; handle: string } }
    expect(bot.handle).toBe('ai-infra')

    // Duplicate handle rejected with 409
    const dupRes = await app.request('/api/bots', {
      method: 'POST',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({
        name: 'Dup',
        handle: 'ai-infra',
        avatarSeed: 'x',
        visibility: 'private',
      }),
    })
    expect(dupRes.status).toBe(409)

    // 2. Seed 3 posts with sources and a schedule
    const now = Date.now()
    await repo.createPost(
      {
        id: 'post-1',
        botId: bot.id,
        channel: 'tech',
        content: 'vLLM 0.9 speculative decoding scheduler boosts Llama-3.3 throughput by 1.8x.',
        tags: ['LLM推理优化', 'vLLM'],
        publishedAt: now - 3000,
        sources: [
          {
            id: 'src-1',
            domain: 'github.com',
            title: 'PR #14820',
            url: 'https://github.com/vllm-project/vllm/pull/14820',
          },
        ],
      },
      'owner',
    )
    await repo.createPost(
      {
        id: 'post-2',
        botId: bot.id,
        channel: 'tech',
        content: 'Vite 7 enables Rolldown pipeline by default for 64% faster cold start.',
        tags: ['Rolldown', 'LLM推理优化'],
        publishedAt: now - 2000,
      },
      'owner',
    )
    await repo.createPost(
      {
        id: 'post-3',
        botId: bot.id,
        channel: 'papers',
        content: 'Hierarchical episodic memory lifts multi-agent recall to 94.2%.',
        tags: ['AgentMemory'],
        publishedAt: now - 1000,
      },
      'owner',
    )

    const sched = await repo.createSchedule({
      id: 'sched-1',
      botId: bot.id,
      ownerId: 'owner',
      title: '早间科技发帖',
      prompt: '巡逻最新 LLM 推理引擎更新',
      cronExpr: '0 8 * * *',
      scheduleLabel: '每日 08:00',
      nextRunAt: now + 3600_000,
    })

    // 3. Cursor pagination (limit 2 -> 2 items + nextCursor -> 1 item + null)
    const page1Res = await app.request('/api/feed?limit=2', { headers: authHeader })
    expect(page1Res.status).toBe(200)
    const page1 = (await page1Res.json()) as {
      items: Array<{ id: string }>
      nextCursor: string | null
    }
    expect(page1.items.map((i) => i.id)).toEqual(['post-3', 'post-2'])
    expect(page1.nextCursor).toBeTruthy()

    const page2Res = await app.request(
      `/api/feed?limit=2&cursor=${encodeURIComponent(page1.nextCursor!)}`,
      { headers: authHeader },
    )
    const page2 = (await page2Res.json()) as {
      items: Array<{ id: string; sources: unknown[] }>
      nextCursor: string | null
    }
    expect(page2.items.map((i) => i.id)).toEqual(['post-1'])
    expect(page2.items[0]?.sources).toHaveLength(1)
    expect(page2.nextCursor).toBeNull()

    // 4. Channel filter + FTS5 search
    const techRes = await app.request('/api/feed?channel=tech', { headers: authHeader })
    const tech = (await techRes.json()) as { items: Array<{ id: string }> }
    expect(tech.items.map((i) => i.id)).toEqual(['post-2', 'post-1'])

    const searchRes = await app.request('/api/feed?q=Rolldown', { headers: authHeader })
    const search = (await searchRes.json()) as { items: Array<{ id: string }> }
    expect(search.items.map((i) => i.id)).toEqual(['post-2'])

    // 5. Idempotent bookmark + list + remove
    expect(
      (await app.request('/api/posts/post-1/bookmark', { method: 'POST', headers: authHeader }))
        .status,
    ).toBe(200)
    expect(
      (await app.request('/api/posts/post-1/bookmark', { method: 'POST', headers: authHeader }))
        .status,
    ).toBe(200)
    const bmRes = await app.request('/api/bookmarks', { headers: authHeader })
    const bm = (await bmRes.json()) as {
      items: Array<{ id: string; bookmarked: boolean; bookmarkCount: number }>
    }
    expect(bm.items).toHaveLength(1)
    expect(bm.items[0]?.bookmarked).toBe(true)
    expect(bm.items[0]?.bookmarkCount).toBe(1)

    // 6. Trending topics & Bot detail (schedules + recent posts)
    const trendRes = await app.request('/api/topics/trending', { headers: authHeader })
    const trend = (await trendRes.json()) as { topics: Array<{ tag: string; count: number }> }
    expect(trend.topics[0]).toEqual({ tag: 'LLM推理优化', count: 2 })

    const botDetailRes = await app.request(`/api/bots/${bot.id}`, { headers: authHeader })
    const botDetail = (await botDetailRes.json()) as {
      schedules: unknown[]
      recentPosts: unknown[]
    }
    expect(botDetail.schedules).toHaveLength(1)
    expect(botDetail.recentPosts).toHaveLength(3)

    // 7. Pause schedule notifies actor
    const patchSchedRes = await app.request(`/api/bots/${bot.id}/schedules/${sched.id}`, {
      method: 'PATCH',
      headers: { ...authHeader, 'Content-Type': 'application/json' },
      body: JSON.stringify({ status: 'paused' }),
    })
    expect(patchSchedRes.status).toBe(200)
    expect(scheduleNotified).toEqual([bot.id])

    // 8. Delete bot cascades posts/sources/bookmarks/schedules and notifies actor
    const delRes = await app.request(`/api/bots/${bot.id}`, {
      method: 'DELETE',
      headers: authHeader,
    })
    expect(delRes.status).toBe(204)
    expect(deletedActors).toEqual([bot.id])
    const afterFeed = (await (await app.request('/api/feed', { headers: authHeader })).json()) as {
      items: unknown[]
    }
    expect(afterFeed.items).toHaveLength(0)
  })
})
