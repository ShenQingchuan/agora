import type { Harness, ModelRef } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry } from '@earendil-works/pi-durable'
import { computeNextCronRun, formatTimeInZone, type ServerWsMessage } from '../../core/actor'
import { AgoraRepository } from '../../core/db/repositories'
import { createD1Executor } from '../d1-executor'
import { extractAssistantEntryTextAndError, ScheduleReportEntry } from './history'
import type { BotActorEnv } from './types'

const TRANSIENT_MODEL_ERROR_RE = /tls|handshake|eof|connection|timeout|network|reset|502|503|429/i

async function postScheduleReportToPrimaryChat(params: {
  harness: Harness
  repo: AgoraRepository
  botId: string
  scheduleId: string
  title: string
  runKey: string
  status: 'ok' | 'error'
  text: string
  createdAt: number
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
}): Promise<void> {
  const { harness, repo, botId, scheduleId, title, runKey, status, createdAt, broadcast } = params
  const reportText = params.text.trim()
  if (!reportText) return

  let messageId = `schedule:${runKey}`
  try {
    const rootConv = await harness.root(BACKGROUND_CONTEXT)
    const writeSub = await rootConv.submit(
      {
        type: 'write',
        requestId: `schedule-report:${runKey}`,
        entry: {
          kind: ScheduleReportEntry.kind,
          data: {
            scheduleId,
            title,
            status,
            text: reportText,
            createdAt,
          },
        },
      },
      BACKGROUND_CONTEXT,
    )
    const settled = await writeSub.wait(BACKGROUND_CONTEXT)
    if (settled.status === 'done' && settled.entry !== undefined) {
      messageId = `schedule:${String(settled.entry)}`
    }
  } catch {
    // Still surface preview & live notification even if passive transcript write fails
  }

  await repo.updateBotLastChat(botId, reportText.replace(/\s+/g, ' ').slice(0, 120), createdAt)
  broadcast(
    {
      type: 'message.done',
      conversationId: 'primary',
      messageId,
      content: reportText,
      createdAt,
    },
    'primary',
  )
}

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

    const finalizeRun = async (status: 'ok' | 'error', reportText: string) => {
      const completedAt = Date.now()
      const cleanText = reportText.trim() || '已完成定时任务执行。'
      await repo.advanceScheduleRun(botId, sch.id, {
        nextRunAt,
        lastRunAt: completedAt,
        lastStatus: status,
        lastSummary: cleanText.slice(0, 200),
      })
      await postScheduleReportToPrimaryChat({
        harness,
        repo,
        botId,
        scheduleId: sch.id,
        title: sch.title,
        runKey,
        status,
        text: cleanText,
        createdAt: completedAt,
        broadcast,
      })
      broadcast({ type: 'bot.state_changed', botId })
    }

    if (!hasConfiguredProvider || !defaultModel) {
      await finalizeRun(
        'error',
        `定时任务「${sch.title}」未能执行：未配置可用的模型 API Key，请前往「个人设置」完成配置。`,
      )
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
          ? '投递要求：本定时任务面向公开资讯流（feed），符合发帖条件时请调用 feed_publish_post 工具正式发布帖子；最后请用 1-3 句自然简洁的话向用户汇报本次执行结果（这条汇报会直接发送到你与用户的私聊窗口中）。'
          : '投递要求：本定时任务为私密巡逻简报（private），无需公开发帖，请直接输出简洁结论向用户汇报（会直接发送到你与用户的私聊窗口中）。'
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
        await finalizeRun('error', `定时任务「${sch.title}」未完成（${reason}${detail}）`)
        continue
      }

      let reportText = `定时任务「${sch.title}」已完成。`
      if (settled.answer) {
        const entry = await schedConv.commit(
          (tx) => tx.entry(AssistantEntry, settled.answer),
          BACKGROUND_CONTEXT,
        )
        const { text, errorMessage } = extractAssistantEntryTextAndError(entry)
        if (!text && errorMessage) {
          await finalizeRun('error', `定时任务「${sch.title}」执行出错：${errorMessage}`)
          continue
        }
        if (text) reportText = text
      }

      await finalizeRun('ok', reportText)
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err)
      await finalizeRun('error', `定时任务「${sch.title}」执行异常：${msg}`)
    }
  }
}
