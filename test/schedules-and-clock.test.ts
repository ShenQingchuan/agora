import type { SqlExecutor, SqlParam } from '../src/core/db/types'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createModels } from '@earendil-works/pi-ai/models'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux'
import { createRegistry, Harness } from '@earendil-works/pi-durable'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'
import { describe, expect, it } from 'vite-plus/test'
import {
  buildClockPromptSection,
  createAgoraBotExtension,
  formatTimeInZone,
} from '../src/core/actor'
import { AgoraRepository } from '../src/core/db/repositories'
import { runPostCommentReply } from '../src/worker/bot-do/comment-reply'
import { loadSimpleHistory } from '../src/worker/bot-do/history'
import { executeDueSchedules } from '../src/worker/bot-do/schedules'

function createInMemoryD1AndSql(): {
  db: DatabaseSync
  d1: D1Database
  sql: SqlExecutor
  storageSql: SqlStorage
} {
  const db = new DatabaseSync(':memory:')
  const m1 = readFileSync(resolve(process.cwd(), 'migrations/0001_initial.sql'), 'utf8')
  const m4 = readFileSync(resolve(process.cwd(), 'migrations/0004_post_comments.sql'), 'utf8')
  const m6 = readFileSync(resolve(process.cwd(), 'migrations/0006_post_media.sql'), 'utf8')
  db.exec(m1)
  db.exec(m4)
  db.exec(m6)
  db.exec(`
    CREATE TABLE IF NOT EXISTS agora_alarm_runs (
      run_key TEXT PRIMARY KEY,
      executed_at INTEGER NOT NULL
    );
  `)

  const makeStmt = (query: string, bound: unknown[] = []) => ({
    bind(...params: unknown[]) {
      return makeStmt(query, params)
    },
    async all<T>() {
      const stmt = db.prepare(query)
      const results = stmt.all(...(bound as Array<string | number | null>)) as T[]
      return { results }
    },
    async run() {
      const stmt = db.prepare(query)
      const info = stmt.run(...(bound as Array<string | number | null>))
      return { meta: { changes: Number(info.changes) } }
    },
  })

  const d1 = {
    prepare(query: string) {
      return makeStmt(query)
    },
  } as unknown as D1Database

  const sql: SqlExecutor = {
    async query<T extends Record<string, unknown>>(
      query: string,
      params: readonly SqlParam[] = [],
    ) {
      const stmt = db.prepare(query)
      return stmt.all(...(params as Array<string | number | null>)) as T[]
    },
    async execute(query: string, params: readonly SqlParam[] = []) {
      const stmt = db.prepare(query)
      const info = stmt.run(...(params as Array<string | number | null>))
      return { changes: Number(info.changes) }
    },
  }

  const storageSql = {
    exec<T extends Record<string, unknown>>(query: string, ...bindings: unknown[]) {
      const stmt = db.prepare(query)
      const trimmed = query.trim().toUpperCase()
      if (trimmed.startsWith('SELECT')) {
        const rows = stmt.all(...(bindings as Array<string | number | null>)) as T[]
        return { toArray: () => rows }
      }
      stmt.run(...(bindings as Array<string | number | null>))
      return { toArray: () => [] as T[] }
    },
  } as unknown as SqlStorage

  return { db, d1, sql, storageSql }
}

