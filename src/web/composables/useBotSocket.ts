import {
  type BackgroundTaskDTO,
  type ChatImageRefDTO,
  type ServerWsMessage,
} from '../../core/actor/protocol'
import type { BotListItemDTO } from '../../core/db/types'
import type { BotChatMessage } from '../utils/format'
import { useQueryCache } from '@pinia/colada'
import { ref } from 'vue'
import { i18n } from '../i18n'
import {
  createDisconnectGraceCoordinator,
  createPendingSubmissionTracker,
  getReconnectDelayMs,
  WS_HEARTBEAT_INTERVAL_MS,
  WS_HEARTBEAT_TIMEOUT_MS,
  type DisconnectGraceCoordinator,
  type PendingSubmission,
} from '../utils/conversationResilience'
import { getAuthToken, isNativeApp, resolveWsUrl } from '../utils/runtime'
import { openPersonalSettings } from './useModelsDev'
import { pushToast } from './useToast'

export interface SendBotMessageOptions {
  images?: ChatImageRefDTO[]
  clientMessageId?: string
  quotePostId?: string
  onFail?: (entry: PendingSubmission) => void
}

export interface BotHistoryMeta {
  hasMore: boolean
  nextBeforeEntryId?: string
  foldedOlderCount: number
  foldedOlderHasMore: boolean
  loadingMore: boolean
}

const DEFAULT_HISTORY_META: BotHistoryMeta = {
  hasMore: false,
  foldedOlderCount: 0,
  foldedOlderHasMore: false,
  loadingMore: false,
}

const liveChats = ref<Record<string, BotChatMessage[]>>({})
const botTasks = ref<Record<string, Record<string, BackgroundTaskDTO>>>({})
const loadedChatHistory = ref<Record<string, boolean>>({})
const liveSocketSynced = ref<Record<string, boolean>>({})
const chatHistoryMeta = ref<Record<string, BotHistoryMeta>>({})
export const streamingBots = ref<Record<string, boolean>>({})
export const connectionNotice = ref<Record<string, boolean>>({})
export const sendingBots = ref<Record<string, boolean>>({})
const failedSubmissions = ref<Record<string, PendingSubmission | undefined>>({})

export interface PrefetchedHistoryPage {
  messages: BotChatMessage[]
  tasks?: BackgroundTaskDTO[]
  hasMore: boolean
  nextBeforeEntryId?: string
  foldedOlderCount: number
  foldedOlderHasMore: boolean
}

function mergeBotTasks(botId: string, tasks: readonly BackgroundTaskDTO[] | undefined): void {
  if (!tasks || tasks.length === 0) return
  const nextMap: Record<string, BackgroundTaskDTO> = { ...botTasks.value[botId] }
  for (const task of tasks) {
    nextMap[task.id] = task
  }
  botTasks.value = {
    ...botTasks.value,
    [botId]: nextMap,
  }
}

export function hasLoadedBotHistory(botId: string): boolean {
  return Boolean(loadedChatHistory.value[botId])
}

export function hydratePrefetchedHistory(botId: string, page: PrefetchedHistoryPage): void {
  // Never overwrite a conversation already synced or streaming via live WebSocket
  if (liveSocketSynced.value[botId] || streamingBots.value[botId]) return
  liveChats.value = {
    ...liveChats.value,
    [botId]: page.messages,
  }
  mergeBotTasks(botId, page.tasks)
  loadedChatHistory.value = {
    ...loadedChatHistory.value,
    [botId]: true,
  }
  chatHistoryMeta.value = {
    ...chatHistoryMeta.value,
    [botId]: {
      hasMore: page.hasMore,
      nextBeforeEntryId: page.nextBeforeEntryId,
      foldedOlderCount: page.foldedOlderCount,
      foldedOlderHasMore: page.foldedOlderHasMore,
      loadingMore: false,
    },
  }
}

const activeSockets = new Map<string, WebSocket>()
const activeStreamingMsgId = new Map<string, string>()
const manualDisconnects = new Set<string>()
const reconnectAttempts = new Map<string, number>()
const reconnectTimers = new Map<string, ReturnType<typeof setTimeout>>()
const heartbeatTimers = new Map<
  string,
  { interval: ReturnType<typeof setInterval>; timeout?: ReturnType<typeof setTimeout> }
>()
const disconnectGraceByBot = new Map<string, DisconnectGraceCoordinator>()
const failCallbacks = new Map<string, (entry: PendingSubmission) => void>()

