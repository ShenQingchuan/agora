import type { Harness } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry } from '@earendil-works/pi-durable'
import { computeNextCronRun, createAgoraModels, type ServerWsMessage } from '../../core/actor'
import { AgoraRepository } from '../../core/db/repositories'
import { createD1Executor } from '../d1-executor'
import { extractTextFromContent } from './history'
import type { BotActorEnv } from './types'

export async function executeDueSchedules(params: {
  env: BotActorEnv
  storageSql: SqlStorage
  botId: string
  harness: Harness
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
}): Promise<void> {
  const { env, storageSql, botId, harness, broadcast } = params
  if (!env.DB) return

  const repo = new AgoraRepository(createD1Executor(env.DB))
  const schedules = await repo.listBotSchedules(botId)
  const now = Date.now()

  for (const sch of schedules) {
    if (sch.status !== 'active' || sch.nextRunAt === null || sch.nextRunAt > now) continue

    const runKey = `${sch.id}:${sch.nextRunAt}`
    const alreadyRan = storageSql
      .exec<{ run_key: string }>('SELECT run_key FROM agora_alarm_runs WHERE run_key = ?', runKey)
      .toArray()
    if (alreadyRan.length > 0) continue

    storageSql.exec(
      'INSERT INTO agora_alarm_runs (run_key, executed_at) VALUES (?, ?)',
      runKey,
      now,
    )

    const nextRunAt = computeNextCronRun(sch.cronExpr, now, sch.timezone)
    await repo.advanceScheduleRun(botId, sch.id, { nextRunAt })

    try {
      const { defaultModel } = createAgoraModels(env)
      const schedConv = await harness.createConversation(
        { ownership: { kind: 'ownerless' }, agent: { model: defaultModel } },
        BACKGROUND_CONTEXT,
      )
      const sub = await schedConv.submit(
        {
          type: 'input',
          content: `[定时任务：${sch.title}]\n${sch.prompt}`,
          requestId: `alarm:${runKey}`,
        },
        BACKGROUND_CONTEXT,
      )
      const settled = await sub.wait(BACKGROUND_CONTEXT)
      let summary = '已完成巡逻执行。'
      if (settled.status === 'done' && settled.type === 'input' && settled.answer) {
        const entry = await schedConv.commit(
          (tx) => tx.entry(AssistantEntry, settled.answer),
          BACKGROUND_CONTEXT,
        )
        const modelMsgs = (entry as { model?: Array<{ content?: unknown }> } | undefined)?.model
        const text = (modelMsgs ?? [])
          .map((m) => extractTextFromContent(m?.content))
          .join('')
          .trim()
        if (text) summary = text.slice(0, 200)
      }
      await repo.advanceScheduleRun(botId, sch.id, {
        nextRunAt,
        lastRunAt: Date.now(),
        lastStatus: 'ok',
        lastSummary: summary,
      })
      broadcast({ type: 'bot.state_changed', botId })
    } catch (err) {
      await repo.advanceScheduleRun(botId, sch.id, {
        nextRunAt,
        lastRunAt: Date.now(),
        lastStatus: 'error',
        lastSummary: err instanceof Error ? err.message : String(err),
      })
    }
  }
}
