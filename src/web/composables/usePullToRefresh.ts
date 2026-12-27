import { onBeforeUnmount, onMounted, ref, type Ref } from 'vue'

export interface UsePullToRefreshOptions {
  target: Ref<HTMLElement | null>
  onRefresh: () => Promise<void>
  threshold?: number
  maxPull?: number
  refreshHeight?: number
  minDurationMs?: number
}

function getScrollTop(): number {
  return window.scrollY || document.documentElement.scrollTop || 0
}

function isInteractiveOverlayTarget(target: EventTarget | null): boolean {
  if (!(target instanceof Element)) return false
  return Boolean(
    target.closest(
      '[role="dialog"], [aria-modal="true"], input, textarea, [contenteditable="true"]',
    ),
  )
}

function hasScrolledAncestor(target: EventTarget | null, boundary: HTMLElement): boolean {
  let node = target instanceof Element ? target : null
  while (node && node !== boundary && node !== document.body) {
    if (node.scrollTop > 0) return true
    node = node.parentElement
  }
  return false
}

export function usePullToRefresh(options: UsePullToRefreshOptions) {
  const threshold = options.threshold ?? 56
  const maxPull = options.maxPull ?? 88
  const refreshHeight = options.refreshHeight ?? 52
  const minDurationMs = options.minDurationMs ?? 420

  const pullDistance = ref(0)
  const isDragging = ref(false)
  const isRefreshing = ref(false)

  let touchTracking = false
  let touchPulling = false
  let startX = 0
  let startY = 0

  let wheelRaw = 0
  let wheelSettleTimer: ReturnType<typeof setTimeout> | null = null
  let wheelCooldownUntil = 0

  function damp(raw: number): number {
    if (raw <= 0) return 0
    return Math.min(maxPull, maxPull * (1 - Math.exp(-raw / 150)))
  }

  function clearWheelTimer() {
    if (wheelSettleTimer) {
      clearTimeout(wheelSettleTimer)
      wheelSettleTimer = null
    }
  }

  async function triggerRefresh() {
    if (isRefreshing.value) return
    clearWheelTimer()
    wheelRaw = 0
    isDragging.value = false
    isRefreshing.value = true
    pullDistance.value = refreshHeight
    wheelCooldownUntil = Date.now() + 500

    const startedAt = Date.now()
    try {
      await options.onRefresh()
    } finally {
      const elapsed = Date.now() - startedAt
      if (elapsed < minDurationMs) {
        await new Promise((resolve) => setTimeout(resolve, minDurationMs - elapsed))
      }
      isRefreshing.value = false
      pullDistance.value = 0
      wheelCooldownUntil = Date.now() + 300
    }
  }

  function handleTouchStart(event: TouchEvent) {
    if (isRefreshing.value || event.touches.length !== 1) return
    if (isInteractiveOverlayTarget(event.target)) return
    const el = options.target.value
    if (!el || getScrollTop() > 1 || hasScrolledAncestor(event.target, el)) return

    const touch = event.touches[0]
    if (!touch) return
    startX = touch.clientX
    startY = touch.clientY
    touchTracking = true
    touchPulling = false
  }

  function handleTouchMove(event: TouchEvent) {
    if (!touchTracking || isRefreshing.value || event.touches.length !== 1) return
    const touch = event.touches[0]
    if (!touch) return

    const dx = touch.clientX - startX
    const dy = touch.clientY - startY

    if (!touchPulling) {
      if (getScrollTop() > 1) {
        touchTracking = false
        return
      }
      if (dy <= 6) return
      if (Math.abs(dx) > Math.abs(dy)) {
        touchTracking = false
        return
      }
      touchPulling = true
      isDragging.value = true
    }

    if (dy <= 0) {
      pullDistance.value = 0
      return
    }

    if (event.cancelable) {
      event.preventDefault()
    }
    pullDistance.value = damp(dy)
  }

  function finishTouch() {
    if (!touchTracking) return
    const shouldRefresh = touchPulling && pullDistance.value >= threshold
    touchTracking = false
    touchPulling = false
    isDragging.value = false

    if (shouldRefresh) {
      void triggerRefresh()
    } else {
      pullDistance.value = 0
    }
  }

  function handleWheel(event: WheelEvent) {
    if (event.ctrlKey || isInteractiveOverlayTarget(event.target)) return
    const el = options.target.value
    if (!el) return

    // Ignore trailing trackpad momentum right after triggering refresh
    if (isRefreshing.value || Date.now() < wheelCooldownUntil) {
      return
    }

    if (getScrollTop() > 1 || hasScrolledAncestor(event.target, el)) {
      if (wheelRaw > 0) {
        wheelRaw = 0
        pullDistance.value = 0
        isDragging.value = false
        clearWheelTimer()
      }
      return
    }

    // Allow cancelling an active wheel pull by scrolling back down
    if (event.deltaY > 0 && wheelRaw > 0) {
      if (event.cancelable) event.preventDefault()
      wheelRaw = Math.max(0, wheelRaw - event.deltaY)
      pullDistance.value = damp(wheelRaw)
      if (wheelRaw === 0) {
        isDragging.value = false
        clearWheelTimer()
      }
      return
    }

    if (event.deltaY >= 0 || Math.abs(event.deltaY) < Math.abs(event.deltaX)) {
      return
    }

    if (event.cancelable) {
      event.preventDefault()
    }

    const step = Math.min(Math.abs(event.deltaY), 44)
    wheelRaw += step
    isDragging.value = true
    const nextDist = damp(wheelRaw)
    pullDistance.value = nextDist

    // If the user pulls decisively past threshold, commit immediately like X
    if (nextDist >= threshold * 1.15) {
      void triggerRefresh()
      return
    }

    clearWheelTimer()
    wheelSettleTimer = setTimeout(() => {
      wheelSettleTimer = null
      isDragging.value = false
      if (pullDistance.value >= threshold) {
        void triggerRefresh()
      } else {
        wheelRaw = 0
        pullDistance.value = 0
      }
    }, 140)
  }

  onMounted(() => {
    const el = options.target.value
    if (!el) return
    el.addEventListener('touchstart', handleTouchStart, { passive: true })
    el.addEventListener('touchmove', handleTouchMove, { passive: false })
    el.addEventListener('touchend', finishTouch, { passive: true })
    el.addEventListener('touchcancel', finishTouch, { passive: true })
    el.addEventListener('wheel', handleWheel, { passive: false })
  })

  onBeforeUnmount(() => {
    clearWheelTimer()
    const el = options.target.value
    if (!el) return
    el.removeEventListener('touchstart', handleTouchStart)
    el.removeEventListener('touchmove', handleTouchMove)
    el.removeEventListener('touchend', finishTouch)
    el.removeEventListener('touchcancel', finishTouch)
    el.removeEventListener('wheel', handleWheel)
  })

  return {
    pullDistance,
    isDragging,
    isRefreshing,
    threshold,
    triggerRefresh,
  }
}