function getGraceCoordinator(botId: string): DisconnectGraceCoordinator {
  let coordinator = disconnectGraceByBot.get(botId)
  if (!coordinator) {
    coordinator = createDisconnectGraceCoordinator({
      onShowNotice: () => {
        connectionNotice.value = { ...connectionNotice.value, [botId]: true }
      },
      onClearNotice: () => {
        if (!connectionNotice.value[botId]) return
        connectionNotice.value = { ...connectionNotice.value, [botId]: false }
      },
    })
    disconnectGraceByBot.set(botId, coordinator)
  }
  return coordinator
}

function stopHeartbeat(botId: string): void {
  const entry = heartbeatTimers.get(botId)
  if (!entry) return
  clearInterval(entry.interval)
  if (entry.timeout !== undefined) clearTimeout(entry.timeout)
  heartbeatTimers.delete(botId)
}

function clearHeartbeatTimeout(botId: string): void {
  const entry = heartbeatTimers.get(botId)
  if (!entry || entry.timeout === undefined) return
  clearTimeout(entry.timeout)
  entry.timeout = undefined
}

function startHeartbeat(botId: string, ws: WebSocket): void {
  stopHeartbeat(botId)
  const state: {
    interval: ReturnType<typeof setInterval>
    timeout?: ReturnType<typeof setTimeout>
  } = {
    interval: setInterval(() => {
      if (activeSockets.get(botId) !== ws || ws.readyState !== WebSocket.OPEN) {
        stopHeartbeat(botId)
        return
      }
      try {
        ws.send(JSON.stringify({ type: 'ping', ts: Date.now() }))
      } catch {
        stopHeartbeat(botId)
        ws.close()
        return
      }
      if (state.timeout !== undefined) clearTimeout(state.timeout)
      state.timeout = setTimeout(() => {
        state.timeout = undefined
        if (activeSockets.get(botId) === ws && ws.readyState === WebSocket.OPEN) {
          ws.close(4000, 'Heartbeat timeout')
        }
      }, WS_HEARTBEAT_TIMEOUT_MS)
    }, WS_HEARTBEAT_INTERVAL_MS),
  }
  heartbeatTimers.set(botId, state)
}

function clearReconnectTimer(botId: string): void {
  const timer = reconnectTimers.get(botId)
  if (timer !== undefined) {
    clearTimeout(timer)
    reconnectTimers.delete(botId)
  }
}

function buildChatSendFrame(entry: PendingSubmission): string {
  return JSON.stringify({
    type: 'chat.send',
    conversationId: 'primary',
    requestId: entry.clientMessageId,
    clientMessageId: entry.clientMessageId,
    text: entry.text,
    ...(entry.images && entry.images.length > 0 ? { images: entry.images } : {}),
    ...(entry.quotePostId ? { quotePostId: entry.quotePostId } : {}),
  })
}

let socketConnector: ((botId: string) => WebSocket | null) | null = null

const submissionTracker = createPendingSubmissionTracker({
  onRetry: (entry) => {
    const ws = activeSockets.get(entry.botId) ?? socketConnector?.(entry.botId) ?? null
    if (!ws) return
    const payload = buildChatSendFrame(entry)
    if (ws.readyState === WebSocket.OPEN) {
      try {
        ws.send(payload)
      } catch {
        // Grace timer handles final failure if socket stays broken.
      }
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener(
        'open',
        () => {
          if (!submissionTracker.hasPending(entry.botId)) return
          try {
            ws.send(payload)
          } catch {
            // Grace timer handles final failure.
          }
        },
        { once: true },
      )
    }
  },
  onFail: (entry) => {
    const list = liveChats.value[entry.botId] ?? []
    liveChats.value = {
      ...liveChats.value,
      [entry.botId]: list.filter(
        (m) => m.id !== entry.optimisticUserMsgId && m.id !== entry.optimisticBotMsgId,
      ),
    }
    if (activeStreamingMsgId.get(entry.botId) === entry.optimisticBotMsgId) {
      activeStreamingMsgId.delete(entry.botId)
      streamingBots.value = { ...streamingBots.value, [entry.botId]: false }
    }
    failedSubmissions.value = { ...failedSubmissions.value, [entry.botId]: entry }
    const cb = failCallbacks.get(entry.clientMessageId)
    failCallbacks.delete(entry.clientMessageId)
    cb?.(entry)
    const { t } = i18n.global
    pushToast({ message: t('toast.chatError'), tone: 'error' })
  },
  onChange: () => {
    const next: Record<string, boolean> = {}
    for (const item of submissionTracker.getPending()) {
      next[item.botId] = true
    }
    sendingBots.value = next
  },
})