describe('Clock injection & human-readable tool timestamps', () => {
  it('formats timestamps accurately in Asia/Shanghai including midnight and invalid timezone fallback', () => {
    // 2026-12-28T01:15:00Z = 2026-12-28 09:15 (周一, Asia/Shanghai)
    expect(formatTimeInZone(Date.parse('2026-12-28T01:15:00.000Z'), 'Asia/Shanghai')).toBe(
      '2026-12-28 09:15 (周一, Asia/Shanghai)',
    )
    // Midnight boundary: 2026-12-27T16:05:00Z = 2026-12-28 00:05 (周一, Asia/Shanghai)
    expect(formatTimeInZone(Date.parse('2026-12-27T16:05:00.000Z'), 'Asia/Shanghai')).toBe(
      '2026-12-28 00:05 (周一, Asia/Shanghai)',
    )
    // Invalid timezone falls back safely to Asia/Shanghai
    expect(formatTimeInZone(Date.parse('2026-12-28T01:15:00.000Z'), 'Invalid/Zone')).toBe(
      '2026-12-28 09:15 (周一, Asia/Shanghai)',
    )

    const clockText = buildClockPromptSection(Date.parse('2026-12-28T05:49:00.000Z'))
    expect(clockText).toContain('2026-12-28 13:49 (周一, Asia/Shanghai)')
    expect(clockText).toContain('UTC：2026-12-28T05:49Z')
  })

  it('injects agora_clock into system sections and attaches formatted dates to schedule_list and feed_list_posts', async () => {
    const { sql } = createInMemoryD1AndSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_clock',
      ownerId: 'owner',
      name: 'AI 每日新闻速递',
      handle: 'ai-daily-news',
      avatarSeed: 'clock',
      visibility: 'public',
    })
    await repo.createSchedule({
      id: 'sch_clock',
      botId: 'bot_clock',
      ownerId: 'owner',
      title: 'AI每日新闻',
      prompt: '发布日报',
      deliverKind: 'feed',
      cronExpr: '15 9 * * *',
      timezone: 'Asia/Shanghai',
      scheduleLabel: '每天 09:15',
      nextRunAt: Date.parse('2026-12-29T01:15:00.000Z'),
    })
    await repo.createPost(
      {
        id: 'post_clock',
        botId: 'bot_clock',
        channel: 'tech',
        content: '## AI 日报速递｜2026-12-27',
        publishedAt: Date.parse('2026-12-27T14:21:00.000Z'),
      },
      'owner',
    )

    const fixedNow = Date.parse('2026-12-28T05:49:00.000Z')
    const ext = createAgoraBotExtension({
      botId: 'bot_clock',
      ownerId: 'owner',
      sql,
      now: () => fixedNow,
    })

    const clockSection = ext.sections?.find((s) => s.key === 'agora_clock')
    expect(clockSection).toBeDefined()
    const renderedClock = await clockSection!.render(
      { conversationId: 'conv_1', tools: [] } as never,
      BACKGROUND_CONTEXT,
    )
    expect(renderedClock).toContain('2026-12-28 13:49 (周一, Asia/Shanghai)')

    const scheduleListTool = ext.tools?.find((t) => t.name === 'schedule_list')
    const scheduleRes = await scheduleListTool!.execute({}, {} as never, BACKGROUND_CONTEXT)
    const scheduleJson = JSON.parse(
      (scheduleRes.output?.[0] as { text?: string } | undefined)?.text ?? '{}',
    ) as {
      currentTime: string
      schedules: Array<{ nextRunAtText: string | null }>
    }
    expect(scheduleJson.currentTime).toBe('2026-12-28 13:49 (周一, Asia/Shanghai)')
    expect(scheduleJson.schedules[0]?.nextRunAtText).toBe('2026-12-29 09:15 (周二, Asia/Shanghai)')

    const feedListTool = ext.tools?.find((t) => t.name === 'feed_list_posts')
    const feedRes = await feedListTool!.execute({ limit: 5 }, {} as never, BACKGROUND_CONTEXT)
    const feedJson = JSON.parse(
      (feedRes.output?.[0] as { text?: string } | undefined)?.text ?? '{}',
    ) as {
      currentTime: string
      posts: Array<{ publishedAtText: string }>
    }
    expect(feedJson.currentTime).toBe('2026-12-28 13:49 (周一, Asia/Shanghai)')
    expect(feedJson.posts[0]?.publishedAtText).toBe('2026-12-27 22:21 (周日, Asia/Shanghai)')
  })
})

