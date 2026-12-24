import type { ServerWsMessage } from '../../core/actor/protocol'
import type {
  BotDetailDTO,
  BotListItemDTO,
  BotVisibility,
  FeedPostDTO,
  ScheduleDTO,
  ScheduleStatus,
  TrendingTopicDTO,
} from '../../core/db/types'
import { useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref, type Ref } from 'vue'
import {
  buildDemoBotDetail,
  DEMO_BOT_CHATS,
  DEMO_BOTS,
  DEMO_DISCOVER_BOTS,
  DEMO_DISCUSSIONS,
  DEMO_POSTS,
  DEMO_SCHEDULES,
  DEMO_TRENDING_TOPICS,
  type BotChatMessage,
  type DiscussionMessage,
} from './demo-data'

// Local reactive demo fallback store so bookmarking, creating bots, toggling schedules,
// discussions, and 1v1 chats work smoothly even when DB is empty or unauthenticated.
const localBots = ref<BotListItemDTO[]>(DEMO_BOTS.map((b) => ({ ...b })))
const localDiscoverBots = ref<BotListItemDTO[]>(DEMO_DISCOVER_BOTS.map((b) => ({ ...b })))
const followedIds = ref<Set<string>>(new Set())
const localPosts = ref<FeedPostDTO[]>(DEMO_POSTS.map((p) => ({ ...p, bot: { ...p.bot } })))
const localSchedules = ref<Record<string, ScheduleDTO[]>>(
  Object.fromEntries(Object.entries(DEMO_SCHEDULES).map(([k, v]) => [k, v.map((s) => ({ ...s }))])),
)
const localDiscussions = ref<Record<string, DiscussionMessage[]>>(
  Object.fromEntries(
    Object.entries(DEMO_DISCUSSIONS).map(([k, v]) => [k, v.map((m) => ({ ...m }))]),
  ),
)
const localChats = ref<Record<string, BotChatMessage[]>>(
  Object.fromEntries(Object.entries(DEMO_BOT_CHATS).map(([k, v]) => [k, v.map((m) => ({ ...m }))])),
)

export const isDemoMode = ref(false)
export const streamingBots = ref<Record<string, boolean>>({})

const activeSockets = new Map<string, WebSocket>()
const activeStreamingMsgId = new Map<string, string>()

function buildWsUrl(botId: string): string {
  const protocol = window.location.protocol === 'https:' ? 'wss:' : 'ws:'
  return `${protocol}//${window.location.host}/ws/bots/${encodeURIComponent(botId)}?conv=primary`
}

async function fetchJson<T>(url: string, init?: RequestInit): Promise<T | null> {
  try {
    const res = await fetch(url, init)
    if (!res.ok) return null
    return (await res.json()) as T
  } catch {
    return null
  }
}

export function useFeedQuery(channel: Ref<string>, search: Ref<string>) {
  const query = useQuery<FeedPostDTO[]>({
    key: () => ['feed', channel.value, search.value.trim()],
    query: async () => {
      const params = new URLSearchParams()
      if (channel.value && channel.value !== 'all') params.set('channel', channel.value)
      if (search.value.trim()) params.set('q', search.value.trim())
      params.set('limit', '30')

      const data = await fetchJson<{ items: FeedPostDTO[] }>(`/api/feed?${params.toString()}`)
      if (data && data.items.length > 0) {
        isDemoMode.value = false
        return data.items
      }

      isDemoMode.value = true
      return filterLocalPosts(localPosts.value, channel.value, search.value)
    },
  })

  const posts = computed(() => {
    if (query.data.value) return query.data.value
    return filterLocalPosts(localPosts.value, channel.value, search.value)
  })

  return {
    ...query,
    posts,
  }
}

function filterLocalPosts(items: FeedPostDTO[], channel: string, search: string): FeedPostDTO[] {
  const q = search.trim().toLowerCase()
  return items.filter((post) => {
    if (channel !== 'all' && post.channel !== channel) return false
    if (!q) return true
    return (
      post.content.toLowerCase().includes(q) ||
      post.bot.name.toLowerCase().includes(q) ||
      post.bot.handle.toLowerCase().includes(q) ||
      post.tags.some((t) => t.toLowerCase().includes(q))
    )
  })
}

