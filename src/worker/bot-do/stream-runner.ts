import type { JsonValue } from '@earendil-works/chord/json'
import type { Conversation, Harness, Wake } from '@earendil-works/pi-durable'
import { BACKGROUND_CONTEXT } from '@earendil-works/chord/context'
import { AssistantEntry } from '@earendil-works/pi-durable'
import type { ChatImageRefDTO, ServerWsMessage } from '../../core/actor'
import { AgoraRepository } from '../../core/db/repositories'
import {
  buildChatImageUrl,
  buildChatUserInputContent,
  isSafeChatImageId,
  MAX_CHAT_IMAGES_PER_MESSAGE,
} from '../../core/media/chat-resources'
import { EpisodesStore } from '../../core/memory/episodes-store'
import { createD1Executor } from '../d1-executor'
import {
  ChatUserMessageEntry,
  extractAssistantEntryTextAndError,
  extractTextFromContent,
  hasMurmurToolCall,
  type ChatUserMessageEntryData,
} from './history'
import { OWNER_USER_ID, type BotActorEnv } from './types'

export interface PreparedChatUserSubmission {
  content: ReturnType<typeof buildChatUserInputContent>
  entry: {
    kind: typeof ChatUserMessageEntry.kind
    data: ChatUserMessageEntryData
  }
  requestId: string
  clientMessageId?: string
  text: string
  images?: ChatImageRefDTO[]
  createdAt: number
  userPromptSummary: string
}

/**
 * Prepares a durable user submission keeping only lightweight `agora-chat-image:<id>`
 * references (never raw base64) in `pi-durable` entries and deduping by `clientMessageId`.
 */
export function prepareChatUserSubmission(params: {
  botId?: string
  text: string
  images?: readonly ChatImageRefDTO[]
  clientMessageId?: string
  requestId: string
  createdAt?: number
}): PreparedChatUserSubmission {
  const createdAt = params.createdAt ?? Date.now()
  const cleanText = params.text.trim()
  const safeImages = (params.images ?? [])
    .filter((img) => isSafeChatImageId(img.id))
    .slice(0, MAX_CHAT_IMAGES_PER_MESSAGE)
    .map((img) => ({
      ...img,
      url: params.botId ? buildChatImageUrl(params.botId, img.id) : img.url,
    }))
  const images = safeImages.length > 0 ? safeImages : undefined
  const clientMessageId = params.clientMessageId?.trim() || undefined
  const requestId = clientMessageId || params.requestId

  const data: ChatUserMessageEntryData = {
    text: cleanText,
    createdAt,
  }
  if (images) {
    data.images = images as unknown as JsonValue
  }
  if (clientMessageId) {
    data.clientMessageId = clientMessageId
  }

  return {
    content: buildChatUserInputContent(cleanText, images),
    entry: {
      kind: ChatUserMessageEntry.kind,
      data,
    },
    requestId,
    clientMessageId,
    text: cleanText,
    images,
    createdAt,
    userPromptSummary: cleanText || (images ? `[图片 ×${images.length}]` : ''),
  }
}

export interface SubmissionStreamParams {
  env: BotActorEnv
  botId: string
  conversationId: string
  pendingMessageId: string
  clientMessageId?: string
  harness: Harness
  conv: Conversation
  submission: Awaited<ReturnType<Conversation['submit']>>
  userPromptSummary: string
  onPartialText: (text: string) => void
  onFinally: () => void
  broadcast: (msg: ServerWsMessage, conversationId?: string) => void
  armAlarm: (wake?: Wake) => Promise<void>
}

