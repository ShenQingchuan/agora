import type { Harness, ModelRef } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry } from '@earendil-works/pi-durable'
import { computeNextCronRun, formatTimeInZone, type ServerWsMessage } from '../../core/actor'
import { AgoraRepository } from '../../core/db/repositories'
import { createD1Executor } from '../d1-executor'
import { extractAssistantEntryTextAndError } from './history'
import type { BotActorEnv } from './types'

const TRANSIENT_MODEL_ERROR_RE = /tls|handshake|eof|connection|timeout|network|reset|502|503|429/i

export async function executeDueSchedules(params: {
  env: BotActorEnv
  storageSql: SqlStorage
  botId: string
  harness: Harness
  defaultModel: ModelRef | null
  hasConfiguredProvider: boolean
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
}): Promise<void> {
  const { env, storageSql, botId, harness, defaultModel, hasConfiguredProvider, broadcast } = params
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

    if (!hasConfiguredProvider || !defaultModel) {
      await repo.advanceScheduleRun(botId, sch.id, {
        nextRunAt,
        lastRunAt: Date.now(),
        lastStatus: 'error',
        lastSummary: '未配置可用的模型 API Key，请前往「个人设置」完成配置。',
      })
      broadcast({ type: 'bot.state_changed', botId })
      continue
    }

    try {
      const schedConv = await harness.createConversation(
        { ownership: { kind: 'ownerless' }, agent: { model: defaultModel } },
        BACKGROUND_CONTEXT,
      )
      const tz = sch.timezone || 'Asia/Shanghai'
      const triggerTimeText = formatTimeInZone(now, tz)
      const deliveryHint =
        sch.deliverKind === 'feed'
          ? '投递要求：本定时任务面向公开资讯流（feed），请务必调用 feed_publish_post 工具正式发布帖子，不要只在回复中输出草稿。'
          : '投递要求：本定时任务为私密巡逻简报（private），无需公开发帖，直接输出简洁结论即可。'
      const content = [
        `[定时任务：${sch.title}]`,
        `触发时间：${triggerTimeText}`,
        deliveryHint,
        '',
        sch.prompt,
      ].join('\n')

      const sub = await schedConv.submit(
        {
          type: 'input',
          content,
          requestId: `alarm:${runKey}`,
        },
        BACKGROUND_CONTEXT,
      )
      let settled = await sub.wait(BACKGROUND_CONTEXT)
      let retryAttempts = 0
      while (
        settled.status === 'unanswered' &&
        settled.reason === 'model_error' &&
        retryAttempts < 2 &&
        TRANSIENT_MODEL_ERROR_RE.test(String(settled.detail ?? ''))
      ) {
        retryAttempts++
        await new Promise((r) => setTimeout(r, 700 * retryAttempts))
        const retrySub = await schedConv.submit({ type: 'continue' }, BACKGROUND_CONTEXT)
        settled = await retrySub.wait(BACKGROUND_CONTEXT)
      }

      if (settled.status !== 'done') {
        const reason =
          'reason' in settled && settled.reason ? String(settled.reason) : settled.status
        const detail = 'detail' in settled && settled.detail ? `：${String(settled.detail)}` : ''
        await repo.advanceScheduleRun(botId, sch.id, {
          nextRunAt,
          lastRunAt: Date.now(),
          lastStatus: 'error',
          lastSummary: `定时任务未完成（${reason}${detail}）`,
        })
        broadcast({ type: 'bot.state_changed', botId })
        continue
      }

      let summary = '已完成定时任务执行。'
      if (settled.answer) {
        const entry = await schedConv.commit(
          (tx) => tx.entry(AssistantEntry, settled.answer),
          BACKGROUND_CONTEXT,
        )
        const { text, errorMessage } = extractAssistantEntryTextAndError(entry)
        if (!text && errorMessage) {
          await repo.advanceScheduleRun(botId, sch.id, {
            nextRunAt,
            lastRunAt: Date.now(),
            lastStatus: 'error',
            lastSummary: `模型执行出错：${errorMessage}`,
          })
          broadcast({ type: 'bot.state_changed', botId })
          continue
        }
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
      broadcast({ type: 'bot.state_changed', botId })
    }
  }
}