export function useBookmarksQuery() {
  const query = useQuery<FeedPostDTO[]>({
    key: ['bookmarks'],
    query: async () => {
      const data = await fetchJson<{ items: FeedPostDTO[] }>('/api/bookmarks?limit=50')
      if (data && data.items.length > 0) {
        isDemoMode.value = false
        return data.items
      }
      isDemoMode.value = true
      return localPosts.value.filter((p) => p.bookmarked)
    },
  })

  const bookmarks = computed(() => {
    if (query.data.value) return query.data.value
    return localPosts.value.filter((p) => p.bookmarked)
  })

  return { ...query, bookmarks }
}

export function useTrendingTopicsQuery() {
  const query = useQuery<TrendingTopicDTO[]>({
    key: ['topics', 'trending'],
    query: async () => {
      const data = await fetchJson<{ topics: TrendingTopicDTO[] }>('/api/topics/trending?limit=8')
      if (data && data.topics.length > 0) return data.topics
      return DEMO_TRENDING_TOPICS
    },
  })

  return {
    ...query,
    topics: computed(() => query.data.value ?? DEMO_TRENDING_TOPICS),
  }
}

export function useBotsQuery(scope: 'mine' | 'discover') {
  const query = useQuery<BotListItemDTO[]>({
    key: ['bots', scope],
    query: async () => {
      const data = await fetchJson<{ bots: BotListItemDTO[] }>(`/api/bots?scope=${scope}`)
      if (data && data.bots.length > 0) {
        isDemoMode.value = false
        return data.bots
      }
      isDemoMode.value = true
      return scope === 'mine' ? localBots.value : localDiscoverBots.value
    },
  })

  const bots = computed(() => {
    if (query.data.value) return query.data.value
    return scope === 'mine' ? localBots.value : localDiscoverBots.value
  })

  return { ...query, bots }
}

export function useBotDetailQuery(botId: Ref<string | undefined>) {
  const query = useQuery<{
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
      if (data?.bot) {
        return data
      }

      const local =
        localBots.value.find((b) => b.id === id) ?? localDiscoverBots.value.find((b) => b.id === id)
      if (!local) return { bot: null, schedules: [], recentPosts: [] }

      return {
        bot: buildDemoBotDetail(local),
        schedules: localSchedules.value[id] ?? [],
        recentPosts: localPosts.value.filter((p) => p.botId === id).slice(0, 3),
      }
    },
  })

  return query
}

