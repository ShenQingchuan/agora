import type {
  BotDetailDTO,
  BotListItemDTO,
  BotVisibility,
  FeedPostDTO,
  ScheduleDTO,
  ScheduleStatus,
  SupportedModelProvider,
} from '../../core/db/types'
import { useQuery, useQueryCache } from '@pinia/colada'
import { computed, ref, type Ref } from 'vue'
import {
  consumeBootBotsPrefetch,
  readBotsMineSnapshot,
  writeBotsMineSnapshot,
} from '../utils/bootPrefetch'
import { apiFetch } from '../utils/runtime'
import { fetchJson } from './apiFetch'

const followedIds = ref<Set<string>>(new Set())

export function useBotsQuery(scope: 'mine' | 'discover') {
  const query = useQuery<BotListItemDTO[], Error, BotListItemDTO[] | undefined>({
    key: ['bots', scope],
    staleTime: scope === 'discover' ? 60_000 : 30_000,
    initialData: () => (scope === 'mine' ? readBotsMineSnapshot() : undefined),
    initialDataUpdatedAt: 0,
    query: async () => {
      if (scope === 'mine') {
        const prefetched = consumeBootBotsPrefetch()
        if (prefetched) {
          const data = await prefetched
          if (data && Array.isArray(data.bots)) {
            writeBotsMineSnapshot(data.bots)
            return data.bots
          }
        }
      }

      const data = await fetchJson<{ bots: BotListItemDTO[] }>(`/api/bots?scope=${scope}`)
      const bots = data?.bots ?? []
      if (scope === 'mine' && data) {
        writeBotsMineSnapshot(bots)
      }
      return bots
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
    staleTime: 30_000,
    placeholderData: (prev) => prev,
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

export function useBotActions() {
  const queryCache = useQueryCache()

  async function createBot(input: {
    name: string
    handle: string
    avatarSeed: string
    visibility: BotVisibility
    defaultChannel?: string
  }): Promise<BotListItemDTO> {
    const res = await apiFetch('/api/bots', {
      method: 'POST',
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

  return {
    createBot,
    updateBotModel,
    toggleScheduleStatus,
    isFollowed,
    toggleFollow,
  }
}
