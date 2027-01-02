export const DISCONNECT_GRACE_MS = 2_500
export const WS_HEARTBEAT_INTERVAL_MS = 25_000
export const WS_HEARTBEAT_TIMEOUT_MS = 10_000
export const RECONNECT_BACKOFF_MS = [250, 1_000, 2_000, 3_000] as const
export const SUBMISSION_RETRY_AFTER_MS = 1_000
export const SUBMISSION_GRACE_MS = 2_500

export function getReconnectDelayMs(attempt: number): number {
  const idx = Math.min(Math.max(0, attempt), RECONNECT_BACKOFF_MS.length - 1)
  return RECONNECT_BACKOFF_MS[idx]!
}

export interface DisconnectGraceOptions {
  graceMs?: number
  onShowNotice: () => void
  onClearNotice: () => void
}

export interface DisconnectGraceCoordinator {
  /** Schedule the disconnect notice after graceMs (idempotent if already scheduled). */
  schedule: () => void
  /** Cancel pending notice and clear visible notice upon reconnect or snapshot. */
  recover: () => void
  /** Cancel pending timer without emitting onClearNotice. */
  dispose: () => void
  isNoticeVisible: () => boolean
}

/**
 * Delays showing a disconnect notice so brief network hiccups and fast
 * automatic reconnects complete silently without flashing errors.
 */
export function createDisconnectGraceCoordinator(
  options: DisconnectGraceOptions,
): DisconnectGraceCoordinator {
  const graceMs = options.graceMs ?? DISCONNECT_GRACE_MS
  let timer: ReturnType<typeof setTimeout> | undefined
  let visible = false

  function schedule(): void {
    if (visible || timer !== undefined) return
    timer = setTimeout(() => {
      timer = undefined
      visible = true
      options.onShowNotice()
    }, graceMs)
  }

  function recover(): void {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
    if (visible) {
      visible = false
      options.onClearNotice()
    }
  }

  function dispose(): void {
    if (timer !== undefined) {
      clearTimeout(timer)
      timer = undefined
    }
  }

  return {
    schedule,
    recover,
    dispose,
    isNoticeVisible: () => visible,
  }
}

export interface PendingSubmissionImage {
  url: string
  path?: string
  mimeType?: string
  name?: string
  size?: number
  width?: number
  height?: number
}

export interface PendingSubmission {
  clientMessageId: string
  botId: string
  text: string
  images?: PendingSubmissionImage[]
  quotePostId?: string
  optimisticUserMsgId: string
  optimisticBotMsgId: string
  baselineMessageIds: Set<string>
  createdAt: number
  retried: boolean
}

export interface ReconcilableMessage {
  id: string
  role: 'user' | 'bot'
  content: string
  createdAt: number
  clientMessageId?: string
  requestId?: string
  images?: readonly { url?: string; path?: string }[]
}

export interface PendingSubmissionTrackerOptions {
  retryAfterMs?: number
  graceMs?: number
  onRetry: (entry: PendingSubmission) => void
  onFail: (entry: PendingSubmission) => void
  onChange?: () => void
}

interface TrackedSubmission {
  entry: PendingSubmission
  retryTimer?: ReturnType<typeof setTimeout>
  graceTimer?: ReturnType<typeof setTimeout>
  settled: boolean
}

export interface PendingSubmissionTracker {
  track: (
    entry: Omit<PendingSubmission, 'retried' | 'createdAt'> & { createdAt?: number },
  ) => PendingSubmission
  acknowledge: (clientMessageId: string) => boolean
  reconcileSnapshot: (botId: string, messages: readonly ReconcilableMessage[]) => string[]
  reconcileBotReply: (botId: string) => string[]
  getPending: (botId?: string) => PendingSubmission[]
  hasPending: (botId?: string) => boolean
  clearBot: (botId: string) => void
  dispose: () => void
}

function imageCountMatches(pending: PendingSubmission, candidate: ReconcilableMessage): boolean {
  const expected = pending.images?.length ?? 0
  if (expected === 0) return true
  const actual = candidate.images?.length ?? 0
  return actual >= expected
}

/**
 * Tracks in-flight user submissions by clientMessageId:
 * - auto-reconciles on server ack or history snapshot echo
 * - triggers a single idempotent retry after 1000ms if unacked
 * - waits until 2500ms grace expires before failing and allowing draft restore
 */