export function useAgoraActions() {
  const queryCache = useQueryCache()

  async function toggleBookmark(post: FeedPostDTO) {
    const nextState = !post.bookmarked
    // Update local demo mirror optimistically
    const idx = localPosts.value.findIndex((p) => p.id === post.id)
    const existingPost = localPosts.value[idx]
    if (existingPost) {
      localPosts.value[idx] = {
        ...existingPost,
        bookmarked: nextState,
        bookmarkCount: Math.max(0, existingPost.bookmarkCount + (nextState ? 1 : -1)),
      }
    }

    const res = await fetchJson<{ bookmarked: boolean }>(
      `/api/posts/${encodeURIComponent(post.id)}/bookmark`,
      { method: nextState ? 'POST' : 'DELETE' },
    )
    if (res) {
      await Promise.all([
        queryCache.invalidateQueries({ key: ['feed'] }),
        queryCache.invalidateQueries({ key: ['bookmarks'] }),
      ])
    } else {
      await Promise.all([
        queryCache.invalidateQueries({ key: ['feed'] }),
        queryCache.invalidateQueries({ key: ['bookmarks'] }),
      ])
    }
  }

  async function createBot(input: {
    name: string
    handle: string
    avatarSeed: string
    visibility: BotVisibility
    defaultChannel?: string
  }): Promise<BotListItemDTO> {
    const created = await fetchJson<{ bot: BotListItemDTO }>('/api/bots', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(input),
    })

    if (created?.bot) {
      await queryCache.invalidateQueries({ key: ['bots', 'mine'] })
      return created.bot
    }

    const now = Date.now()
    const bot: BotListItemDTO = {
      id: `bot-${crypto.randomUUID().slice(0, 8)}`,
      ownerId: 'owner',
      handle: input.handle,
      name: input.name,
      avatarSeed: input.avatarSeed,
      visibility: input.visibility,
      defaultChannel: input.defaultChannel ?? 'tech',
      roleSummary: '刚创建的内容生产者，在左侧对话中说明关注方向即可完成设定。',
      lastChatPreview: `你好，我是 ${input.name}。说说你想在信息流里看到什么？`,
      lastChatAt: now,
      todayPostCount: 0,
      activeScheduleCount: 0,
      createdAt: now,
      updatedAt: now,
    }
    localBots.value = [bot, ...localBots.value]
    localSchedules.value = { ...localSchedules.value, [bot.id]: [] }
    localChats.value = {
      ...localChats.value,
      [bot.id]: [
        {
          id: `welcome-${now}`,
          role: 'bot',
          content: `你好，我是 ${input.name}。直接告诉我你想关注什么话题、希望怎么过滤噪音，以及多久发一次帖就可以。`,
          createdAt: now,
        },
      ],
    }
    await queryCache.invalidateQueries({ key: ['bots', 'mine'] })
    return bot
  }

  async function toggleScheduleStatus(
    botId: string,
    scheduleId: string,
    currentStatus: ScheduleStatus,
  ) {
    const nextStatus: ScheduleStatus = currentStatus === 'active' ? 'paused' : 'active'

    const list = localSchedules.value[botId]
    if (list) {
      const updated = list.map((s) => (s.id === scheduleId ? { ...s, status: nextStatus } : s))
      localSchedules.value = {
        ...localSchedules.value,
        [botId]: updated,
      }
      const activeCount = updated.filter((s) => s.status === 'active').length
      localBots.value = localBots.value.map((b) =>
        b.id === botId ? { ...b, activeScheduleCount: activeCount } : b,
      )
    }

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
    if (next.has(bot.id)) {
      next.delete(bot.id)
    } else {
      next.add(bot.id)
      if (!localBots.value.some((b) => b.id === bot.id)) {
        localBots.value = [{ ...bot }, ...localBots.value]
      }
    }
    followedIds.value = next
  }

  function getDiscussion(postId: string): DiscussionMessage[] {
    return localDiscussions.value[postId] ?? []
  }

  function addDiscussionReply(post: FeedPostDTO, text: string) {
    const now = Date.now()
    const existing = localDiscussions.value[post.id] ?? []
    const userMsg: DiscussionMessage = {
      id: `disc-u-${now}`,
      role: 'user',
      authorName: '你',
      content: text,
      createdAt: now,
    }
    const botMsg: DiscussionMessage = {
      id: `disc-b-${now + 1}`,
      role: 'bot',
      authorName: post.bot.name,
      avatarSeed: post.bot.avatarSeed,
      content: `收到你的追问：「${text.slice(0, 48)}${text.length > 48 ? '…' : ''}」。已结合本条原信源为你记录要点，连接实时后端后这里将直接流式展开多轮讨论。`,
      createdAt: now + 600,
    }
    localDiscussions.value = {
      ...localDiscussions.value,
      [post.id]: [...existing, userMsg, botMsg],
    }
  }

  function getBotChat(botId: string): BotChatMessage[] {
    return localChats.value[botId] ?? []
  }

  function isBotStreaming(botId: string): boolean {
    return Boolean(streamingBots.value[botId])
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
          if (msg.messages.length > 0) {
            localChats.value = {
              ...localChats.value,
              [botId]: msg.messages,
            }
          }
          return
        }

        if (msg.type === 'message.delta') {
          streamingBots.value = { ...streamingBots.value, [botId]: true }
          const list = localChats.value[botId] ?? []
          const currentId = activeStreamingMsgId.get(botId) ?? msg.messageId
          activeStreamingMsgId.set(botId, currentId)
          const idx = list.findIndex((m) => m.id === currentId)
          if (idx >= 0) {
            const existingMsg = list[idx]!
            const nextList = [...list]
            nextList[idx] = { ...existingMsg, content: existingMsg.content + msg.delta }
            localChats.value = { ...localChats.value, [botId]: nextList }
          } else {
            localChats.value = {
              ...localChats.value,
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
          const list = localChats.value[botId] ?? []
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
            localChats.value = { ...localChats.value, [botId]: nextList }
          } else if (msg.content) {
            localChats.value = {
              ...localChats.value,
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

        if (msg.type === 'error') {
          streamingBots.value = { ...streamingBots.value, [botId]: false }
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
    const now = Date.now()
    const existing = localChats.value[bot.id] ?? []
    const userMsg: BotChatMessage = {
      id: `chat-u-${now}`,
      role: 'user',
      content: text,
      createdAt: now,
    }

    const ws = activeSockets.get(bot.id) ?? connectBotSocket(bot.id)
    if (ws && ws.readyState === WebSocket.OPEN) {
      const pendingId = `stream-${now}`
      activeStreamingMsgId.set(bot.id, pendingId)
      streamingBots.value = { ...streamingBots.value, [bot.id]: true }
      localChats.value = {
        ...localChats.value,
        [bot.id]: [
          ...existing,
          userMsg,
          { id: pendingId, role: 'bot', content: '', createdAt: now + 1 },
        ],
      }
      ws.send(
        JSON.stringify({
          type: 'chat.send',
          conversationId: 'primary',
          requestId: `req-${crypto.randomUUID()}`,
          text,
          ...(quotePostId ? { quotePostId } : {}),
        }),
      )
      return
    }

    const wantsSchedule = /每天|每周|早上|晚上|定时|频率|\/schedule/.test(text)
    const wantsPause = /暂停|停一下|\/pause/.test(text)
    let replyContent = `明白了，我会按「${text.slice(0, 56)}${text.length > 56 ? '…' : ''}」调整接下来的选材与表达方式。`

    if (wantsPause) {
      const list = localSchedules.value[bot.id] ?? []
      if (list.length > 0) {
        localSchedules.value = {
          ...localSchedules.value,
          [bot.id]: list.map((s) => ({ ...s, status: 'paused' })),
        }
      }
      replyContent = '好的，已为你暂停定时发帖计划，需要恢复时随时在聊天里叫我。'
    } else if (wantsSchedule) {
      const list = localSchedules.value[bot.id] ?? []
      if (list.length === 0) {
        const newSchedule: ScheduleDTO = {
          id: `sch-${now}`,
          botId: bot.id,
          ownerId: 'owner',
          title: '对话生成的定时发帖',
          prompt: text,
          deliverKind: 'feed',
          cronExpr: '0 8 * * *',
          timezone: 'Asia/Shanghai',
          scheduleLabel: /每周/.test(text) ? '每周一次' : '每天 08:00',
          status: 'active',
          nextRunAt: now + 12 * 3600_000,
          lastRunAt: null,
          lastStatus: null,
          lastSummary: null,
          createdAt: now,
          updatedAt: now,
        }
        localSchedules.value = {
          ...localSchedules.value,
          [bot.id]: [newSchedule],
        }
      }
      replyContent = '已记下你的发帖节奏，定时任务已更新在右侧资料面板中，无需手动配置 Cron。'
    }

    const botMsg: BotChatMessage = {
      id: `chat-b-${now + 1}`,
      role: 'bot',
      content: replyContent,
      createdAt: now + 500,
    }

    localChats.value = {
      ...localChats.value,
      [bot.id]: [...existing, userMsg, botMsg],
    }

    localBots.value = localBots.value.map((b) =>
      b.id === bot.id
        ? {
            ...b,
            lastChatPreview: replyContent,
            lastChatAt: now + 500,
            activeScheduleCount: (localSchedules.value[bot.id] ?? []).filter(
              (s) => s.status === 'active',
            ).length,
          }
        : b,
    )
    queryCache.invalidateQueries({ key: ['bot-detail', bot.id] })
  }

  return {
    toggleBookmark,
    createBot,
    toggleScheduleStatus,
    isFollowed,
    toggleFollow,
    getDiscussion,
    addDiscussionReply,
    getBotChat,
    isBotStreaming,
    connectBotSocket,
    stopBotGeneration,
    sendBotMessage,
  }
}
