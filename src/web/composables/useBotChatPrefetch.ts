import type { BotRecentHistoryDTO } from '../../core/routes/context'
import { useQueryCache } from '@pinia/colada'
import { fetchJson } from './apiFetch'
import { hasLoadedBotHistory, hydratePrefetchedHistory } from './useBotSocket'

const HISTORY_STALE_MS = 60_000
const HOVER_DEBOUNCE_MS = 180
const FEED_DEBOUNCE_MS = 350
const MAX_CONCURRENT_PREFETCH = 2
const MAX_FEED_PREFETCH_BATCH = 2

const inFlightPrefetches = new Set<string>()
const lastPrefetchAt = new Map<string, number>()
const hoverTimers = new Map<string, ReturnType<typeof setTimeout>>()
let feedBatchTimer: ReturnType<typeof setTimeout> | null = null

export function useBotChatPrefetch() {
  const queryCache = useQueryCache()

  async function prefetchBotHistory(botId: string): Promise<void> {
    if (!botId) return
    if (hasLoadedBotHistory(botId)) return
    if (inFlightPrefetches.has(botId)) return

    const now = Date.now()
    const prevAt = lastPrefetchAt.get(botId) ?? 0
    if (now - prevAt < HISTORY_STALE_MS) return
    if (inFlightPrefetches.size >= MAX_CONCURRENT_PREFETCH) return

    inFlightPrefetches.add(botId)
    lastPrefetchAt.set(botId, now)

    try {
      const entry = queryCache.ensure<BotRecentHistoryDTO | null>({
        key: ['bot-history', botId],
        staleTime: HISTORY_STALE_MS,
        query: () =>
          fetchJson<BotRecentHistoryDTO>(`/api/bots/${encodeURIComponent(botId)}/history?limit=50`),
      })
      const state = await queryCache.refresh(entry)
      const data = state.data
      if (data && Array.isArray(data.messages)) {
        hydratePrefetchedHistory(botId, {
          messages: data.messages,
          tasks: data.tasks,
          hasMore: data.hasMore,
          nextBeforeEntryId: data.nextBeforeEntryId,
          foldedOlderCount: data.foldedOlderCount,
          foldedOlderHasMore: data.foldedOlderHasMore,
        })
      }
    } catch {
      // Prefetch is best-effort; clear cooldown on failure so explicit open or later retry works
      lastPrefetchAt.delete(botId)
    } finally {
      inFlightPrefetches.delete(botId)
    }
  }

  function scheduleHoverPrefetch(botId: string): void {
    if (!botId || hasLoadedBotHistory(botId)) return
    cancelHoverPrefetch(botId)
    const timer = setTimeout(() => {
      hoverTimers.delete(botId)
      void prefetchBotHistory(botId)
    }, HOVER_DEBOUNCE_MS)
    hoverTimers.set(botId, timer)
  }

  function cancelHoverPrefetch(botId: string): void {
    const existing = hoverTimers.get(botId)
    if (existing) {
      clearTimeout(existing)
      hoverTimers.delete(botId)
    }
  }

  function scheduleFeedBotsPrefetch(botIds: readonly string[]): void {
    if (feedBatchTimer) {
      clearTimeout(feedBatchTimer)
      feedBatchTimer = null
    }
    const candidates = [...new Set(botIds.filter((id) => id && !hasLoadedBotHistory(id)))].slice(
      0,
      MAX_FEED_PREFETCH_BATCH,
    )
    if (candidates.length === 0) return

    feedBatchTimer = setTimeout(() => {
      feedBatchTimer = null
      for (const id of candidates) {
        void prefetchBotHistory(id)
      }
    }, FEED_DEBOUNCE_MS)
  }

  return {
    prefetchBotHistory,
    scheduleHoverPrefetch,
    cancelHoverPrefetch,
    scheduleFeedBotsPrefetch,
  }
}
