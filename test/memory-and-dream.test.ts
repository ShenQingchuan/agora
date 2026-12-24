import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { describe, expect, it } from 'vite-plus/test'
import type { SqlExecutor, SqlParam } from '../src/core/db/types'
import {
  DreamEngine,
  DreamError,
  EpisodesStore,
  MemoryError,
  MemoryStore,
  parseAlias,
  parseEpisodeSummaryJson,
  truncateEpisodeInput,
} from '../src/core/memory'

function createInMemorySqlite() {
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

  async function runInTransaction<T>(fn: () => Promise<T>): Promise<T> {
    db.exec('BEGIN')
    try {
      const result = await fn()
      db.exec('COMMIT')
      return result
    } catch (err) {
      db.exec('ROLLBACK')
      throw err
    }
  }

  function seedBot(botId: string, ownerId = 'user-1') {
    const now = Date.now()
    db.prepare(
      `INSERT INTO bots (id, owner_id, handle, name, avatar_seed, created_at, updated_at)
       VALUES (?, ?, ?, ?, ?, ?, ?)`,
    ).run(botId, ownerId, `handle-${botId}`, `Bot ${botId}`, botId, now, now)
  }

  return { db, executor, runInTransaction, seedBot }
}

describe('006 MemoryStore (L3 long-term memory)', () => {
  it('allocates atomic non-reusable alias_no, renders plain-text prompt, and isolates pairs', async () => {
    const { executor, seedBot } = createInMemorySqlite()
    seedBot('bot-a')
    seedBot('bot-b')

    let clock = Date.UTC(2026, 11, 24, 1, 0, 0) // 2026-12-24 09:00 CST
    const store = new MemoryStore(executor, { now: () => clock++ })
    const scopeA = { botId: 'bot-a', userId: 'user-1' }
    const scopeAUser2 = { botId: 'bot-a', userId: 'user-2' }

    const note = await store.executeTool(scopeA, 'memory_append_note', {
      name: 'vllm-scheduler-watch',
      summary: '追踪 vLLM 调度器演进',
      content: '重点关注吞吐与首字延迟',
    })
    expect((note as { body: string }).body).toContain('[2026-12-24] 重点关注吞吐与首字延迟')

    const m1 = await store.addItem(scopeA, {
      section: 'preference',
      content: '首句直接写实测性能倍数，过滤纯转述营销稿',
    })
    const m2 = await store.addItem(scopeA, {
      section: 'ongoing',
      content: '持续跟进 vLLM 0.9 推理调度器演进',
      noteName: 'vllm-scheduler-watch',
    })
    const m3 = await store.addItem(scopeA, {
      section: 'agreement',
      content: '每日早 8 点发科技信息流，重大 Release 实时补发',
    })

    expect([m1.aliasNo, m2.aliasNo, m3.aliasNo]).toEqual([1, 2, 3])

    // Render format matches spec
    const prompt = await store.renderSystemPrompt(scopeA)
    expect(prompt).toBe(
      [
        '## 偏好',
        '- [m1] 首句直接写实测性能倍数，过滤纯转述营销稿',
        '## 进行中',
        '- [m2] 持续跟进 vLLM 0.9 推理调度器演进 → 笔记：vllm-scheduler-watch',
        '## 约定',
        '- [m3] 每日早 8 点发科技信息流，重大 Release 实时补发',
      ].join('\n'),
    )

    // Cross-user isolation
    expect(await store.listItems(scopeAUser2)).toHaveLength(0)
    expect(await store.renderSystemPrompt(scopeAUser2)).toBe('')

    // Replace item supports m3 / [m3] / 3 and empty string removes note pointer
    expect(parseAlias('m3')).toBe(3)
    expect(parseAlias('[M12]')).toBe(12)
    expect(parseAlias(7)).toBe(7)
    expect(parseAlias('bad')).toBeNull()

    const replaced = await store.replaceItem(scopeA, {
      alias: '[m2]',
      content: '持续跟进 vLLM 1.0 调度器演进',
      noteName: '',
    })
    expect(replaced.noteName).toBeNull()
    expect(replaced.content).toBe('持续跟进 vLLM 1.0 调度器演进')

    // Forget item records blacklist and never reuses alias_no
    await store.forgetItem(scopeA, { alias: 'm3' })
    expect(await store.getItemByAlias(scopeA, 3)).toBeNull()

    const m4 = await store.addItem(scopeA, {
      section: 'agreement',
      content: '每周五总结本周精选',
    })
    expect(m4.aliasNo).toBe(4)

    // Blacklist blocks re-adding forgotten content (case/fullwidth/whitespace tolerant)
    await expect(
      store.addItem(scopeA, {
        section: 'agreement',
        content: '每日早８点发科技信息流，重大 release 实时补发',
      }),
    ).rejects.toMatchObject({ code: 'BLACKLISTED' })

    // Append existing note and read it back
    await store.appendNote(scopeA, {
      name: 'vllm-scheduler-watch',
      summary: '追踪 vLLM 调度器演进',
      content: '新增 chunked prefill 基准测试',
    })
    const read = await store.readNote(scopeA, { name: 'vllm-scheduler-watch' })
    expect(read.body.split('\n')).toHaveLength(2)

    // Link m2 back to note, then forget note -> clears note_name on m2
    await store.replaceItem(scopeA, {
      alias: 2,
      content: '持续跟进 vLLM 1.0 调度器演进',
      noteName: 'vllm-scheduler-watch',
    })
    const forgottenNote = await store.forgetNote(scopeA, { name: 'vllm-scheduler-watch' })
    expect(forgottenNote.clearedItems).toBe(1)
    expect((await store.getItemByAlias(scopeA, 2))?.noteName).toBeNull()
  })

  it('enforces 2500 buffer, 200 item, 3000 note, and 100 note limits without burning alias_no', async () => {
    const { executor, seedBot } = createInMemorySqlite()
    seedBot('bot-budget')
    const store = new MemoryStore(executor)
    const scope = { botId: 'bot-budget', userId: 'user-1' }

    // Item > 200 chars rejected by Zod
    await expect(
      store.addItem(scope, { section: 'preference', content: 'x'.repeat(201) }),
    ).rejects.toBeInstanceOf(MemoryError)

    // Fill near 2500 chars using 180-char items
    let lastAlias = 0
    for (let i = 0; i < 13; i++) {
      const item = await store.addItem(scope, {
        section: 'preference',
        content: `规则${i}-` + '啊'.repeat(175),
      })
      lastAlias = item.aliasNo
    }
    expect(lastAlias).toBe(13)

    // Next 180-char item exceeds 2500 buffer -> rejected without burning alias 14
    await expect(
      store.addItem(scope, {
        section: 'preference',
        content: '超限-' + '啊'.repeat(175),
      }),
    ).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' })

    const shortItem = await store.addItem(scope, {
      section: 'preference',
      content: '短条目',
    })
    expect(shortItem.aliasNo).toBe(14)

    // Note > 3000 chars rejected
    await store.appendNote(scope, {
      name: 'long-note',
      summary: '长笔记',
      content: 'a'.repeat(2000),
    })
    await expect(
      store.appendNote(scope, {
        name: 'long-note',
        summary: '长笔记',
        content: 'b'.repeat(1200),
      }),
    ).rejects.toMatchObject({ code: 'BUDGET_EXCEEDED' })

    // 100 notes limit
    const smallStore = new MemoryStore(executor, { maxNotes: 2 })
    await smallStore.appendNote(scope, {
      name: 'second-note',
      summary: '第二篇',
      content: 'ok',
    })
    await expect(
      smallStore.appendNote(scope, {
        name: 'third-note',
        summary: '第三篇',
        content: 'ok',
      }),
    ).rejects.toMatchObject({ code: 'NOTE_LIMIT_EXCEEDED' })
  })
})