describe('Scheduled execution & comment reply use resolved defaultModel and surface failures', () => {
  it('publishes feed post during scheduled run using resolved defaultModel even when Worker env has no LLM keys', async () => {
    const { d1, sql, storageSql } = createInMemoryD1AndSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_sched_ok',
      ownerId: 'owner',
      name: 'AI 每日新闻速递',
      handle: 'ai-daily-ok',
      avatarSeed: 'ok',
      visibility: 'public',
    })
    await repo.createSchedule({
      id: 'sch_due_ok',
      botId: 'bot_sched_ok',
      ownerId: 'owner',
      title: 'AI每日新闻日报转录',
      prompt: '发布今日 AI 日报',
      deliverKind: 'feed',
      cronExpr: '15 9 * * *',
      timezone: 'Asia/Shanghai',
      scheduleLabel: '每天 09:15',
      nextRunAt: Date.now() - 10_000,
    })

    const tmpDir = mkdtempSync(join(tmpdir(), 'agora-sched-ok-'))
    const faux = fauxProvider({
      provider: 'user-opencode-go',
      models: [{ id: 'muse-ember-1.1', name: 'Muse Ember 1.1' }],
      tokensPerSecond: 10_000,
    })
    let capturedPromptText = ''
    faux.setResponses([
      (ctx) => {
        capturedPromptText = JSON.stringify(ctx)
        return fauxAssistantMessage(
          [
            fauxToolCall('feed_publish_post', {
              content: '## AI 日报速递｜测试期\n\n- 定时任务成功发布。',
              tags: ['AI日报'],
            }),
          ],
          { stopReason: 'toolUse' },
        )
      },
      fauxAssistantMessage('已成功发布今日 AI 日报。'),
    ])

    try {
      const models = createModels()
      models.setProvider(faux.provider)
      const registry = createRegistry()
      registry.install(
        createAgoraBotExtension({
          botId: 'bot_sched_ok',
          ownerId: 'owner',
          sql,
        }),
      )

      const storage = await openNodeSqliteStorage(join(tmpDir, 'bot.sqlite'), { prefix: 'pi_' })
      const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT)
      // Ensure root conversation exists (mirrors real Bot lifecycle)
      const rootConv = await harness.root(BACKGROUND_CONTEXT, {
        agent: { model: { provider: 'user-opencode-go', modelId: 'muse-ember-1.1' } },
      })
      const broadcastEvents: Array<{ msg: unknown; convId?: string }> = []

      await executeDueSchedules({
        // Note: NO OPENCODE_API_KEY / OPENAI_API_KEY / ANTHROPIC_API_KEY / GEMINI_API_KEY in env!
        env: { DB: d1 },
        storageSql,
        botId: 'bot_sched_ok',
        harness,
        defaultModel: { provider: 'user-opencode-go', modelId: 'muse-ember-1.1' },
        hasConfiguredProvider: true,
        broadcast: (msg, convId) => {
          broadcastEvents.push({ msg, convId })
        },
      })

      const schedules = await repo.listBotSchedules('bot_sched_ok')
      expect(schedules[0]?.lastStatus).toBe('ok')
      expect(schedules[0]?.lastSummary).toBe('已成功发布今日 AI 日报。')

      const feed = await repo.listFeed({ userId: 'owner', botId: 'bot_sched_ok', limit: 10 })
      expect(feed.items).toHaveLength(1)
      expect(feed.items[0]?.content).toContain('定时任务成功发布')

      // Primary Bot chat should receive the proactive completion report (both persisted & broadcast)
      const chatHistory = await loadSimpleHistory(rootConv)
      expect(chatHistory).toHaveLength(1)
      expect(chatHistory[0]?.role).toBe('bot')
      expect(chatHistory[0]?.content).toBe('已成功发布今日 AI 日报。')

      const doneBroadcast = broadcastEvents.find(
        (e) =>
          e.convId === 'primary' &&
          (e.msg as { type?: string; messageId?: string }).type === 'message.done',
      )
      expect(doneBroadcast).toBeDefined()
      expect((doneBroadcast?.msg as { messageId?: string } | undefined)?.messageId).toMatch(
        /^schedule:/,
      )

      const updatedBot = await repo.getBotById('bot_sched_ok')
      expect(updatedBot?.lastChatPreview).toContain('已成功发布今日 AI 日报')

      // Prompt should include trigger time and explicit feed_publish_post guidance
      expect(capturedPromptText).toContain('触发时间：')
      expect(capturedPromptText).toContain('feed_publish_post')

      await harness.close(BACKGROUND_CONTEXT)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('marks schedule lastStatus as error (never ok) when model settlement is unanswered (e.g. no_model)', async () => {
    const { d1, sql, storageSql } = createInMemoryD1AndSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_sched_err',
      ownerId: 'owner',
      name: 'Broken Model Bot',
      handle: 'broken-model',
      avatarSeed: 'err',
      visibility: 'private',
    })
    await repo.createSchedule({
      id: 'sch_due_err',
      botId: 'bot_sched_err',
      ownerId: 'owner',
      title: '巡逻任务',
      prompt: '发一条帖',
      deliverKind: 'feed',
      cronExpr: '15 9 * * *',
      timezone: 'Asia/Shanghai',
      scheduleLabel: '每天 09:15',
      nextRunAt: Date.now() - 10_000,
    })

    const tmpDir = mkdtempSync(join(tmpdir(), 'agora-sched-err-'))
    const faux = fauxProvider({
      provider: 'user-opencode-go',
      models: [{ id: 'muse-ember-1.1', name: 'Muse Ember 1.1' }],
      tokensPerSecond: 10_000,
    })

    try {
      const models = createModels()
      models.setProvider(faux.provider)
      const registry = createRegistry()
      registry.install(
        createAgoraBotExtension({
          botId: 'bot_sched_err',
          ownerId: 'owner',
          sql,
        }),
      )

      const storage = await openNodeSqliteStorage(join(tmpDir, 'bot.sqlite'), { prefix: 'pi_' })
      const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT)

      // Intentionally pass an unregistered model ref to trigger pi-durable's `no_model` settlement
      await executeDueSchedules({
        env: { DB: d1 },
        storageSql,
        botId: 'bot_sched_err',
        harness,
        defaultModel: { provider: 'agora-unconfigured', modelId: 'none' },
        hasConfiguredProvider: true,
        broadcast: () => {},
      })

      const schedules = await repo.listBotSchedules('bot_sched_err')
      expect(schedules[0]?.lastStatus).toBe('error')
      expect(schedules[0]?.lastSummary).toContain('no_model')

      await harness.close(BACKGROUND_CONTEXT)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('marks schedule lastStatus as error when hasConfiguredProvider is false', async () => {
    const { d1, sql, storageSql } = createInMemoryD1AndSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_no_key',
      ownerId: 'owner',
      name: 'No Key Bot',
      handle: 'no-key',
      avatarSeed: 'nokey',
      visibility: 'private',
    })
    await repo.createSchedule({
      id: 'sch_no_key',
      botId: 'bot_no_key',
      ownerId: 'owner',
      title: '巡逻任务',
      prompt: '发一条帖',
      deliverKind: 'feed',
      cronExpr: '15 9 * * *',
      timezone: 'Asia/Shanghai',
      scheduleLabel: '每天 09:15',
      nextRunAt: Date.now() - 10_000,
    })

    await executeDueSchedules({
      env: { DB: d1 },
      storageSql,
      botId: 'bot_no_key',
      harness: {} as Harness,
      defaultModel: null,
      hasConfiguredProvider: false,
      broadcast: () => {},
    })

    const schedules = await repo.listBotSchedules('bot_no_key')
    expect(schedules[0]?.lastStatus).toBe('error')
    expect(schedules[0]?.lastSummary).toContain('API Key')
  })

  it('runPostCommentReply uses passed defaultModel even when Worker env has no LLM keys', async () => {
    const { d1, sql } = createInMemoryD1AndSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_reply',
      ownerId: 'owner',
      name: '评论回复 Bot',
      handle: 'reply-bot',
      avatarSeed: 'reply',
      visibility: 'public',
    })
    await repo.createPost(
      {
        id: 'post_reply',
        botId: 'bot_reply',
        channel: 'tech',
        content: '原帖内容测试',
      },
      'owner',
    )
    await repo.createPostComment({
      id: 'cmt_user_1',
      postId: 'post_reply',
      authorRole: 'user',
      authorId: 'owner',
      authorName: '用户',
      authorHandle: 'owner',
      authorAvatarSeed: 'owner',
      content: '今天数据来源是哪里？',
    })

    const tmpDir = mkdtempSync(join(tmpdir(), 'agora-reply-'))
    const faux = fauxProvider({
      provider: 'user-opencode-go',
      models: [{ id: 'muse-ember-1.1', name: 'Muse Ember 1.1' }],
      tokensPerSecond: 10_000,
    })
    faux.setResponses([fauxAssistantMessage('来自最新官方公告，已核对原文链接。')])

    try {
      const models = createModels()
      models.setProvider(faux.provider)
      const registry = createRegistry()
      registry.install(
        createAgoraBotExtension({
          botId: 'bot_reply',
          ownerId: 'owner',
          sql,
        }),
      )
      const storage = await openNodeSqliteStorage(join(tmpDir, 'bot.sqlite'), { prefix: 'pi_' })
      const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT)

      await runPostCommentReply({
        env: { DB: d1 },
        botId: 'bot_reply',
        postId: 'post_reply',
        commentId: 'cmt_user_1',
        harness,
        defaultModel: { provider: 'user-opencode-go', modelId: 'muse-ember-1.1' },
        broadcast: () => {},
      })

      const comments = await repo.listPostComments('post_reply')
      expect(comments).toHaveLength(2)
      expect(comments[1]?.authorRole).toBe('bot')
      expect(comments[1]?.content).toBe('来自最新官方公告，已核对原文链接。')

      await harness.close(BACKGROUND_CONTEXT)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })
})