export function createPendingSubmissionTracker(
  options: PendingSubmissionTrackerOptions,
): PendingSubmissionTracker {
  const retryAfterMs = options.retryAfterMs ?? SUBMISSION_RETRY_AFTER_MS
  const graceMs = options.graceMs ?? SUBMISSION_GRACE_MS
  const clampedRetryMs = Math.min(retryAfterMs, graceMs)
  const items = new Map<string, TrackedSubmission>()

  function clearTimers(tracked: TrackedSubmission): void {
    if (tracked.retryTimer !== undefined) {
      clearTimeout(tracked.retryTimer)
      tracked.retryTimer = undefined
    }
    if (tracked.graceTimer !== undefined) {
      clearTimeout(tracked.graceTimer)
      tracked.graceTimer = undefined
    }
  }

  function settle(clientMessageId: string): TrackedSubmission | undefined {
    const tracked = items.get(clientMessageId)
    if (!tracked || tracked.settled) return undefined
    tracked.settled = true
    clearTimers(tracked)
    items.delete(clientMessageId)
    options.onChange?.()
    return tracked
  }

  function track(
    input: Omit<PendingSubmission, 'retried' | 'createdAt'> & { createdAt?: number },
  ): PendingSubmission {
    const existing = items.get(input.clientMessageId)
    if (existing) clearTimers(existing)

    const entry: PendingSubmission = {
      ...input,
      createdAt: input.createdAt ?? Date.now(),
      retried: false,
    }
    const tracked: TrackedSubmission = { entry, settled: false }
    items.set(entry.clientMessageId, tracked)

    tracked.retryTimer = setTimeout(() => {
      if (tracked.settled) return
      tracked.retryTimer = undefined
      entry.retried = true
      options.onRetry(entry)
    }, clampedRetryMs)

    tracked.graceTimer = setTimeout(() => {
      if (tracked.settled) return
      const failed = settle(entry.clientMessageId)
      if (failed) options.onFail(failed.entry)
    }, graceMs)

    options.onChange?.()
    return entry
  }

  function acknowledge(clientMessageId: string): boolean {
    return Boolean(settle(clientMessageId))
  }

  function reconcileSnapshot(botId: string, messages: readonly ReconcilableMessage[]): string[] {
    const settledIds: string[] = []
    for (const [id, tracked] of items.entries()) {
      if (tracked.entry.botId !== botId) continue
      const matched = messages.some((msg) => {
        if (msg.clientMessageId === id || msg.requestId === id || msg.id === id) {
          return true
        }
        if (msg.role !== 'user') return false
        if (tracked.entry.baselineMessageIds.has(msg.id)) return false
        if (msg.id === tracked.entry.optimisticUserMsgId) return false
        if (msg.content.trim() !== tracked.entry.text.trim()) return false
        return imageCountMatches(tracked.entry, msg)
      })
      if (matched && settle(id)) {
        settledIds.push(id)
      }
    }
    return settledIds
  }

  function reconcileBotReply(botId: string): string[] {
    const settledIds: string[] = []
    for (const [id, tracked] of items.entries()) {
      if (tracked.entry.botId === botId && settle(id)) {
        settledIds.push(id)
      }
    }
    return settledIds
  }

  function getPending(botId?: string): PendingSubmission[] {
    const result: PendingSubmission[] = []
    for (const tracked of items.values()) {
      if (!botId || tracked.entry.botId === botId) {
        result.push(tracked.entry)
      }
    }
    return result
  }

  function hasPending(botId?: string): boolean {
    for (const tracked of items.values()) {
      if (!botId || tracked.entry.botId === botId) return true
    }
    return false
  }

  function clearBot(botId: string): void {
    let changed = false
    for (const [id, tracked] of items.entries()) {
      if (tracked.entry.botId !== botId) continue
      tracked.settled = true
      clearTimers(tracked)
      items.delete(id)
      changed = true
    }
    if (changed) options.onChange?.()
  }

  function dispose(): void {
    for (const tracked of items.values()) {
      tracked.settled = true
      clearTimers(tracked)
    }
    items.clear()
  }

  return {
    track,
    acknowledge,
    reconcileSnapshot,
    reconcileBotReply,
    getPending,
    hasPending,
    clearBot,
    dispose,
  }
}