describe('006 EpisodesStore (L2 episodic memory)', () => {
  it('supports summary parsing, idempotent insert, atomic seq, and cross-session backfill', async () => {
    const { executor, seedBot } = createInMemorySqlite()
    seedBot('bot-ep')
    const baseTime = Date.UTC(2026, 11, 24, 2, 0, 0) // 2026-12-24 10:00 CST
    const episodes = new EpisodesStore(executor, { now: () => baseTime })
    const scope = { botId: 'bot-ep', userId: 'user-1' }

    // Tolerant summary JSON parser
    const parsed = parseEpisodeSummaryJson(
      '```json\n{"summary":"用户要求 vLLM 首句写吞吐倍数","topics":["vLLM","吞吐","推理","多余"]}\n```',
    )
    expect(parsed).toEqual({
      summary: '用户要求 vLLM 首句写吞吐倍数',
      topics: ['vLLM', '吞吐', '推理'],
    })
    expect(parseEpisodeSummaryJson('not json')).toBeNull()

    // Input truncation keeps head 60% and tail 40%
    const truncated = truncateEpisodeInput('A'.repeat(100) + 'B'.repeat(100), 100)
    expect(truncated.startsWith('A'.repeat(60))).toBe(true)
    expect(truncated.endsWith('B'.repeat(40))).toBe(true)

    // Record episode #1
    const first = await episodes.recordEpisode({
      ...scope,
      conversationId: 'post:p1',
      firstEntryId: 1,
      answerEntryId: 4,
      summary: '使用者要求后续 vLLM 更新首句直接写吞吐倍数',
      topics: ['vLLM', '吞吐'],
      createdAt: baseTime - 60_000,
    })
    expect(first.inserted).toBe(true)
    expect(first.episode.seq).toBe(1)

    // Duplicate (bot_id, conversation_id, answer_entry_id) is idempotent and does not advance seq
    const dup = await episodes.recordEpisode({
      ...scope,
      conversationId: 'post:p1',
      firstEntryId: 1,
      answerEntryId: 4,
      summary: '重复内容不应覆盖',
      topics: ['重复'],
    })
    expect(dup.inserted).toBe(false)
    expect(dup.episode.seq).toBe(1)
    expect(dup.episode.summary).toBe('使用者要求后续 vLLM 更新首句直接写吞吐倍数')

    // Episode #2 in primary chat (should be excluded from primary backfill)
    const ep2 = await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 10,
      answerEntryId: 12,
      summary: '主私聊中讨论了明早选题',
      topics: ['选题'],
      createdAt: baseTime - 30_000,
    })
    expect(ep2.episode.seq).toBe(2)

    // Episode #3 in scheduled patrol
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'schedule:morning',
      firstEntryId: 20,
      answerEntryId: 25,
      summary: '在「科技」频道发布了 3 条推理框架进展',
      topics: ['科技', '推理框架'],
      createdAt: baseTime,
    })

    // Old episode from 10 days ago (should be excluded when seenSeq === 0)
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'post:old',
      firstEntryId: 1,
      answerEntryId: 2,
      summary: '十天前的旧讨论',
      topics: ['历史'],
      createdAt: baseTime - 10 * 24 * 60 * 60 * 1000,
    })

    const backfill = await episodes.getBackfillEpisodes(scope, 'primary', 0)
    expect(backfill.episodes.map((e) => e.seq)).toEqual([1, 3])
    expect(backfill.maxSeq).toBe(3)
    expect(backfill.requestId).toBe('episodes:primary:3')
    expect(backfill.text).toContain('【你在别处的新进展】')
    expect(backfill.text).toContain(
      '#1  12月24日 帖子讨论：使用者要求后续 vLLM 更新首句直接写吞吐倍数',
    )
    expect(backfill.text).toContain('#3  12月24日 定时发帖：在「科技」频道发布了 3 条推理框架进展')
    expect(backfill.text).not.toContain('主私聊中讨论了明早选题')
    expect(backfill.text).not.toContain('十天前的旧讨论')

    // episode_list returns descending seq
    const listed = await episodes.listEpisodes(scope, { limit: 2 })
    expect(listed.map((e) => e.seq)).toEqual([4, 3])
  })

  it('scores episode_search with Chinese bigram overlap >= 60%, 2x topic weight, and date filters', async () => {
    const { executor, seedBot } = createInMemorySqlite()
    seedBot('bot-search')
    const baseTime = Date.UTC(2026, 11, 24, 4, 0, 0) // 2026-12-24 12:00 CST
    const episodes = new EpisodesStore(executor, { now: () => baseTime })
    const scope = { botId: 'bot-search', userId: 'user-1' }

    // Summary-only exact match (score = 1.0)
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 1,
      answerEntryId: 2,
      summary: '今天聊了关于推理加速框架的最新对比',
      topics: ['日常'],
      createdAt: baseTime,
    })
    // Topic + summary exact match (score = 1.0 + 2.0 = 3.0)
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 3,
      answerEntryId: 4,
      summary: '整理了推理加速框架基准报告',
      topics: ['推理加速框架'],
      createdAt: baseTime - 1000,
    })
    // Fuzzy bigram match: query "推理加速优化" has bigrams [推理, 理加, 加速, 速优, 优化] (5),
    // target has "推理加速框架" -> wait, query "加速引擎" has [加速, 速引, 引擎] (3) -> 1/3 < 0.6.
    // Query "推理加速引擎" has [推理, 理加, 加速, 速引, 引擎] (5); match "推理加速" gives 3/5 = 0.6!
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 5,
      answerEntryId: 6,
      summary: '测试推理加速性能提升两倍',
      topics: ['基准测试'],
      createdAt: baseTime - 2000,
    })
    // Too old for since filter
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 7,
      answerEntryId: 8,
      summary: '去年的推理加速框架总结',
      topics: ['推理加速框架'],
      createdAt: baseTime - 5 * 24 * 60 * 60 * 1000,
    })

    const results = await episodes.searchEpisodes(scope, {
      keywords: ['推理加速框架'],
      since: '2026-12-23',
      until: '2026-12-25',
    })
    expect(results.map((r) => r.seq)).toEqual([2, 1, 3])
    expect(results[0]?.score).toBe(3)
    expect(results[1]?.score).toBe(1)
    expect(results[2]?.score).toBeCloseTo(0.6)

    // Bigram fuzzy search (>= 4 chars, >= 60% coverage)
    const fuzzy = await episodes.searchEpisodes(scope, {
      keywords: ['推理加速引擎'],
      since: '2026-12-23',
    })
    expect(fuzzy.length).toBeGreaterThanOrEqual(3)
    expect(fuzzy.some((r) => r.seq === 3)).toBe(true)

    // Purge expired consolidated episodes (> 30 days)
    const oldTime = baseTime - 31 * 24 * 60 * 60 * 1000
    await episodes.markConsolidated(scope, 4, 4, oldTime)
    await episodes.markConsolidated(scope, 1, 1, baseTime)
    const purged = await episodes.purgeExpiredConsolidated(scope, 30)
    expect(purged).toBe(1)
    expect(await episodes.getEpisodeBySeq(scope, 4)).toBeNull()
    expect(await episodes.getEpisodeBySeq(scope, 1)).not.toBeNull()
  })
})

