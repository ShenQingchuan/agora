import type { PluginListenerHandle } from '@capacitor/core'
import { App } from '@capacitor/app'
import { StatusBar, Style } from '@capacitor/status-bar'
import { onBeforeUnmount, onMounted } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { isNativeApp } from '../utils/runtime'

function resolveIsDark(): boolean {
  if (typeof window === 'undefined') return false
  const scheme = document.documentElement.style.colorScheme
  if (scheme === 'dark') return true
  if (scheme === 'light') return false
  return window.matchMedia('(prefers-color-scheme: dark)').matches
}

export function useNativeApp(): void {
  if (!isNativeApp()) return

  const route = useRoute()
  const router = useRouter()

  let backButtonHandle: PluginListenerHandle | null = null
  let mediaQuery: MediaQueryList | null = null
  let observer: MutationObserver | null = null

  const syncStatusBar = () => {
    const style = resolveIsDark() ? Style.Dark : Style.Light
    void StatusBar.setStyle({ style }).catch(() => {
      // Ignore platforms where StatusBar plugin is unavailable
    })
  }

  onMounted(() => {
    syncStatusBar()

    mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
    mediaQuery.addEventListener('change', syncStatusBar)

    observer = new MutationObserver(syncStatusBar)
    observer.observe(document.documentElement, {
      attributes: true,
      attributeFilter: ['style'],
    })

    void App.addListener('backButton', () => {
      if (window.history.length > 1 && route.path !== '/') {
        router.back()
      } else {
        void App.exitApp()
      }
    }).then((handle) => {
      backButtonHandle = handle
    })
  })

  onBeforeUnmount(() => {
    mediaQuery?.removeEventListener('change', syncStatusBar)
    observer?.disconnect()
    void backButtonHandle?.remove()
  })
}
