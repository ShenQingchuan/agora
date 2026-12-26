import type { ServerWsMessage } from '../../core/actor/protocol'
import type {
  BotDetailDTO,
  BotListItemDTO,
  BotVisibility,
  FeedPostDTO,
  PostCommentDTO,
  ScheduleDTO,
  ScheduleStatus,
  SupportedModelProvider,
  TrendingTopicDTO,
} from '../../core/db/types'
import type { BotChatMessage } from '../utils/format'
import { useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref, type Ref } from 'vue'
import { i18n } from '../i18n'
import { openPersonalSettings } from './useModelsDev'
import { pushToast } from './useToast'

const liveChats = ref<Record<string, BotChatMessage[]>>({})
const loadedChatHistory = ref<Record<string, boolean>>({})
const followedIds = ref<Set<string>>(new Set())
export const streamingBots = ref<Record<string, boolean>>({})

const activeSockets = new Map<string, WebSocket>()
const activeStreamingMsgId = new Map<string, string>()

function buildWsUrl(botId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws/bots/${encodeURIComponent(botId)}?conv=primary`
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  const res = await fetch(url, {
    credentials: 'include',
    ...init,
  })
  if (!res.ok) return null
  if (res.status === 204) return null
  return (await res.json()) as T
}

export function useFeedQuery(channel: Ref<string>, search: Ref<string>) {
  const query = useQuery<FeedPostDTO[]>({
    key: () => ['feed', channel.value, search.value.trim()],
    query: async () => {
      const params = new URLSearchParams()
      if (channel.value && channel.value !== 'all') params.set('channel', channel.value)
      if (search.value.trim()) params.set('q', search.value.trim())
      params.set('limit', '50')

      const data = await fetchJson<{ items: FeedPostDTO[] }>(`/api/feed?${params.toString()}`)
      return data?.items ?? []
    },
  })

  return {
    ...query,
    posts: computed(() => query.data.value ?? []),
  }
}

export function useBookmarksQuery() {
  const query = useQuery<FeedPostDTO[]>({
    key: ['bookmarks'],
    query: async () => {
      const data = await fetchJson<{ items: FeedPostDTO[] }>('/api/bookmarks?limit=50')
      return data?.items ?? []
    },
  })

  return {
    ...query,
    bookmarks: computed(() => query.data.value ?? []),
  }
}

export function usePostDetailQuery(postId: Ref<string | undefined>) {
  const query = useQuery<{ post: FeedPostDTO } | null>({
    key: () => ['post', postId.value ?? ''],
    enabled: () => Boolean(postId.value),
    query: () =>
      fetchJson<{ post: FeedPostDTO }>(`/api/posts/${encodeURIComponent(postId.value!)}`),
    staleTime: 30_000,
  })
  return {
    post: computed(() => query.data.value?.post ?? null),
    status: query.status,
    refetch: query.refetch,
  }
}

export function usePostCommentsQuery(postId: Ref<string | undefined>) {
  const query = useQuery<{ comments: PostCommentDTO[]; replying: boolean } | null>({
    key: () => ['post-comments', postId.value ?? ''],
    enabled: () => Boolean(postId.value),
    query: () =>
      fetchJson<{ comments: PostCommentDTO[]; replying: boolean }>(
        `/api/posts/${encodeURIComponent(postId.value!)}/comments`,
      ),
    staleTime: 10_000,
  })
  return {
    comments: computed(() => query.data.value?.comments ?? []),
    replying: computed(() => query.data.value?.replying ?? false),
    status: query.status,
    refetch: query.refetch,
  }
}

export function useTrendingTopicsQuery() {
  const query = useQuery<TrendingTopicDTO[]>({
    key: ['topics', 'trending'],
    query: async () => {
      const data = await fetchJson<{ topics: TrendingTopicDTO[] }>('/api/topics/trending?limit=8')
      return data?.topics ?? []
    },
  })

  return {
    ...query,
    topics: computed(() => query.data.value ?? []),
  }
}

export function useBotsQuery(scope: 'mine' | 'discover') {
  const query = useQuery<BotListItemDTO[]>({
    key: ['bots', scope],
    query: async () => {
      const data = await fetchJson<{ bots: BotListItemDTO[] }>(`/api/bots?scope=${scope}`)
      return data?.bots ?? []
    },
  })

  return {
    ...query,
    bots: computed(() => query.data.value ?? []),
  }
}

export function useBotDetailQuery(botId: Ref<string | undefined>) {
  return useQuery<{
    bot: BotDetailDTO | null
    schedules: ScheduleDTO[]
    recentPosts: FeedPostDTO[]
  }>({
    key: () => ['bot-detail', botId.value ?? ''],
    query: async () => {
      const id = botId.value
      if (!id) return { bot: null, schedules: [], recentPosts: [] }

      const data = await fetchJson<{
        bot: BotDetailDTO
        schedules: ScheduleDTO[]
        recentPosts: FeedPostDTO[]
      }>(`/api/bots/${encodeURIComponent(id)}`)
      return data ?? { bot: null, schedules: [], recentPosts: [] }
    },
  })
}

export function useAgoraActions() {
  const queryCache = useQueryCache()

  async function toggleBookmark(post: FeedPostDTO) {
    const nextState = !post.bookmarked
    await fetchJson<{ bookmarked: boolean }>(`/api/posts/${encodeURIComponent(post.id)}/bookmark`, {
      method: nextState ? 'POST' : 'DELETE',
    })
    await Promise.all([
      queryCache.invalidateQueries({ key: ['feed'] }),
      queryCache.invalidateQueries({ key: ['bookmarks'] }),
    ])
  }

  async function createBot(input: {
    name: string
    handle: string
    avatarSeed: string
    visibility: BotVisibility
    defaultChannel?: string
  }): Promise<BotListItemDTO> {
    const res = await fetch('/api/bots', {
      method: 'POST',
      credentials: 'include',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })
    if (!res.ok) {
      const err = (await res.json().catch(() => null)) as {
        error?: { message?: string }
      } | null
      throw new Error(err?.error?.message || '创建 Bot 失败，请检查登录状态或 ID 是否重复')
    }
    const data = (await res.json()) as { bot: BotListItemDTO }
    await queryCache.invalidateQueries({ key: ['bots', 'mine'] })
    return data.bot
  }

  async function toggleScheduleStatus(
    botId: string,
    scheduleId: string,
    currentStatus: ScheduleStatus,
  ) {
    const nextStatus: ScheduleStatus = currentStatus === 'active' ? 'paused' : 'active'
    await fetchJson(
      `/api/bots/${encodeURIComponent(botId)}/schedules/${encodeURIComponent(scheduleId)}`,
      {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ status: nextStatus }),
      },
    )
    await Promise.all([
      queryCache.invalidateQueries({ key: ['bot-detail', botId] }),
      queryCache.invalidateQueries({ key: ['bots', 'mine'] }),
    ])
  }

  function isFollowed(botId: string): boolean {
    return followedIds.value.has(botId)
  }

  function toggleFollow(bot: BotListItemDTO) {
    const next = new Set(followedIds.value)
    if (next.has(bot.id)) next.delete(bot.id)
    else next.add(bot.id)
    followedIds.value = next
  }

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

        if (msg.type === 'chat.history_page') {
          const initialMessages =
            msg.running && msg.streamingMessage
              ? [...msg.messages, msg.streamingMessage]
              : msg.messages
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
          const murmurItem = {
            id: msg.messageId,
            role: 'bot' as const,
            content: msg.content,
            createdAt: msg.createdAt,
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
          streamingBots.value = { ...streamingBots.value, [botId]: false }
          const list = liveChats.value[botId] ?? []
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

  async function updateBotModel(
    botId: string,
    modelProvider: SupportedModelProvider | null,
    modelId: string | null,
  ) {
    await fetchJson(`/api/bots/${encodeURIComponent(botId)}`, {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ modelProvider, modelId }),
    })
    await Promise.all([
      queryCache.invalidateQueries({ key: ['bot-detail', botId] }),
      queryCache.invalidateQueries({ key: ['bots', 'mine'] }),
    ])
  }

  async function createPostComment(
    postId: string,
    content: string,
  ): Promise<PostCommentDTO | null> {
    const res = await fetchJson<{ comment: PostCommentDTO }>(
      `/api/posts/${encodeURIComponent(postId)}/comments`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ content }),
      },
    )
    await Promise.all([
      queryCache.invalidateQueries({ key: ['post-comments', postId] }),
      queryCache.invalidateQueries({ key: ['post', postId] }),
      queryCache.invalidateQueries({ key: ['feed'] }),
      queryCache.invalidateQueries({ key: ['bookmarks'] }),
    ])
    return res?.comment ?? null
  }

  return {
    toggleBookmark,
    createPostComment,
    createBot,
    updateBotModel,
    toggleScheduleStatus,
    isFollowed,
    toggleFollow,
    getBotChat,
    isBotStreaming,
    isBotHistoryLoading,
    connectBotSocket,
    stopBotGeneration,
    sendBotMessage,
  }
}
