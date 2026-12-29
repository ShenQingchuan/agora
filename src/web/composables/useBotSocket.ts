import type { ServerWsMessage } from '../../core/actor/protocol'
import type { BotListItemDTO } from '../../core/db/types'
import type { BotChatMessage } from '../utils/format'
import { useQueryCache } from '@pinia/colada'
import { ref } from 'vue'
import { i18n } from '../i18n'
import { getAuthToken, isNativeApp, resolveWsUrl } from '../utils/runtime'
import { openPersonalSettings } from './useModelsDev'
import { pushToast } from './useToast'

const liveChats = ref<Record<string, BotChatMessage[]>>({})
const loadedChatHistory = ref<Record<string, boolean>>({})
export const streamingBots = ref<Record<string, boolean>>({})

const activeSockets = new Map<string, WebSocket>()
const activeStreamingMsgId = new Map<string, string>()

function buildWsUrl(botId: string): string {
  const params = new URLSearchParams({ conv: 'primary' })
  if (isNativeApp()) {
    const token = getAuthToken()
    if (token) {
      params.set('token', token)
    }
  }
  return resolveWsUrl(`/ws/bots/${encodeURIComponent(botId)}?${params.toString()}`)
}

function handleServerWsMessage(
  botId: string,
  msg: ServerWsMessage,
  queryCache: ReturnType<typeof useQueryCache>,
) {
  if (msg.type === 'chat.history_page') {
    const initialMessages =
      msg.running && msg.streamingMessage ? [...msg.messages, msg.streamingMessage] : msg.messages
    liveChats.value = {
      ...liveChats.value,
      [botId]: initialMessages,
    }
    loadedChatHistory.value = {
      ...loadedChatHistory.value,
      [botId]: true,
    }
    streamingBots.value = {
      ...streamingBots.value,
      [botId]: Boolean(msg.running),
    }
    if (msg.running && msg.streamingMessage) {
      activeStreamingMsgId.set(botId, msg.streamingMessage.id)
    } else {
      activeStreamingMsgId.delete(botId)
    }
    return
  }

  if (msg.type === 'message.murmur') {
    streamingBots.value = { ...streamingBots.value, [botId]: true }
    const list = liveChats.value[botId] ?? []
    const murmurItem: BotChatMessage = {
      id: msg.messageId,
      role: 'bot',
      content: msg.content,
      createdAt: msg.createdAt,
      kind: 'murmur',
    }
    const currentId = activeStreamingMsgId.get(botId)
    const streamIdx = currentId ? list.findIndex((m) => m.id === currentId) : -1
    if (streamIdx >= 0) {
      const nextList = [...list]
      nextList.splice(streamIdx, 0, murmurItem)
      liveChats.value = { ...liveChats.value, [botId]: nextList }
    } else {
      liveChats.value = {
        ...liveChats.value,
        [botId]: [...list, murmurItem],
      }
    }
    return
  }

  if (msg.type === 'message.delta') {
    streamingBots.value = { ...streamingBots.value, [botId]: true }
    const list = liveChats.value[botId] ?? []
    const currentId = activeStreamingMsgId.get(botId) ?? msg.messageId
    activeStreamingMsgId.set(botId, currentId)
    const idx = list.findIndex((m) => m.id === currentId)
    if (idx >= 0) {
      const existingMsg = list[idx]!
      const nextList = [...list]
      nextList[idx] = { ...existingMsg, content: existingMsg.content + msg.delta }
      liveChats.value = { ...liveChats.value, [botId]: nextList }
    } else {
      liveChats.value = {
        ...liveChats.value,
        [botId]: [
          ...list,
          { id: currentId, role: 'bot', content: msg.delta, createdAt: Date.now() },
        ],
      }
    }
    return
  }

  if (msg.type === 'message.done') {
    const list = liveChats.value[botId] ?? []
    const isProactiveScheduleReport = msg.messageId.startsWith('schedule:')
    if (isProactiveScheduleReport) {
      if (msg.content && !list.some((m) => m.id === msg.messageId)) {
        liveChats.value = {
          ...liveChats.value,
          [botId]: [
            ...list,
            { id: msg.messageId, role: 'bot', content: msg.content, createdAt: msg.createdAt },
          ],
        }
      }
      void queryCache.invalidateQueries({ key: ['bots', 'mine'] })
      void queryCache.invalidateQueries({ key: ['bot-detail', botId] })
      return
    }

    streamingBots.value = { ...streamingBots.value, [botId]: false }
    const currentId = activeStreamingMsgId.get(botId)
    activeStreamingMsgId.delete(botId)
    const idx = currentId ? list.findIndex((m) => m.id === currentId) : -1
    if (idx >= 0) {
      const nextList = [...list]
      nextList[idx] = {
        id: msg.messageId,
        role: 'bot',
        content: msg.content || list[idx]!.content,
        createdAt: msg.createdAt,
      }
      liveChats.value = { ...liveChats.value, [botId]: nextList }
    } else if (msg.content) {
      liveChats.value = {
        ...liveChats.value,
        [botId]: [
          ...list,
          { id: msg.messageId, role: 'bot', content: msg.content, createdAt: msg.createdAt },
        ],
      }
    }
    void queryCache.invalidateQueries({ key: ['bots', 'mine'] })
    void queryCache.invalidateQueries({ key: ['bot-detail', botId] })
    return
  }

  if (msg.type === 'bot.state_changed') {
    void queryCache.invalidateQueries({ key: ['bot-detail', msg.botId] })
    void queryCache.invalidateQueries({ key: ['bots', 'mine'] })
    return
  }

  if (msg.type === 'feed.post_published') {
    void queryCache.invalidateQueries({ key: ['feed'] })
    void queryCache.invalidateQueries({ key: ['bookmarks'] })
    void queryCache.invalidateQueries({ key: ['topics', 'trending'] })
    void queryCache.invalidateQueries({ key: ['bot-detail', msg.botId] })
    return
  }

  if (msg.type === 'chat.compacted') {
    const { t } = i18n.global
    pushToast({ message: t('toast.compacted'), tone: 'success' })
    return
  }

  if (msg.type === 'error') {
    streamingBots.value = { ...streamingBots.value, [botId]: false }
    const pendingId = activeStreamingMsgId.get(botId)
    activeStreamingMsgId.delete(botId)
    if (pendingId) {
      const list = liveChats.value[botId] ?? []
      liveChats.value = {
        ...liveChats.value,
        [botId]: list.filter((m) => !(m.id === pendingId && !m.content.trim())),
      }
    }
    const { t } = i18n.global
    if (msg.code === 'MISSING_MODEL_CONFIG') {
      pushToast({
        message: t('toast.missingModelConfig'),
        tone: 'warning',
        action: {
          label: t('toast.openSettings'),
          onClick: () => openPersonalSettings(),
        },
      })
    } else {
      pushToast({
        message: msg.message || t('toast.chatError'),
        tone: 'error',
      })
    }
  }
}

