interface NativeSplashBridge {
  ready?: () => void
}

let splashReleased = false
let fallbackTimer: ReturnType<typeof setTimeout> | null = null

function getSplashBridge(): NativeSplashBridge | null {
  if (typeof window === 'undefined') return null
  return (window as Window & { AgoraNativeSplash?: NativeSplashBridge }).AgoraNativeSplash ?? null
}

function releaseNow(): void {
  if (splashReleased) return
  splashReleased = true
  if (fallbackTimer) {
    clearTimeout(fallbackTimer)
    fallbackTimer = null
  }
  const bridge = getSplashBridge()
  if (!bridge?.ready) return
  try {
    bridge.ready()
  } catch {
    // Ignore bridge errors on unsupported hosts
  }
}

/**
 * Dismisses the Android native splash overlay after two animation frames so
 * the browser has composited the newly rendered content first.
 */
export function markNativeSplashReady(): void {
  if (splashReleased || typeof window === 'undefined') return
  if (!getSplashBridge()?.ready) {
    splashReleased = true
    return
  }
  if (typeof requestAnimationFrame === 'function') {
    requestAnimationFrame(() => {
      requestAnimationFrame(releaseNow)
    })
  } else {
    releaseNow()
  }
}

/**
 * Arms a soft ceiling timer so slow or offline networks still reveal the UI
 * gracefully instead of lingering on the native splash overlay.
 */
export function armNativeSplashFallback(maxWaitMs = 2400): void {
  if (splashReleased || fallbackTimer || typeof window === 'undefined') return
  if (!getSplashBridge()?.ready) {
    splashReleased = true
    return
  }
  fallbackTimer = setTimeout(releaseNow, maxWaitMs)
}

export function isNativeSplashReleased(): boolean {
  return splashReleased
}

export function resetNativeSplashStateForTests(): void {
  splashReleased = false
  if (fallbackTimer) {
    clearTimeout(fallbackTimer)
    fallbackTimer = null
  }
}
