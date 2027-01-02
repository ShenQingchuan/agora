import type { BotListItemDTO, FeedPostDTO } from '../src/core/db/types'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vite-plus/test'
import {
  clearUserDataSnapshots,
  consumeBootBotsPrefetch,
  consumeBootFeedPrefetch,
  consumeBootSessionPrefetch,
  readBotsMineSnapshot,
  readFeedSnapshot,
  writeBotsMineSnapshot,
  writeFeedSnapshot,
} from '../src/web/utils/bootPrefetch'
import {
  armNativeSplashFallback,
  isNativeSplashReleased,
  markNativeSplashReady,
  resetNativeSplashStateForTests,
} from '../src/web/utils/nativeSplash'

function createMemoryStorage(): Storage {
  const store = new Map<string, string>()
  return {
    get length() {
      return store.size
    },
    clear() {
      store.clear()
    },
    getItem(key: string) {
      return store.get(key) ?? null
    },
    key(index: number) {
      return Array.from(store.keys())[index] ?? null
    },
    removeItem(key: string) {
      store.delete(key)
    },
    setItem(key: string, value: string) {
      store.set(key, value)
    },
  }
}

describe('bootPrefetch & nativeSplash', () => {
  const originalWindow = globalThis.window
  const originalLocalStorage = globalThis.localStorage

  beforeEach(() => {
    vi.useFakeTimers()
    Object.defineProperty(globalThis, 'localStorage', {
      value: createMemoryStorage(),
      configurable: true,
    })
    Object.defineProperty(globalThis, 'window', {
      value: {} as Window,
      configurable: true,
    })
    resetNativeSplashStateForTests()
  })

  afterEach(() => {
    vi.useRealTimers()
    Object.defineProperty(globalThis, 'window', {
      value: originalWindow,
      configurable: true,
    })
    Object.defineProperty(globalThis, 'localStorage', {
      value: originalLocalStorage,
      configurable: true,
    })
  })

  it('consumes boot prefetch promises once and ignores expired bags', async () => {
    const feedPromise = Promise.resolve({ items: [] })
    const botsPromise = Promise.resolve({ bots: [] })
    const sessionPromise = Promise.resolve({ user: { id: 'u1' } })

    window.__AGORA_BOOT_PREFETCH__ = {
      startedAt: Date.now(),
      session: sessionPromise,
      feed: feedPromise,
      bots: botsPromise,
    }

    expect(consumeBootSessionPrefetch()).toBe(sessionPromise)
    expect(consumeBootSessionPrefetch()).toBeNull()
    expect(consumeBootFeedPrefetch()).toBe(feedPromise)
    expect(consumeBootFeedPrefetch()).toBeNull()
    expect(consumeBootBotsPrefetch()).toBe(botsPromise)
    expect(consumeBootBotsPrefetch()).toBeNull()

    window.__AGORA_BOOT_PREFETCH__ = {
      startedAt: Date.now() - 20_000,
      session: Promise.resolve({ user: { id: 'u2' } }),
      feed: null,
      bots: null,
    }
    expect(consumeBootSessionPrefetch()).toBeNull()
  })

  it('persists, caps, expires, and clears feed and bot snapshots', () => {
    const samplePosts = Array.from({ length: 30 }, (_, idx) => ({
      id: `p-${idx}`,
    })) as FeedPostDTO[]
    const sampleBots = [{ id: 'b-1' }] as BotListItemDTO[]

    writeFeedSnapshot(samplePosts)
    writeBotsMineSnapshot(sampleBots)

    expect(readFeedSnapshot()).toHaveLength(25)
    expect(readBotsMineSnapshot()).toHaveLength(1)

    clearUserDataSnapshots()
    expect(readFeedSnapshot()).toBeUndefined()
    expect(readBotsMineSnapshot()).toBeUndefined()
  })

  it('dismisses native splash idempotently and supports fallback timeout', () => {
    const ready = vi.fn()
    ;(window as Window & { AgoraNativeSplash?: { ready: () => void } }).AgoraNativeSplash = {
      ready,
    }

    armNativeSplashFallback(1000)
    expect(isNativeSplashReleased()).toBe(false)

    markNativeSplashReady()
    expect(isNativeSplashReleased()).toBe(true)
    expect(ready).toHaveBeenCalledTimes(1)

    vi.advanceTimersByTime(1500)
    expect(ready).toHaveBeenCalledTimes(1)

    resetNativeSplashStateForTests()
    ready.mockClear()
    armNativeSplashFallback(1000)
    vi.advanceTimersByTime(1000)
    expect(isNativeSplashReleased()).toBe(true)
    expect(ready).toHaveBeenCalledTimes(1)
  })
})
