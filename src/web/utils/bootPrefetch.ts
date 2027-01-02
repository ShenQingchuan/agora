import type { BotListItemDTO, FeedPostDTO } from '../../core/db/types'

export interface BootSessionPayload {
  user?: {
    id: string
    name?: string | null
    email?: string | null
  } | null
  session?: Record<string, unknown> | null
}

export interface BootPrefetchBag {
  startedAt: number
  session: Promise<BootSessionPayload | null> | null
  feed: Promise<{ items?: FeedPostDTO[] } | null> | null
  bots: Promise<{ bots?: BotListItemDTO[] } | null> | null
}

declare global {
  interface Window {
    __AGORA_BOOT_PREFETCH__?: BootPrefetchBag
  }
}

const BOOT_PREFETCH_MAX_AGE_MS = 15_000
const SNAPSHOT_TTL_MS = 24 * 60 * 60 * 1000
const FEED_SNAPSHOT_KEY = 'agora_cache_feed_v1'
const BOTS_MINE_SNAPSHOT_KEY = 'agora_cache_bots_mine_v1'
const MAX_CACHED_FEED_POSTS = 25
const MAX_CACHED_BOTS = 50

interface StoredSnapshot<T> {
  updatedAt: number
  items: T[]
}

function getBootBag(): BootPrefetchBag | null {
  if (typeof window === 'undefined') return null
  const bag = window.__AGORA_BOOT_PREFETCH__
  if (!bag) return null
  if (Date.now() - bag.startedAt > BOOT_PREFETCH_MAX_AGE_MS) {
    window.__AGORA_BOOT_PREFETCH__ = undefined
    return null
  }
  return bag
}

export function consumeBootSessionPrefetch(): Promise<BootSessionPayload | null> | null {
  const bag = getBootBag()
  if (!bag?.session) return null
  const pending = bag.session
  bag.session = null
  return pending
}

export function consumeBootFeedPrefetch(): Promise<{ items?: FeedPostDTO[] } | null> | null {
  const bag = getBootBag()
  if (!bag?.feed) return null
  const pending = bag.feed
  bag.feed = null
  return pending
}

export function consumeBootBotsPrefetch(): Promise<{ bots?: BotListItemDTO[] } | null> | null {
  const bag = getBootBag()
  if (!bag?.bots) return null
  const pending = bag.bots
  bag.bots = null
  return pending
}

function readSnapshot<T>(key: string): T[] | undefined {
  if (typeof localStorage === 'undefined') return undefined
  try {
    const raw = localStorage.getItem(key)
    if (!raw) return undefined
    const parsed = JSON.parse(raw) as StoredSnapshot<T> | null
    if (!parsed || !Array.isArray(parsed.items) || typeof parsed.updatedAt !== 'number') {
      return undefined
    }
    if (Date.now() - parsed.updatedAt > SNAPSHOT_TTL_MS) {
      localStorage.removeItem(key)
      return undefined
    }
    return parsed.items
  } catch {
    return undefined
  }
}

function writeSnapshot<T>(key: string, items: readonly T[], maxItems: number): void {
  if (typeof localStorage === 'undefined') return
  try {
    const payload: StoredSnapshot<T> = {
      updatedAt: Date.now(),
      items: items.slice(0, maxItems),
    }
    localStorage.setItem(key, JSON.stringify(payload))
  } catch {
    // Ignore storage quota or restricted-mode errors
  }
}

export function readFeedSnapshot(): FeedPostDTO[] | undefined {
  return readSnapshot<FeedPostDTO>(FEED_SNAPSHOT_KEY)
}

export function writeFeedSnapshot(items: readonly FeedPostDTO[]): void {
  writeSnapshot(FEED_SNAPSHOT_KEY, items, MAX_CACHED_FEED_POSTS)
}

export function readBotsMineSnapshot(): BotListItemDTO[] | undefined {
  return readSnapshot<BotListItemDTO>(BOTS_MINE_SNAPSHOT_KEY)
}

export function writeBotsMineSnapshot(items: readonly BotListItemDTO[]): void {
  writeSnapshot(BOTS_MINE_SNAPSHOT_KEY, items, MAX_CACHED_BOTS)
}

export function clearUserDataSnapshots(): void {
  if (typeof localStorage === 'undefined') return
  try {
    localStorage.removeItem(FEED_SNAPSHOT_KEY)
    localStorage.removeItem(BOTS_MINE_SNAPSHOT_KEY)
  } catch {
    // Ignore storage errors
  }
}
