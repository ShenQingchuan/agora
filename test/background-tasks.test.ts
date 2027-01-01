import type { TaskId } from '@earendil-works/pi-durable'
import { DatabaseSync } from 'node:sqlite'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { createModels } from '@earendil-works/pi-ai/models'
import {
  fauxAssistantMessage,
  fauxProvider,
  fauxToolCall,
} from '@earendil-works/pi-ai/providers/faux'
import { createRegistry, Harness, MemoryStorage } from '@earendil-works/pi-durable'
import { describe, expect, it } from 'vite-plus/test'
import {
  createAgoraBackgroundTaskExtension,
  createPlatformMurmurExtension,
  InMemoryBackgroundTaskStore,
  MAX_ACTIVE_BACKGROUND_TASKS,
  type BackgroundTaskDTO,
  type SimpleChatMessage,
} from '../src/core/actor'
import { buildChatTimeline } from '../src/web/components/bots/botMessageRef'
import { SqliteBackgroundTaskStore } from '../src/worker/bot-do/bg-task-store'
import { loadSimpleHistoryPage } from '../src/worker/bot-do/history'

function createMockSqlStorage(): SqlStorage {
  const db = new DatabaseSync(':memory:')
  return {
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
}

describe('009 pi-durable background tasks', () => {
  it('runs a conversation-owned background task in an isolated sub-conversation, routes murmurs to task progress, and projects anchor + report in primary history', async () => {
    const store = new InMemoryBackgroundTaskStore()
    const primaryMurmurs: string[] = []
    const taskUpdates: Array<{ task: BackgroundTaskDTO; anchor?: SimpleChatMessage }> = []
    const reports: Array<{ taskId: string; text: string }> = []

    const faux = fauxProvider({
      provider: 'test-llm',
      models: [{ id: 'test-model', name: 'Test Model' }],
      tokensPerSecond: 10_000,
    })

    let primaryStarted = false
    let subMurmured = false
    const routeResponse = (context: { messages: ReadonlyArray<{ content: unknown }> }) => {
      const texts = context.messages
        .map((m) =>
          typeof m.content === 'string'
            ? m.content
            : Array.isArray(m.content)
              ? m.content
                  .map((c) => ('text' in c && typeof c.text === 'string' ? c.text : ''))
                  .join('')
              : '',
        )
        .join('\n')

      const isSubConv = texts.includes('[后台任务：')
      if (isSubConv) {
        if (!subMurmured) {
          subMurmured = true
          return fauxAssistantMessage(
            [fauxToolCall('murmur', { message: '已定位 4 篇官方发布公告，正在对比参数' })],
            { stopReason: 'toolUse' },
          )
        }
        return fauxAssistantMessage(
          '已完成整理：Ling-3.3-flash 与 HappyShrimp 2.0 为本周核心发布。',
        )
      }

      if (!primaryStarted) {
        primaryStarted = true
        return fauxAssistantMessage(
          [
            fauxToolCall('background_task_start', {
              title: '整理开源多模态模型进展',
              prompt: '检索本周开源多模态模型更新并输出要点。',
            }),
          ],
          { stopReason: 'toolUse' },
        )
      }
      return fauxAssistantMessage('好的，已放到后台整理，你可以继续和我聊别的。')
    }

    faux.setResponses(Array.from({ length: 8 }, () => routeResponse))

    const models = createModels()
    models.setProvider(faux.provider)
    const registry = createRegistry()
    registry.install(
      createPlatformMurmurExtension({
        onMurmur: ({ text, timestamp, conversationId }) => {
          const bgTaskId = conversationId
            ? store.resolveTaskBySubConversation(conversationId)
            : undefined
          if (bgTaskId) {
            const updated = store.appendProgress(bgTaskId, text, timestamp)
            if (updated) taskUpdates.push({ task: updated })
            return
          }
          primaryMurmurs.push(text)
        },
      }),
    )

    let harnessRef: Harness | null = null
    registry.install(
      createAgoraBackgroundTaskExtension({
        store,
        requestCancelTask: async (taskId) => {
          if (!harnessRef) return 'not_found'
          return harnessRef.abortTask(Number(taskId) as TaskId, BACKGROUND_CONTEXT)
        },
        onTaskUpdated: (task, anchor) => {
          taskUpdates.push({ task, anchor })
        },
        onCompletedReport: ({ task, reportText }) => {
          reports.push({ taskId: task.id, text: reportText })
        },
      }),
    )

    const storage = new MemoryStorage()
    const harness = await Harness.open(storage, { models, registry }, BACKGROUND_CONTEXT)
    harnessRef = harness

    try {
      const rootConv = await harness.root(BACKGROUND_CONTEXT, {
        agent: { model: { provider: 'test-llm', modelId: 'test-model' } },
      })

      const sub = await rootConv.submit(
        { type: 'input', content: '帮我后台整理本周开源多模态模型进展' },
        BACKGROUND_CONTEXT,
      )
      const settled = await sub.wait(BACKGROUND_CONTEXT)
      expect(settled.status).toBe('done')

      // Wait for the background task itself to settle
      const createdTask = store.list(5)[0]
      expect(createdTask).toBeDefined()
      const taskReceipt = await harness.waitForTask(
        Number(createdTask!.id) as TaskId,
        BACKGROUND_CONTEXT,
      )
      expect(taskReceipt.state.outcome.status).toBe('completed')

      const finalTask = store.get(createdTask!.id)!
      expect(finalTask.status).toBe('completed')
      expect(finalTask.resultText).toContain('Ling-3.3-flash')
      expect(finalTask.progress.some((p) => p.text.includes('已定位 4 篇官方发布公告'))).toBe(true)
      // Sub-conversation murmur did NOT leak into primary chat murmurs
      expect(primaryMurmurs).toHaveLength(0)
      expect(reports).toHaveLength(1)
      expect(taskUpdates.some((u) => u.anchor?.kind === 'task')).toBe(true)

      // Primary conversation history projects user + task anchor + bot reply + completion report
      const page = await loadSimpleHistoryPage(rootConv, { limit: 20 })
      const taskAnchorMsg = page.messages.find((m) => m.kind === 'task')
      expect(taskAnchorMsg).toBeDefined()
      expect(taskAnchorMsg?.taskId).toBe(createdTask!.id)
      expect(page.messages.some((m) => m.content.includes('Ling-3.3-flash'))).toBe(true)
    } finally {
      await harness.close(BACKGROUND_CONTEXT)
    }
  })

  it('cancels a running background task cleanly via harness.abortTask and marks store status cancelled', async () => {
    const store = new InMemoryBackgroundTaskStore()
    const faux = fauxProvider({
      provider: 'test-llm',
      models: [{ id: 'test-model', name: 'Test Model' }],
      tokensPerSecond: 10_000,
    })

    let started = false
    let releaseSub!: () => void
    const subPaused = new Promise<void>((resolve) => {
      releaseSub = resolve
    })

    const routeCancelResponse = (context: { messages: ReadonlyArray<{ content: unknown }> }) => {
      const texts = context.messages
        .map((m) =>
          typeof m.content === 'string'
            ? m.content
            : Array.isArray(m.content)
              ? m.content
                  .map((c) => ('text' in c && typeof c.text === 'string' ? c.text : ''))
                  .join('')
              : '',
        )
        .join('\n')
      if (texts.includes('[后台任务：')) {
        return fauxAssistantMessage([fauxToolCall('slow_wait', {})], { stopReason: 'toolUse' })
      }
      if (!started) {
        started = true
        return fauxAssistantMessage(
          [
            fauxToolCall('background_task_start', {
              title: '长时间蹲守任务',
              prompt: '持续等待新内容上线。',
            }),
          ],
          { stopReason: 'toolUse' },
        )
      }
      return fauxAssistantMessage('已挂到后台蹲守。')
    }

    faux.setResponses(Array.from({ length: 8 }, () => routeCancelResponse))

    const models = createModels()
    models.setProvider(faux.provider)
    const registry = createRegistry()

    let subToolEntered!: () => void
    const subToolRunning = new Promise<void>((resolve) => {
      subToolEntered = resolve
    })

    registry.install({
      name: 'test-slow',
      tools: [
        {
          name: 'slow_wait',
          description: 'Wait until aborted',
          parameters: { type: 'object', properties: {} },
          execute: async (_args, _api, context) => {
            subToolEntered()
            await new Promise<void>((resolve) => {
              const onAbort = () => resolve()
              if (context.abortSignal?.aborted) return resolve()
              context.abortSignal?.addEventListener('abort', onAbort, { once: true })
              void subPaused.then(() => resolve())
            })
            return { output: [{ type: 'text', text: 'done' }] }
          },
        },
      ],
    })

    registry.install(createAgoraBackgroundTaskExtension({ store }))

    const harness = await Harness.open(
      new MemoryStorage(),
      { models, registry },
      BACKGROUND_CONTEXT,
    )
    try {
      const rootConv = await harness.root(BACKGROUND_CONTEXT, {
        agent: { model: { provider: 'test-llm', modelId: 'test-model' } },
      })
      const sub = await rootConv.submit(
        { type: 'input', content: '帮我后台蹲守' },
        BACKGROUND_CONTEXT,
      )
      await sub.wait(BACKGROUND_CONTEXT)
      await subToolRunning

      const active = store.listActive()
      expect(active).toHaveLength(1)

      // Ordinary primary conv.abort() must NOT cancel the background task
      await rootConv.abort(BACKGROUND_CONTEXT)
      expect(store.get(active[0]!.id)?.status).toBe('running')

      // Explicit abortTask cancels the background task and cascades to its sub-conversation
      await harness.abortTask(Number(active[0]!.id) as TaskId, BACKGROUND_CONTEXT)
      const receipt = await harness.waitForTask(Number(active[0]!.id) as TaskId, BACKGROUND_CONTEXT)
      expect(receipt.state.outcome.status).toBe('aborted')
      expect(store.get(active[0]!.id)?.status).toBe('cancelled')
      expect(store.listActive()).toHaveLength(0)
    } finally {
      releaseSub()
      await harness.close(BACKGROUND_CONTEXT)
    }
  })

  it('enforces SqliteBackgroundTaskStore persistence, sub-conversation mapping, and active limit', () => {
    const sqlStorage = createMockSqlStorage()
    const store = new SqliteBackgroundTaskStore(sqlStorage)
    const now = Date.now()

    for (let i = 1; i <= MAX_ACTIVE_BACKGROUND_TASKS; i += 1) {
      store.upsert({
        id: String(i),
        title: `任务 ${i}`,
        prompt: `执行第 ${i} 个任务`,
        status: 'running',
        progress: [{ text: '启动中', at: now }],
        publishedPosts: [],
        createdAt: now + i,
        startedAt: now + i,
        updatedAt: now + i,
      })
    }

    store.bindSubConversation('conv_sub_1', '1')
    expect(store.resolveTaskBySubConversation('conv_sub_1')).toBe('1')

    const updated = store.appendProgress('1', '抓取完成', now + 5000)
    expect(updated?.progress).toHaveLength(2)

    store.addPublishedPost('1', { postId: 'post_123', title: '日报速递', channel: 'tech' })
    expect(store.get('1')?.publishedPosts).toEqual([
      { postId: 'post_123', title: '日报速递', channel: 'tech' },
    ])

    expect(store.listActive()).toHaveLength(MAX_ACTIVE_BACKGROUND_TASKS)

    const collected = store.collectForHistory(
      [{ id: 'e1', role: 'bot', kind: 'task', taskId: '1', content: '任务 1', createdAt: now }],
      true,
    )
    expect(collected).toHaveLength(MAX_ACTIVE_BACKGROUND_TASKS)
  })

  it('projects kind=task messages cleanly in buildChatTimeline without disrupting streaming', () => {
    const now = Date.now()
    const timeline = buildChatTimeline(
      [
        { id: 'u1', role: 'user', content: '帮我后台整理', createdAt: now },
        {
          id: 't1',
          role: 'bot',
          kind: 'task',
          taskId: '42',
          content: '整理多模态模型',
          createdAt: now + 100,
        },
        { id: 'b1', role: 'bot', content: '已放到后台处理。', createdAt: now + 200 },
      ],
      false,
    )

    expect(timeline.items.map((i) => i.kind)).toEqual(['user', 'task', 'bot'])
    const taskItem = timeline.items[1]
    expect(taskItem?.kind === 'task' ? taskItem.taskId : undefined).toBe('42')
  })
})