export async function runSubmissionStream(params: SubmissionStreamParams): Promise<void> {
  const {
    env,
    botId,
    conversationId,
    pendingMessageId,
    harness,
    conv,
    submission,
    userPromptSummary,
    onPartialText,
    onFinally,
    broadcast,
    armAlarm,
  } = params

  const watch = await conv.watch(BACKGROUND_CONTEXT)
  let streamedLen = 0

  watch.start(async (call) => {
    if (call.kind !== 'value') return
    const live = call.value.docs['pi.live'] as
      | { generation?: { partial?: { content?: unknown } } }
      | undefined
    const partialContent = live?.generation?.partial?.content
    if (hasMurmurToolCall(partialContent)) return
    const partialText = extractTextFromContent(partialContent)
    if (partialText.length < streamedLen) {
      streamedLen = 0
      onPartialText('')
    }
    if (partialText.length > streamedLen) {
      const delta = partialText.slice(streamedLen)
      streamedLen = partialText.length
      onPartialText(partialText)
      broadcast(
        {
          type: 'message.delta',
          conversationId,
          messageId: pendingMessageId,
          delta,
        },
        conversationId,
      )
    }
  })

  try {
    let settled = await submission.wait(BACKGROUND_CONTEXT)
    let continueAttempts = 0
    while (
      settled.status === 'unanswered' &&
      settled.reason === 'model_error' &&
      continueAttempts < 3 &&
      /tls|handshake|eof|connection|timeout|network|reset|502|503|429/i.test(
        String(settled.detail ?? ''),
      )
    ) {
      continueAttempts++
      await new Promise((r) => setTimeout(r, 700 * continueAttempts))
      const retrySub = await conv.submit({ type: 'continue' }, BACKGROUND_CONTEXT)
      settled = await retrySub.wait(BACKGROUND_CONTEXT)
    }

    let finalText = ''
    let modelError = ''
    let answerId = pendingMessageId
    let answerEntryNum = Date.now()
    if (settled.status === 'done' && settled.answer) {
      answerId = String(settled.answer)
      const parsedNum = Number(settled.answer)
      if (Number.isFinite(parsedNum) && parsedNum > 0) answerEntryNum = parsedNum
      const answerEntry = await conv.commit(
        (tx) => tx.entry(AssistantEntry, settled.answer),
        BACKGROUND_CONTEXT,
      )
      const extracted = extractAssistantEntryTextAndError(answerEntry)
      finalText = extracted.text
      modelError = extracted.errorMessage
    } else if (settled.status !== 'done') {
      const detail = 'detail' in settled && settled.detail ? `：${settled.detail}` : ''
      modelError = `生成未完成（${settled.status}${detail}）`
    }

    if (!finalText && modelError) {
      broadcast(
        {
          type: 'error',
          code: 'MODEL_ERROR',
          message: modelError,
          conversationId,
        },
        conversationId,
      )
      return
    }

    if (finalText.length > streamedLen) {
      broadcast(
        {
          type: 'message.delta',
          conversationId,
          messageId: answerId,
          delta: finalText.slice(streamedLen),
        },
        conversationId,
      )
    }

    const now = Date.now()
    broadcast(
      {
        type: 'message.done',
        conversationId,
        messageId: answerId,
        ...(params.clientMessageId ? { clientMessageId: params.clientMessageId } : {}),
        content: finalText,
        createdAt: now,
      },
      conversationId,
    )

    if (env.DB && finalText) {
      const sql = createD1Executor(env.DB)
      const repo = new AgoraRepository(sql)
      await repo.updateBotLastChat(botId, finalText, now)

      if (userPromptSummary) {
        const episodes = new EpisodesStore(sql)
        await episodes.recordEpisode({
          botId,
          userId: OWNER_USER_ID,
          conversationId,
          firstEntryId: answerEntryNum,
          answerEntryId: answerEntryNum,
          topics: [userPromptSummary.slice(0, 30)],
          summary: `${userPromptSummary.slice(0, 25)}：${finalText.slice(0, 32)}`.slice(0, 60),
        })
      }
    }
  } catch (err) {
    broadcast(
      {
        type: 'error',
        code: 'CHAT_FAILED',
        message: err instanceof Error ? err.message : String(err),
        conversationId,
      },
      conversationId,
    )
  } finally {
    onFinally()
    await watch.stop()
    await armAlarm(harness.wake())
  }
}
