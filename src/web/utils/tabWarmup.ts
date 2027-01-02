import type { useQueryCache } from '@pinia/colada'
import type { ConnectorView } from '../../core/connectors/types'
import type { BotListItemDTO, FeedPostDTO, UserModelSettingsDTO } from '../../core/db/types'
import type { SkillPackSummaryDTO } from '../../core/skills/types'
import { fetchJson } from '../composables/apiFetch'
import { connectorCatalogKey } from '../composables/useConnectors'
import { skillPackCatalogKey } from '../composables/useSkillPacks'
import {
  loadBookmarksPage,
  loadDiscoverPage,
  loadMyBotsPage,
  loadPostDetailPage,
  loadSettingsPage,
} from '../router'

export type NavTabKey = 'feed' | 'bots' | 'discover' | 'bookmarks' | 'settings'

type QueryCache = ReturnType<typeof useQueryCache>

const warmedChunks = new Set<string>()
const lastDataWarmAt = new Map<string, number>()
const DATA_WARM_COOLDOWN_MS = 25_000
let idleWarmupScheduled = false

function preloadChunk(id: string, loader: () => Promise<unknown>): void {
  if (warmedChunks.has(id)) return
  warmedChunks.add(id)
  void loader().catch(() => {
    warmedChunks.delete(id)
  })
}

function warmQuery<T>(
  queryCache: QueryCache,
  id: string,
  options: {
    key: readonly string[]
    staleTime: number
    query: () => Promise<T>
  },
): void {
  const now = Date.now()
  if (now - (lastDataWarmAt.get(id) ?? 0) < DATA_WARM_COOLDOWN_MS) return
  lastDataWarmAt.set(id, now)

  const entry = queryCache.ensure<T>({
    key: options.key,
    staleTime: options.staleTime,
    query: options.query,
  })
  void queryCache.refresh(entry).catch(() => {
    lastDataWarmAt.delete(id)
  })
}

export function warmNavTab(tab: NavTabKey, queryCache: QueryCache): void {
  if (tab === 'bots') {
    preloadChunk('bots', loadMyBotsPage)
    warmQuery<BotListItemDTO[]>(queryCache, 'bots:mine', {
      key: ['bots', 'mine'],
      staleTime: 30_000,
      query: async () =>
        (await fetchJson<{ bots: BotListItemDTO[] }>('/api/bots?scope=mine'))?.bots ?? [],
    })
    warmQuery<SkillPackSummaryDTO[]>(queryCache, 'skills:catalog', {
      key: skillPackCatalogKey(),
      staleTime: 30_000,
      query: async () =>
        (await fetchJson<{ items: SkillPackSummaryDTO[] }>('/api/skill-packs'))?.items ?? [],
    })
    warmQuery<ConnectorView[]>(queryCache, 'connectors:catalog', {
      key: connectorCatalogKey,
      staleTime: 15_000,
      query: async () => (await fetchJson<ConnectorView[]>('/api/connectors')) ?? [],
    })
    return
  }

  if (tab === 'discover') {
    preloadChunk('discover', loadDiscoverPage)
    warmQuery<BotListItemDTO[]>(queryCache, 'bots:discover', {
      key: ['bots', 'discover'],
      staleTime: 60_000,
      query: async () =>
        (await fetchJson<{ bots: BotListItemDTO[] }>('/api/bots?scope=discover'))?.bots ?? [],
    })
    return
  }

  if (tab === 'bookmarks') {
    preloadChunk('bookmarks', loadBookmarksPage)
    warmQuery<FeedPostDTO[]>(queryCache, 'bookmarks', {
      key: ['bookmarks'],
      staleTime: 30_000,
      query: async () =>
        (await fetchJson<{ items: FeedPostDTO[] }>('/api/bookmarks?limit=50'))?.items ?? [],
    })
    return
  }

  if (tab === 'settings') {
    preloadChunk('settings', loadSettingsPage)
    warmQuery<UserModelSettingsDTO | null>(queryCache, 'settings:models', {
      key: ['settings', 'models'],
      staleTime: 30_000,
      query: () => fetchJson<UserModelSettingsDTO>('/api/settings/models'),
    })
    return
  }

  // Feed chunk is eager; just keep feed fresh when tapping back from another tab
  warmQuery<FeedPostDTO[]>(queryCache, 'feed:all', {
    key: ['feed', 'all', ''],
    staleTime: 30_000,
    query: async () =>
      (await fetchJson<{ items: FeedPostDTO[] }>('/api/feed?limit=50'))?.items ?? [],
  })
}

export function preloadPostDetailChunk(): void {
  preloadChunk('post-detail', loadPostDetailPage)
}

export function scheduleIdleTabWarmup(queryCache: QueryCache, currentPath: string): void {
  if (idleWarmupScheduled || typeof window === 'undefined') return
  idleWarmupScheduled = true

  const runWarmup = () => {
    const targets: NavTabKey[] = ['bots', 'discover', 'bookmarks', 'settings']
    const filtered = targets.filter((tab) => {
      if (tab === 'bots' && currentPath.startsWith('/bots')) return false
      if (tab === 'discover' && currentPath.startsWith('/discover')) return false
      if (tab === 'bookmarks' && currentPath.startsWith('/bookmarks')) return false
      if (tab === 'settings' && currentPath.startsWith('/settings')) return false
      return true
    })

    // Preload chunks immediately in idle window so navigation never waits on JS fetch
    for (const tab of filtered) {
      if (tab === 'bots') preloadChunk('bots', loadMyBotsPage)
      else if (tab === 'discover') preloadChunk('discover', loadDiscoverPage)
      else if (tab === 'bookmarks') preloadChunk('bookmarks', loadBookmarksPage)
      else if (tab === 'settings') preloadChunk('settings', loadSettingsPage)
    }
    preloadPostDetailChunk()

    // Stagger lightweight data prefetches to avoid burst contention on mobile radios
    filtered.forEach((tab, index) => {
      setTimeout(() => {
        warmNavTab(tab, queryCache)
      }, index * 240)
    })
  }

  setTimeout(() => {
    const win = window as Window & {
      requestIdleCallback?: (cb: () => void, opts?: { timeout: number }) => number
    }
    if (typeof win.requestIdleCallback === 'function') {
      win.requestIdleCallback(runWarmup, { timeout: 2200 })
    } else {
      runWarmup()
    }
  }, 900)
}