export function useBotSocket() {
  const queryCache = useQueryCache()

  function getBotChat(botId: string): BotChatMessage[] {
    return liveChats.value[botId] ?? []
  }

  function isBotStreaming(botId: string): boolean {
    return Boolean(streamingBots.value[botId])
  }

  function isBotHistoryLoading(botId: string): boolean {
    return !loadedChatHistory.value[botId] && (liveChats.value[botId]?.length ?? 0) === 0
  }

  function connectBotSocket(botId: string): WebSocket | null {
    if (typeof window === 'undefined' || !botId) return null
    const existing = activeSockets.get(botId)
    if (
      existing &&
      (existing.readyState === WebSocket.OPEN || existing.readyState === WebSocket.CONNECTING)
    ) {
      return existing
    }

    try {
      const ws = new WebSocket(buildWsUrl(botId))
      activeSockets.set(botId, ws)

      ws.addEventListener('open', () => {
        ws.send(JSON.stringify({ type: 'chat.history', conversationId: 'primary', limit: 50 }))
      })

      ws.addEventListener('message', (event) => {
        let msg: ServerWsMessage
        try {
          msg = JSON.parse(String(event.data)) as ServerWsMessage
        } catch {
          return
        }
        handleServerWsMessage(botId, msg, queryCache)
      })

      ws.addEventListener('close', () => {
        if (activeSockets.get(botId) === ws) {
          activeSockets.delete(botId)
        }
        streamingBots.value = { ...streamingBots.value, [botId]: false }
      })

      return ws
    } catch {
      return null
    }
  }

  function stopBotGeneration(botId: string) {
    const ws = activeSockets.get(botId)
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'chat.stop', conversationId: 'primary' }))
    }
    streamingBots.value = { ...streamingBots.value, [botId]: false }
  }

  function sendBotMessage(bot: BotListItemDTO, text: string, quotePostId?: string) {
    const trimmed = text.trim()
    const compactMatch = /^\/compact(?:\s+([\s\S]+))?$/i.exec(trimmed)
    if (compactMatch) {
      const instructions = compactMatch[1]?.trim()
      const sendCompact = (socket: WebSocket) => {
        const { t } = i18n.global
        pushToast({ message: t('toast.compacting'), tone: 'info' })
        socket.send(
          JSON.stringify({
            type: 'chat.compact',
            conversationId: 'primary',
            ...(instructions ? { instructions } : {}),
          }),
        )
      }
      const ws = activeSockets.get(bot.id) ?? connectBotSocket(bot.id)
      if (!ws) return
      if (ws.readyState === WebSocket.OPEN) {
        sendCompact(ws)
      } else if (ws.readyState === WebSocket.CONNECTING) {
        ws.addEventListener('open', () => sendCompact(ws), { once: true })
      }
      return
    }

    const now = Date.now()
    const existing = liveChats.value[bot.id] ?? []
    const userMsg: BotChatMessage = {
      id: `chat-u-${now}`,
      role: 'user',
      content: text,
      createdAt: now,
    }

    const sendPayload = (socket: WebSocket) => {
      const pendingId = `stream-${now}`
      activeStreamingMsgId.set(bot.id, pendingId)
      streamingBots.value = { ...streamingBots.value, [bot.id]: true }
      liveChats.value = {
        ...liveChats.value,
        [bot.id]: [
          ...existing,
          userMsg,
          { id: pendingId, role: 'bot', content: '', createdAt: now + 1 },
        ],
      }
      socket.send(
        JSON.stringify({
          type: 'chat.send',
          conversationId: 'primary',
          requestId: `req-${crypto.randomUUID()}`,
          text,
          ...(quotePostId ? { quotePostId } : {}),
        }),
      )
    }

    const ws = activeSockets.get(bot.id) ?? connectBotSocket(bot.id)
    if (!ws) return

    if (ws.readyState === WebSocket.OPEN) {
      sendPayload(ws)
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener('open', () => sendPayload(ws), { once: true })
    }
  }

  return {
    getBotChat,
    isBotStreaming,
    isBotHistoryLoading,
    connectBotSocket,
    stopBotGeneration,
    sendBotMessage,
  }
}
