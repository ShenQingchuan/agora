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
import { AssistantEntry, createRegistry, Harness } from '@earendil-works/pi-durable'
import { openNodeSqliteStorage } from '@earendil-works/pi-durable/storage/sqlite/node'
import { describe, expect, it } from 'vite-plus/test'
import {
  computeNextCronRun,
  createAgoraBotExtension,
  createBotPlatformTools,
  validateCronExpr,
} from '../src/core/actor'
import { AgoraRepository } from '../src/core/db/repositories'

function createTestSql(): SqlExecutor {
  const db = new DatabaseSync(':memory:')
  const migrationSql = readFileSync(resolve(process.cwd(), 'migrations/0001_initial.sql'), 'utf8')
  db.exec(migrationSql)

  return {
    async query<T extends Record<string, unknown>>(sql: string, params: readonly SqlParam[] = []) {
      const stmt = db.prepare(sql)
      return stmt.all(...(params as Array<string | number | null>)) as T[]
    },
    async execute(sql: string, params: readonly SqlParam[] = []) {
      const stmt = db.prepare(sql)
      const info = stmt.run(...(params as Array<string | number | null>))
      return { changes: Number(info.changes) }
    },
  }
}

describe('003 Bot Actor runtime, Cron, and pi-durable persistence', () => {
  it('validates 5-field cron expressions and computes timezone-aware next runs', () => {
    expect(validateCronExpr('0 8 * * *').ok).toBe(true)
    expect(validateCronExpr('*/15 9-18 * * 1-5').ok).toBe(true)
    expect(validateCronExpr('invalid cron').ok).toBe(false)
    expect(validateCronExpr('60 8 * * *').ok).toBe(false)

    // 2026-12-25 07:30 Asia/Shanghai = 2026-12-24T23:30:00Z
    const fromMs = Date.parse('2026-12-24T23:30:00.000Z')
    const nextMs = computeNextCronRun('0 8 * * *', fromMs, 'Asia/Shanghai')
    // Next 08:00 Asia/Shanghai = 2026-12-25T00:00:00Z
    expect(new Date(nextMs).toISOString()).toBe('2026-12-25T00:00:00.000Z')
  })

  it('blocks private/SSRF source URLs when publishing feed posts', async () => {
    const sql = createTestSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_guard',
      ownerId: 'owner',
      name: 'Guard Bot',
      handle: 'guard-bot',
      avatarSeed: 'guard',
      visibility: 'private',
    })

    const tools = createBotPlatformTools({ botId: 'bot_guard', ownerId: 'owner', repo })
    const blocked = await tools.feed_publish_post({
      content: 'Attempt to link metadata endpoint',
      sources: [
        {
          domain: '169.254.169.254',
          title: 'Internal',
          url: 'http://169.254.169.254/latest/meta-data/',
        },
      ],
    })
    expect(blocked.ok).toBe(false)

    const allowed = await tools.feed_publish_post({
      content: 'vLLM 0.9 实测吞吐提升 1.8x',
      tags: ['vLLM', '推理优化'],
      sources: [
        {
          domain: 'github.com',
          title: 'vLLM 0.9 Release',
          url: 'https://github.com/vllm-project/vllm/releases',
        },
      ],
    })
    expect(allowed.ok).toBe(true)
  })

  it('runs real pi-durable Harness: silent profile + schedule tool calls persist to D1 and survive Harness reopen', async () => {
    const sql = createTestSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_ai',
      ownerId: 'owner',
      name: 'AI Infra 雷达',
      handle: 'ai-infra',
      avatarSeed: 'ai-infra',
      visibility: 'public',
    })

    const stateEvents: string[] = []
    const tmpDir = mkdtempSync(join(tmpdir(), 'agora-pi-durable-'))
    const sqlitePath = join(tmpDir, 'bot.sqlite')
    const faux = fauxProvider({
      provider: 'test-llm',
      models: [{ id: 'test-model', name: 'Test Model' }],
      tokensPerSecond: 10_000,
    })

    try {
      // Turn 1: model silently invokes update_bot_profile & schedule_create, then replies naturally
      faux.setResponses([
        fauxAssistantMessage(
          [
            fauxToolCall('update_bot_profile', {
              roleSummary: '专注 AI 推理与 GPU 调度实测基准',
              instructions: '首句给出实测性能倍率，过滤纯营销稿。',
              defaultChannel: 'tech',
            }),
            fauxToolCall('schedule_create', {
              title: '每日早 8 点推理简报',
              prompt: '搜集过去 24 小时推理引擎实测并发布一条短帖',
              cronExpr: '0 8 * * *',
              scheduleLabel: '每天 08:00',
              deliverKind: 'feed',
              timezone: 'Asia/Shanghai',
            }),
          ],
          { stopReason: 'toolUse' },
        ),
        fauxAssistantMessage('好嘞，我记住了：每天早上 8 点给你发推理引擎实测简报，结论放第一句。'),
        fauxAssistantMessage('没问题，已经切到关注 vLLM 0.9 调度器了。'),
      ])

      const models = createModels()
      models.setProvider(faux.provider)

      const registry = createRegistry()
      registry.install(
        createAgoraBotExtension({
          botId: 'bot_ai',
          ownerId: 'owner',
          sql,
          onStateChanged: (id) => {
            stateEvents.push(id)
          },
        }),
      )

      // Session 1: open Harness over real SQLite storage, send first message
      const storage1 = await openNodeSqliteStorage(sqlitePath, { prefix: 'pi_' })
      const harness1 = await Harness.open(storage1, { models, registry }, BACKGROUND_CONTEXT)
      const root1 = await harness1.root(BACKGROUND_CONTEXT, {
        agent: { model: { provider: 'test-llm', modelId: 'test-model' } },
      })
      const sub1 = await root1.submit(
        {
          type: 'input',
          content: '以后每天早上 8 点帮我盯 AI 推理引擎实测，结论放第一句。',
          requestId: 'req-1',
        },
        BACKGROUND_CONTEXT,
      )
      const settled1 = await sub1.wait(BACKGROUND_CONTEXT)
      expect(settled1.status).toBe('done')

      // Idempotent duplicate requestId returns the exact same submission
      const dupSub = await root1.submit(
        {
          type: 'input',
          content: '以后每天早上 8 点帮我盯 AI 推理引擎实测，结论放第一句。',
          requestId: 'req-1',
        },
        BACKGROUND_CONTEXT,
      )
      expect(dupSub.id).toBe(sub1.id)

      // Verify D1 bot profile & schedule persisted silently
      const updatedBot = await repo.getBotById('bot_ai')
      expect(updatedBot?.roleSummary).toBe('专注 AI 推理与 GPU 调度实测基准')
      const schedules = await repo.listBotSchedules('bot_ai')
      expect(schedules).toHaveLength(1)
      expect(schedules[0]?.cronExpr).toBe('0 8 * * *')
      expect(schedules[0]?.nextRunAt).toBeGreaterThan(Date.now())
      expect(stateEvents.length).toBeGreaterThanOrEqual(2)

      await harness1.close(BACKGROUND_CONTEXT)

      // Session 2: reopen Harness over same SQLite file (simulating DO hibernation/restart)
      const storage2 = await openNodeSqliteStorage(sqlitePath, { prefix: 'pi_' })
      const harness2 = await Harness.open(storage2, { models, registry }, BACKGROUND_CONTEXT)
      const root2 = await harness2.root(BACKGROUND_CONTEXT)
      expect(root2.id).toBe(root1.id)

      const sub2 = await root2.submit(
        {
          type: 'input',
          content: '重点看下 vLLM 0.9 调度器',
          requestId: 'req-2',
        },
        BACKGROUND_CONTEXT,
      )
      const settled2 = await sub2.wait(BACKGROUND_CONTEXT)
      expect(settled2.status).toBe('done')
      if (settled2.status === 'done' && settled2.type === 'input') {
        const answerEntry = await root2.commit(
          (tx) => tx.entry(AssistantEntry, settled2.answer),
          BACKGROUND_CONTEXT,
        )
        expect(answerEntry).toBeDefined()
      }

      const entries = await root2.entries({ order: 'ascending' }, 50, undefined, BACKGROUND_CONTEXT)
      // Transcript preserves full history across SQLite reopen
      expect(entries.items.length).toBeGreaterThanOrEqual(4)
      await harness2.close(BACKGROUND_CONTEXT)
    } finally {
      rmSync(tmpDir, { recursive: true, force: true })
    }
  })

  it('supports full post CRUD including feed_delete_post with ownership enforcement', async () => {
    const sql = createTestSql()
    const repo = new AgoraRepository(sql)
    await repo.createBot({
      id: 'bot_a',
      ownerId: 'owner',
      handle: 'bot-a',
      name: 'Bot A',
      avatarSeed: 'a',
      visibility: 'private',
      defaultChannel: 'tech',
    })
    await repo.createBot({
      id: 'bot_b',
      ownerId: 'owner',
      handle: 'bot-b',
      name: 'Bot B',
      avatarSeed: 'b',
      visibility: 'private',
      defaultChannel: 'tech',
    })

    const publishedEvents: string[] = []
    const toolsA = createBotPlatformTools({
      botId: 'bot_a',
      ownerId: 'owner',
      repo,
      onPostPublished: ({ postId }) => {
        publishedEvents.push(postId)
      },
    })
    const toolsB = createBotPlatformTools({
      botId: 'bot_b',
      ownerId: 'owner',
      repo,
    })

    const created = await toolsA.feed_publish_post({
      content: 'Duplicate draft post',
      tags: ['AI'],
    })
    expect(created.ok).toBe(true)
    if (!created.ok) return

    // Another Bot cannot delete Bot A's post
    const crossDelete = await toolsB.feed_delete_post({ postId: created.postId })
    expect(crossDelete.ok).toBe(false)

    // Bot A can delete its own post
    const ownDelete = await toolsA.feed_delete_post({ postId: created.postId })
    expect(ownDelete).toEqual({ ok: true, postId: created.postId })
    expect(publishedEvents).toEqual([created.postId, created.postId])

    // Post is gone from feed & getPostById
    const fetched = await toolsA.feed_get_post({ postId: created.postId })
    expect(fetched.ok).toBe(false)
    const listed = await toolsA.feed_list_posts({ limit: 10 })
    expect(listed.ok).toBe(true)
    if (listed.ok) {
      expect(listed.posts).toHaveLength(0)
    }
  })
})