describe('006 DreamEngine (nightly consolidation)', () => {
  it('triggers on >=5 episodes, detects daytime conflicts, applies remaining ops atomically, and marks consolidated_at', async () => {
    const { executor, runInTransaction, seedBot } = createInMemorySqlite()
    seedBot('bot-dream')
    let now = Date.UTC(2026, 11, 24, 17, 0, 0) // 2026-12-25 01:00 CST

    const memory = new MemoryStore(executor, { now: () => now })
    const episodes = new EpisodesStore(executor, { now: () => now })
    const dream = new DreamEngine(executor, memory, episodes, {
      now: () => now,
      runInTransaction,
    })
    const scope = { botId: 'bot-dream', userId: 'user-1' }

    // Seed initial long-term memory
    await memory.addItem(scope, { section: 'preference', content: '偏好简短中文回答' }) // m1
    await memory.addItem(scope, { section: 'ongoing', content: '关注 vLLM 0.8 调度器' }) // m2
    await memory.addItem(scope, { section: 'agreement', content: '每晚汇总 AI 进展' }) // m3
    await memory.appendNote(scope, {
      name: 'old-topic',
      summary: '旧主题笔记',
      content: '一些历史资料',
    })

    // Under threshold -> none
    for (let i = 1; i <= 4; i++) {
      await episodes.recordEpisode({
        ...scope,
        conversationId: 'primary',
        firstEntryId: i * 10,
        answerEntryId: i * 10 + 1,
        summary: `近期对话 ${i}`,
        topics: ['话题'],
        createdAt: now - (6 - i) * 3600_000,
      })
    }
    const check4 = await dream.checkTrigger(scope)
    expect(check4.shouldRun).toBe(false)
    expect(check4.reason).toBe('none')

    // 5th episode triggers consolidation
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 50,
      answerEntryId: 51,
      summary: '近期对话 5',
      topics: ['话题'],
      createdAt: now - 1000,
    })
    const check5 = await dream.checkTrigger(scope)
    expect(check5.shouldRun).toBe(true)
    expect(check5.reason).toBe('episodes')

    // Start consolidation (captures snapshot)
    const run = await dream.startConsolidation(scope, '2026-12-25', 'episodes')
    expect(run.episodeFromSeq).toBe(1)
    expect(run.episodeToSeq).toBe(5)

    // Draft operations
    await dream.appendDraftOp(run.id, 'dream_replace_item', {
      alias: 'm2',
      content: '梦境想改成 vLLM 0.9',
      reason: '旧对话提到 0.9',
      episodes: [2],
    })
    await dream.appendDraftOp(run.id, 'dream_confirm', {
      targetType: 'item',
      target: 'm1',
      reason: '多次体现偏好简短中文',
      episodes: [1, 3],
    })
    await dream.appendDraftOp(run.id, 'dream_add_item', {
      section: 'preference',
      content: '优先给出实测数据倍数',
      reason: '用户在多轮对话中强调实测数据',
      episodes: [4, 5],
    })
    await dream.appendDraftOp(run.id, 'dream_move_item_to_note', {
      alias: 'm3',
      noteName: 'daily-summary-rule',
      summary: '每晚汇总规则',
      body: '每晚汇总 AI 进展并附来源链接',
      reason: '降级到笔记节省索引预算',
      episodes: [5],
    })
    await dream.appendDraftOp(run.id, 'dream_promote_note', {
      noteName: 'old-topic',
      section: 'ongoing',
      content: '重新关注旧主题笔记内容',
      keepNote: true,
      reason: '高频提及回升到索引',
      episodes: [3],
    })
    await dream.appendDraftOp(run.id, 'dream_write_note', {
      name: 'new-note',
      summary: '新建整理笔记',
      body: '整理后的结构化正文',
      type: 'topic',
      reason: '归档新主题',
      episodes: [4],
    })

    // Preview draft
    const view = (await dream.executeTool(run.id, 'dream_view_draft')) as {
      opsCount: number
      charCount: number
      renderedPrompt: string
    }
    expect(view.opsCount).toBe(6)
    expect(view.renderedPrompt).toContain('优先给出实测数据倍数')
    expect(view.renderedPrompt).not.toContain('每晚汇总 AI 进展')

    // Simulate concurrent daytime edit to m2 AND a new episode #6 arriving after snapshot
    now += 10_000
    await memory.replaceItem(scope, {
      alias: 'm2',
      content: '用户白天最新指定：关注 vLLM 1.0',
    })
    await episodes.recordEpisode({
      ...scope,
      conversationId: 'primary',
      firstEntryId: 60,
      answerEntryId: 61,
      summary: '快照之后的新对话',
      topics: ['新话题'],
      createdAt: now,
    })

    // Commit draft
    now += 10_000
    const commit = await dream.commitConsolidation(run.id)
    expect(commit.status).toBe('completed')
    expect(commit.conflictCount).toBe(1)
    expect(commit.appliedCount).toBe(5)
    expect(commit.consolidatedEpisodes).toBe(5)

    // m2 kept daytime user's latest word (conflict skipped)
    const m2After = await memory.getItemByAlias(scope, 2)
    expect(m2After?.content).toBe('用户白天最新指定：关注 vLLM 1.0')
    expect(commit.changes.find((c) => c.target === 'm2')?.status).toBe('conflict')

    // m1 confirmation incremented & last_confirmed set
    const m1After = await memory.getItemByAlias(scope, 1)
    expect(m1After?.confirmations).toBe(1)
    expect(m1After?.lastConfirmed).toBe('2026-12-25')

    // m3 moved to note
    expect(await memory.getItemByAlias(scope, 3)).toBeNull()
    expect((await memory.getNote(scope, 'daily-summary-rule'))?.body).toBe(
      '每晚汇总 AI 进展并附来源链接',
    )

    // Episodes 1..5 consolidated; episode 6 still unconsolidated
    const unconsolidated = await episodes.listUnconsolidatedEpisodes(scope)
    expect(unconsolidated.map((e) => e.seq)).toEqual([6])

    // Verify policy & age triggers
    const policyCheck = await dream.checkTrigger(scope, {
      currentPolicyHash: 'hash-v2',
      lastPolicyHash: 'hash-v1',
    })
    expect(policyCheck.shouldRun).toBe(true)
    expect(policyCheck.reason).toBe('policy')

    now += 4 * 24 * 60 * 60 * 1000
    const ageCheck = await dream.checkTrigger(scope)
    expect(ageCheck.shouldRun).toBe(true)
    expect(ageCheck.reason).toBe('age')
  })

  it('blocks dream commit on forgotten blacklist hit or >2000 char budget overflow', async () => {
    const { executor, runInTransaction, seedBot } = createInMemorySqlite()
    seedBot('bot-guard')
    const now = Date.UTC(2026, 11, 24, 17, 0, 0)
    const memory = new MemoryStore(executor, { now: () => now })
    const episodes = new EpisodesStore(executor, { now: () => now })
    const dream = new DreamEngine(executor, memory, episodes, {
      now: () => now,
      runInTransaction,
      maxConsolidatedChars: 120,
    })
    const scope = { botId: 'bot-guard', userId: 'user-1' }

    const item = await memory.addItem(scope, {
      section: 'preference',
      content: '将被遗忘的偏好条目',
    })

    const runBlacklist = await dream.startConsolidation(scope, '2026-12-25', 'policy')
    await dream.appendDraftOp(runBlacklist.id, 'dream_add_item', {
      section: 'preference',
      content: '将被遗忘的偏好条目',
      reason: '尝试回写',
      episodes: [],
    })
    // User forgets it during daytime AFTER snapshot
    await memory.forgetItem(scope, { alias: item.aliasNo })
    await expect(dream.commitConsolidation(runBlacklist.id)).rejects.toMatchObject({
      code: 'BLACKLISTED',
    })
    await dream.failConsolidation(runBlacklist.id, 'blocked by blacklist')

    // Budget overflow guard
    const runBudget = await dream.startConsolidation(scope, '2026-12-26', 'policy')
    await dream.appendDraftOp(runBudget.id, 'dream_add_item', {
      section: 'preference',
      content: '一'.repeat(130),
      reason: '超出整理后总长预算',
      episodes: [],
    })
    await expect(dream.commitConsolidation(runBudget.id)).rejects.toBeInstanceOf(DreamError)
    await expect(dream.commitConsolidation(runBudget.id)).rejects.toMatchObject({
      code: 'BUDGET_EXCEEDED',
    })
  })
})