function buildPendingOptimisticMessages(botId: string): BotChatMessage[] {
  const pending = submissionTracker.getPending(botId)
  const msgs: BotChatMessage[] = []
  for (const entry of pending) {
    msgs.push({
      id: entry.optimisticUserMsgId,
      role: 'user',
      content: entry.text,
      clientMessageId: entry.clientMessageId,
      ...(entry.images && entry.images.length > 0
        ? { images: entry.images as ChatImageRefDTO[] }
        : {}),
      createdAt: entry.createdAt,
    })
  }
  return msgs
}

function handleServerWsMessage(
  botId: string,
  msg: ServerWsMessage,
  queryCache: ReturnType<typeof useQueryCache>,
) {
  if (msg.type === 'pong') {
    return
  }

  if (msg.type === 'user_message') {
    if (msg.clientMessageId) {
      submissionTracker.acknowledge(msg.clientMessageId)
      failCallbacks.delete(msg.clientMessageId)
    }
    const list = liveChats.value[botId] ?? []
    const existingIdx = list.findIndex(
      (m) =>
        m.id === msg.messageId ||
        (msg.clientMessageId && m.clientMessageId === msg.clientMessageId),
    )
    const canonical: BotChatMessage = {
      id: msg.messageId,
      role: 'user',
      content: msg.content,
      ...(msg.clientMessageId ? { clientMessageId: msg.clientMessageId } : {}),
      ...(msg.images && msg.images.length > 0 ? { images: msg.images } : {}),
      createdAt: msg.createdAt,
    }
    if (existingIdx >= 0) {
      const nextList = [...list]
      nextList[existingIdx] = canonical
      liveChats.value = { ...liveChats.value, [botId]: nextList }
    } else {
      liveChats.value = { ...liveChats.value, [botId]: [...list, canonical] }
    }
    return
  }

  if (msg.type === 'chat.history_page') {
    getGraceCoordinator(botId).recover()
    mergeBotTasks(botId, msg.tasks)
    if (msg.mode === 'prepend') {
      const existing = liveChats.value[botId] ?? []
      const existingIds = new Set(existing.map((m) => m.id))
      const older = msg.messages.filter((m) => !existingIds.has(m.id))
      liveChats.value = {
        ...liveChats.value,
        [botId]: [...older, ...existing],
      }
      chatHistoryMeta.value = {
        ...chatHistoryMeta.value,
        [botId]: {
          hasMore: msg.hasMore,
          nextBeforeEntryId: msg.nextBeforeEntryId,
          foldedOlderCount: 0,
          foldedOlderHasMore: false,
          loadingMore: false,
        },
      }
      return
    }

    const reconciled = submissionTracker.reconcileSnapshot(botId, msg.messages)
    for (const id of reconciled) failCallbacks.delete(id)

    const stillPending = buildPendingOptimisticMessages(botId)
    const baseMessages =
      msg.running && msg.streamingMessage ? [...msg.messages, msg.streamingMessage] : msg.messages
    const existingClientIds = new Set(
      baseMessages.map((m) => m.clientMessageId).filter((v): v is string => Boolean(v)),
    )
    const unmergedPending = stillPending.filter(
      (p) => !p.clientMessageId || !existingClientIds.has(p.clientMessageId),
    )
    const initialMessages =
      unmergedPending.length > 0 ? [...baseMessages, ...unmergedPending] : baseMessages
    liveChats.value = {
      ...liveChats.value,
      [botId]: initialMessages,
    }
    loadedChatHistory.value = {
      ...loadedChatHistory.value,
      [botId]: true,
    }
    liveSocketSynced.value = {
      ...liveSocketSynced.value,
      [botId]: true,
    }
    chatHistoryMeta.value = {
      ...chatHistoryMeta.value,
      [botId]: {
        hasMore: msg.hasMore,
        nextBeforeEntryId: msg.nextBeforeEntryId,
        foldedOlderCount: msg.foldedOlderCount ?? 0,
        foldedOlderHasMore: Boolean(msg.foldedOlderHasMore),
        loadingMore: false,
      },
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

  if (msg.type === 'task.updated') {
    mergeBotTasks(botId, [msg.task])
    if (msg.anchorMessage) {
      const list = liveChats.value[botId] ?? []
      const exists = list.some(
        (m) =>
          m.id === msg.anchorMessage!.id ||
          (m.kind === 'task' && m.taskId === msg.anchorMessage!.taskId),
      )
      if (!exists) {
        const currentId = activeStreamingMsgId.get(botId)
        const streamIdx = currentId ? list.findIndex((m) => m.id === currentId) : -1
        if (streamIdx >= 0) {
          const nextList = [...list]
          nextList.splice(streamIdx, 0, msg.anchorMessage)
          liveChats.value = { ...liveChats.value, [botId]: nextList }
        } else {
          liveChats.value = {
            ...liveChats.value,
            [botId]: [...list, msg.anchorMessage],
          }
        }
      }
    }
    return
  }

  if (msg.type === 'message.murmur') {
    const reconciled = submissionTracker.reconcileBotReply(botId)
    for (const id of reconciled) failCallbacks.delete(id)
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
    const reconciled = submissionTracker.reconcileBotReply(botId)
    for (const id of reconciled) failCallbacks.delete(id)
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
    const isProactiveReport =
      msg.messageId.startsWith('schedule:') || msg.messageId.startsWith('bg-report:')
    if (isProactiveReport) {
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
    if (msg.clientMessageId) {
      submissionTracker.acknowledge(msg.clientMessageId)
      failCallbacks.delete(msg.clientMessageId)
    }
    const reconciled = submissionTracker.reconcileBotReply(botId)
    for (const id of reconciled) failCallbacks.delete(id)
    const currentId = activeStreamingMsgId.get(botId)
    activeStreamingMsgId.delete(botId)
    const idx = currentId ? list.findIndex((m) => m.id === currentId) : -1
    if (idx >= 0) {
      const nextList = [...list]
      nextList[idx] = {
        id: msg.messageId,
        role: 'bot',
        content: msg.content || list[idx]!.content,
        ...(msg.clientMessageId ? { clientMessageId: msg.clientMessageId } : {}),
        ...(msg.images && msg.images.length > 0 ? { images: msg.images } : {}),
        createdAt: msg.createdAt,
      }
      liveChats.value = { ...liveChats.value, [botId]: nextList }
    } else if (msg.content) {
      liveChats.value = {
        ...liveChats.value,
        [botId]: [
          ...list,
          {
            id: msg.messageId,
            role: 'bot',
            content: msg.content,
            ...(msg.clientMessageId ? { clientMessageId: msg.clientMessageId } : {}),
            ...(msg.images && msg.images.length > 0 ? { images: msg.images } : {}),
            createdAt: msg.createdAt,
          },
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

    const pendingSubmissions = submissionTracker.getPending(botId)
    submissionTracker.clearBot(botId)
    const optimisticIds = new Set<string>()
    for (const entry of pendingSubmissions) {
      optimisticIds.add(entry.optimisticUserMsgId)
      optimisticIds.add(entry.optimisticBotMsgId)
    }

    const list = liveChats.value[botId] ?? []
    liveChats.value = {
      ...liveChats.value,
      [botId]: list.filter(
        (m) => !optimisticIds.has(m.id) && !(m.id === pendingId && !m.content.trim()),
      ),
    }

    for (const entry of pendingSubmissions) {
      failedSubmissions.value = { ...failedSubmissions.value, [botId]: entry }
      const cb = failCallbacks.get(entry.clientMessageId)
      failCallbacks.delete(entry.clientMessageId)
      cb?.(entry)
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

export function useBotSocket() {
  const queryCache = useQueryCache()

  function getConnectionNotice(botId: string): boolean {
    return Boolean(connectionNotice.value[botId])
  }

  function isBotSending(botId: string): boolean {
    return Boolean(sendingBots.value[botId])
  }

  function consumeFailedSubmission(botId: string): PendingSubmission | undefined {
    const failed = failedSubmissions.value[botId]
    if (!failed) return undefined
    failedSubmissions.value = { ...failedSubmissions.value, [botId]: undefined }
    return failed
  }

  function scheduleReconnect(botId: string): void {
    if (typeof window === 'undefined' || manualDisconnects.has(botId)) return
    clearReconnectTimer(botId)
    const attempt = reconnectAttempts.get(botId) ?? 0
    const delayMs = getReconnectDelayMs(attempt)
    reconnectAttempts.set(botId, attempt + 1)
    const timer = setTimeout(() => {
      reconnectTimers.delete(botId)
      if (manualDisconnects.has(botId)) return
      connectBotSocket(botId)
    }, delayMs)
    reconnectTimers.set(botId, timer)
  }

  function getBotChat(botId: string): BotChatMessage[] {
    return liveChats.value[botId] ?? []
  }

  function getBotTasks(botId: string): Record<string, BackgroundTaskDTO> {
    return botTasks.value[botId] ?? {}
  }

  function getActiveBotTasks(botId: string): BackgroundTaskDTO[] {
    const map = botTasks.value[botId]
    if (!map) return []
    return Object.values(map)
      .filter((t) => t.status === 'queued' || t.status === 'running' || t.status === 'sleeping')
      .sort((a, b) => b.createdAt - a.createdAt)
  }

  function cancelBackgroundTask(botId: string, taskId: string) {
    const sendCancel = (socket: WebSocket) => {
      socket.send(
        JSON.stringify({
          type: 'task.cancel',
          conversationId: 'primary',
          taskId,
        }),
      )
      const { t } = i18n.global
      pushToast({ message: t('bgTask.stopping'), tone: 'info' })
    }
    const ws = activeSockets.get(botId) ?? connectBotSocket(botId)
    if (!ws) return
    if (ws.readyState === WebSocket.OPEN) {
      sendCancel(ws)
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener('open', () => sendCancel(ws), { once: true })
    }
  }

  function isBotStreaming(botId: string): boolean {
    return Boolean(streamingBots.value[botId])
  }

  function isBotHistoryLoading(botId: string): boolean {
    return !loadedChatHistory.value[botId] && (liveChats.value[botId]?.length ?? 0) === 0
  }

  function getBotHistoryMeta(botId: string): BotHistoryMeta {
    return chatHistoryMeta.value[botId] ?? DEFAULT_HISTORY_META
  }

  function loadEarlierMessages(botId: string) {
    const meta = chatHistoryMeta.value[botId]
    if (!meta || meta.loadingMore || !meta.hasMore || !meta.nextBeforeEntryId) return

    const sendRequest = (socket: WebSocket) => {
      chatHistoryMeta.value = {
        ...chatHistoryMeta.value,
        [botId]: { ...meta, loadingMore: true },
      }
      socket.send(
        JSON.stringify({
          type: 'chat.history',
          conversationId: 'primary',
          beforeEntryId: meta.nextBeforeEntryId,
          limit: 30,
        }),
      )
    }

    const ws = activeSockets.get(botId) ?? connectBotSocket(botId)
    if (!ws) return
    if (ws.readyState === WebSocket.OPEN) {
      sendRequest(ws)
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener('open', () => sendRequest(ws), { once: true })
    }
  }

  function connectBotSocket(botId: string): WebSocket | null {
    if (typeof window === 'undefined' || !botId) return null
    manualDisconnects.delete(botId)
    clearReconnectTimer(botId)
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
        if (activeSockets.get(botId) !== ws) return
        reconnectAttempts.set(botId, 0)
        getGraceCoordinator(botId).recover()
        startHeartbeat(botId, ws)
        ws.send(JSON.stringify({ type: 'chat.history', conversationId: 'primary', limit: 50 }))
      })

      ws.addEventListener('message', (event) => {
        clearHeartbeatTimeout(botId)
        getGraceCoordinator(botId).recover()
        let raw: unknown
        try {
          raw = JSON.parse(String(event.data))
        } catch {
          return
        }
        if (
          typeof raw === 'object' &&
          raw !== null &&
          (raw as { type?: unknown }).type === 'chat.ack'
        ) {
          const reqId = (raw as { requestId?: unknown }).requestId
          if (typeof reqId === 'string' && reqId) {
            submissionTracker.acknowledge(reqId)
            failCallbacks.delete(reqId)
          }
          return
        }
        handleServerWsMessage(botId, raw as ServerWsMessage, queryCache)
      })

      ws.addEventListener('close', () => {
        if (activeSockets.get(botId) === ws) {
          activeSockets.delete(botId)
          stopHeartbeat(botId)
        }
        streamingBots.value = { ...streamingBots.value, [botId]: false }
        const meta = chatHistoryMeta.value[botId]
        if (meta?.loadingMore) {
          chatHistoryMeta.value = {
            ...chatHistoryMeta.value,
            [botId]: { ...meta, loadingMore: false },
          }
        }
        if (!manualDisconnects.has(botId)) {
          getGraceCoordinator(botId).schedule()
          scheduleReconnect(botId)
        }
      })

      return ws
    } catch {
      getGraceCoordinator(botId).schedule()
      scheduleReconnect(botId)
      return null
    }
  }

  socketConnector = connectBotSocket

  function disconnectBotSocket(botId: string): void {
    manualDisconnects.add(botId)
    clearReconnectTimer(botId)
    stopHeartbeat(botId)
    disconnectGraceByBot.get(botId)?.recover()
    const ws = activeSockets.get(botId)
    if (ws) {
      activeSockets.delete(botId)
      ws.close()
    }
  }

  function stopBotGeneration(botId: string) {
    const ws = activeSockets.get(botId)
    if (ws && ws.readyState === WebSocket.OPEN) {
      ws.send(JSON.stringify({ type: 'chat.stop', conversationId: 'primary' }))
    }
    streamingBots.value = { ...streamingBots.value, [botId]: false }
  }

  function sendBotMessage(
    botOrId: BotListItemDTO | string,
    text: string,
    quoteOrOptions?: string | SendBotMessageOptions,
  ): string | undefined {
    const botId = typeof botOrId === 'string' ? botOrId : botOrId.id
    const options: SendBotMessageOptions =
      typeof quoteOrOptions === 'string' ? { quotePostId: quoteOrOptions } : (quoteOrOptions ?? {})
    const images = options.images && options.images.length > 0 ? options.images : undefined
    const trimmed = text.trim()

    if (!trimmed && !images) return undefined

    const compactMatch = !images ? /^\/compact(?:\s+([\s\S]+))?$/i.exec(trimmed) : null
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
      const ws = activeSockets.get(botId) ?? connectBotSocket(botId)
      if (!ws) return undefined
      if (ws.readyState === WebSocket.OPEN) {
        sendCompact(ws)
      } else if (ws.readyState === WebSocket.CONNECTING) {
        ws.addEventListener('open', () => sendCompact(ws), { once: true })
      }
      return undefined
    }

    const now = Date.now()
    const clientMessageId = options.clientMessageId ?? `req-${crypto.randomUUID()}`
    const optimisticUserMsgId = `chat-u-${clientMessageId}`
    const optimisticBotMsgId = `stream-${clientMessageId}`
    const existing = liveChats.value[botId] ?? []
    const baselineMessageIds = new Set(existing.map((m) => m.id))

    const userMsg: BotChatMessage = {
      id: optimisticUserMsgId,
      role: 'user',
      content: text,
      clientMessageId,
      ...(images ? { images } : {}),
      createdAt: now,
    }

    activeStreamingMsgId.set(botId, optimisticBotMsgId)
    streamingBots.value = { ...streamingBots.value, [botId]: true }
    liveChats.value = {
      ...liveChats.value,
      [botId]: [
        ...existing,
        userMsg,
        { id: optimisticBotMsgId, role: 'bot', content: '', createdAt: now + 1 },
      ],
    }

    if (options.onFail) {
      failCallbacks.set(clientMessageId, options.onFail)
    }

    const entry = submissionTracker.track({
      clientMessageId,
      botId,
      text,
      images,
      quotePostId: options.quotePostId,
      optimisticUserMsgId,
      optimisticBotMsgId,
      baselineMessageIds,
      createdAt: now,
    })

    const sendPayload = (socket: WebSocket) => {
      try {
        socket.send(buildChatSendFrame(entry))
      } catch {
        // Retry and grace timer will handle transient send failure.
      }
    }

    const ws = activeSockets.get(botId) ?? connectBotSocket(botId)
    if (!ws) return clientMessageId

    if (ws.readyState === WebSocket.OPEN) {
      sendPayload(ws)
    } else if (ws.readyState === WebSocket.CONNECTING) {
      ws.addEventListener('open', () => sendPayload(ws), { once: true })
    }
    return clientMessageId
  }

  return {
    getBotChat,
    getBotTasks,
    getActiveBotTasks,
    getBotHistoryMeta,
    isBotStreaming,
    isBotSending,
    isBotHistoryLoading,
    connectionNotice,
    sendingBots,
    getConnectionNotice,
    consumeFailedSubmission,
    connectBotSocket,
    disconnectBotSocket,
    loadEarlierMessages,
    stopBotGeneration,
    cancelBackgroundTask,
    sendBotMessage,
  }
}
