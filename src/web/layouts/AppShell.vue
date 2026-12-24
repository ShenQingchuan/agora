<script setup lang="ts">
import { computed, onMounted, ref } from 'vue'
import { useRoute, RouterLink } from 'vue-router'
import AgoraLogo from '../components/AgoraLogo.vue'

const props = withDefaults(
  defineProps<{
    collapsed?: boolean
    compact?: boolean
    flushMain?: boolean
  }>(),
  {
    collapsed: false,
    compact: false,
    flushMain: false,
  },
)

const route = useRoute()
const colorScheme = ref<'system' | 'light' | 'dark'>('system')

const navItems = [
  { key: 'feed', label: '信息流', to: '/' },
  { key: 'bots', label: '我的 Bot', to: '/bots' },
  { key: 'discover', label: '发现 Bot', to: '/discover' },
  { key: 'bookmarks', label: '收藏夹', to: '/bookmarks' },
] as const

function isActive(key: (typeof navItems)[number]['key']): boolean {
  if (key === 'feed') return route.path === '/'
  if (key === 'bots') return route.path.startsWith('/bots')
  if (key === 'discover') return route.path.startsWith('/discover')
  if (key === 'bookmarks') return route.path.startsWith('/bookmarks')
  return false
}

const navMode = computed(() => {
  if (props.collapsed) return 'rail'
  if (props.compact) return 'compact'
  return 'full'
})

function applyColorScheme(mode: 'system' | 'light' | 'dark') {
  colorScheme.value = mode
  const root = document.documentElement
  if (mode === 'system') {
    root.style.colorScheme = 'light dark'
  } else {
    root.style.colorScheme = mode
  }
  try {
    localStorage.setItem('agora-color-scheme', mode)
  } catch {
    // ignore storage quota errors
  }
}

function cycleColorScheme() {
  const order: Array<'system' | 'light' | 'dark'> = ['system', 'light', 'dark']
  const next = order[(order.indexOf(colorScheme.value) + 1) % order.length] ?? 'system'
  applyColorScheme(next)
}

const schemeLabel = computed(() => {
  if (colorScheme.value === 'light') return '浅色'
  if (colorScheme.value === 'dark') return '深色'
  return '跟随系统'
})

onMounted(() => {
  try {
    const saved = localStorage.getItem('agora-color-scheme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      applyColorScheme(saved)
    }
  } catch {
    // ignore
  }
})
</script>

<template>
  <div class="agora-shell" :data-nav-mode="navMode" :data-flush="flushMain ? 'true' : 'false'">
    <aside class="agora-sidenav" aria-label="主导航">
      <div class="agora-sidenav-inner">
        <RouterLink to="/" class="agora-brand-link" title="Agora">
          <AgoraLogo :size="28" />
          <span class="agora-brand-text">Agora</span>
        </RouterLink>

        <nav class="agora-nav-list">
          <RouterLink
            v-for="item in navItems"
            :key="item.key"
            :to="item.to"
            class="agora-nav-item"
            :class="{ 'is-active': isActive(item.key) }"
            :title="item.label"
            :aria-current="isActive(item.key) ? 'page' : undefined"
          >
            <svg
              v-if="item.key === 'feed'"
              class="agora-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M3 10.5 12 3l9 7.5" />
              <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
            </svg>
            <svg
              v-else-if="item.key === 'bots'"
              class="agora-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
            </svg>
            <svg
              v-else-if="item.key === 'discover'"
              class="agora-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
            </svg>
            <svg
              v-else
              class="agora-nav-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
            </svg>
            <span class="agora-nav-label">{{ item.label }}</span>
          </RouterLink>
        </nav>

        <div class="agora-nav-actions">
          <RouterLink to="/bots/new" class="agora-create-btn" title="新建 Bot">
            <svg
              class="agora-plus-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
            <span class="agora-create-label">新建 Bot</span>
          </RouterLink>
        </div>

        <div class="agora-sidenav-footer">
          <button
            type="button"
            class="agora-theme-btn"
            :title="`外观：${schemeLabel}`"
            @click="cycleColorScheme"
          >
            <svg
              v-if="colorScheme === 'dark'"
              class="agora-theme-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z" />
            </svg>
            <svg
              v-else-if="colorScheme === 'light'"
              class="agora-theme-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="12" cy="12" r="4" />
              <path
                d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"
              />
            </svg>
            <svg
              v-else
              class="agora-theme-icon"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 3v18a9 9 0 0 0 0-18z" fill="currentColor" opacity="0.25" />
            </svg>
            <span class="agora-theme-label">{{ schemeLabel }}</span>
          </button>

          <div class="agora-user-chip">
            <span class="agora-user-avatar" aria-hidden="true">我</span>
            <div class="agora-user-meta">
              <span class="agora-user-name">Owner</span>
              <span class="agora-user-handle">@owner</span>
            </div>
          </div>
        </div>
      </div>
    </aside>

    <main class="agora-main">
      <slot />
    </main>

    <nav class="agora-mobile-nav" aria-label="底部导航">
      <RouterLink
        v-for="item in navItems"
        :key="item.key"
        :to="item.to"
        class="agora-mobile-nav-item"
        :class="{ 'is-active': isActive(item.key) }"
        :aria-current="isActive(item.key) ? 'page' : undefined"
      >
        <svg
          v-if="item.key === 'feed'"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M3 10.5 12 3l9 7.5" />
          <path d="M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5" />
        </svg>
        <svg
          v-else-if="item.key === 'bots'"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
        </svg>
        <svg
          v-else-if="item.key === 'discover'"
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <circle cx="12" cy="12" r="9" />
          <polygon points="16.24 7.76 14.12 14.12 7.76 16.24 9.88 9.88 16.24 7.76" />
        </svg>
        <svg
          v-else
          viewBox="0 0 24 24"
          fill="none"
          stroke="currentColor"
          stroke-width="1.8"
          stroke-linecap="round"
          stroke-linejoin="round"
        >
          <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
        </svg>
        <span>{{ item.label }}</span>
      </RouterLink>
    </nav>
  </div>
</template>

<style scoped>
.agora-shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 260px minmax(0, 1fr);
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
}

.agora-shell[data-nav-mode='compact'] {
  grid-template-columns: 224px minmax(0, 1fr);
}

.agora-shell[data-nav-mode='rail'] {
  grid-template-columns: 68px minmax(0, 1fr);
}

.agora-shell[data-flush='true'] {
  height: 100vh;
  overflow: hidden;
}

.agora-sidenav {
  position: sticky;
  top: 0;
  height: 100vh;
  border-right: 1px solid var(--agora-border);
  background: var(--agora-bg);
  transition: width 220ms cubic-bezier(0.24, 1, 0.4, 1);
}

.agora-sidenav-inner {
  height: 100%;
  display: flex;
  flex-direction: column;
  padding: 18px 16px;
  gap: 8px;
}

.agora-shell[data-nav-mode='compact'] .agora-sidenav-inner {
  padding: 18px 14px;
}

.agora-shell[data-nav-mode='rail'] .agora-sidenav-inner {
  align-items: center;
  padding: 18px 0;
}

.agora-brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px;
  border-radius: var(--astryx-radius-element);
  text-decoration: none;
  color: var(--astryx-color-text-primary);
  margin-bottom: 12px;
}

.agora-brand-text {
  font-size: 19px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.agora-nav-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.agora-nav-item {
  display: flex;
  align-items: center;
  gap: 12px;
  height: 40px;
  padding: 0 12px;
  border-radius: var(--astryx-radius-element);
  text-decoration: none;
  color: var(--astryx-color-text-secondary);
  font-size: 14.5px;
  font-weight: 500;
  transition:
    background 125ms cubic-bezier(0.24, 1, 0.4, 1),
    color 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.agora-nav-item:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.agora-nav-item.is-active {
  color: var(--astryx-color-text-primary);
  background: var(--agora-neutral);
  font-weight: 600;
}

.agora-nav-icon {
  width: 18px;
  height: 18px;
  flex-shrink: 0;
}

.agora-nav-actions {
  margin-top: 12px;
}

.agora-create-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 7px;
  width: 100%;
  height: 36px;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  text-decoration: none;
  font-size: 14px;
  font-weight: 600;
  transition: opacity 125ms ease;
}

.agora-create-btn:hover {
  opacity: 0.9;
}

.agora-plus-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.agora-sidenav-footer {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.agora-theme-btn {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  height: 34px;
  padding: 0 12px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13px;
  cursor: pointer;
  transition: background 125ms ease;
}

.agora-theme-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.agora-theme-icon {
  width: 16px;
  height: 16px;
  flex-shrink: 0;
}

.agora-user-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 10px;
  border-radius: var(--astryx-radius-element);
}

.agora-user-avatar {
  width: 34px;
  height: 34px;
  border-radius: var(--astryx-radius-full);
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  display: grid;
  place-items: center;
  font-size: 13px;
  font-weight: 600;
  flex-shrink: 0;
}

.agora-user-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  min-width: 0;
}

.agora-user-name {
  font-size: 13.5px;
  font-weight: 600;
}

.agora-user-handle {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.agora-shell[data-nav-mode='rail'] .agora-brand-text,
.agora-shell[data-nav-mode='rail'] .agora-nav-label,
.agora-shell[data-nav-mode='rail'] .agora-create-label,
.agora-shell[data-nav-mode='rail'] .agora-theme-label,
.agora-shell[data-nav-mode='rail'] .agora-user-meta {
  display: none;
}

.agora-shell[data-nav-mode='rail'] .agora-nav-item,
.agora-shell[data-nav-mode='rail'] .agora-theme-btn,
.agora-shell[data-nav-mode='rail'] .agora-user-chip {
  justify-content: center;
  padding: 0;
  width: 40px;
  height: 40px;
}

.agora-shell[data-nav-mode='rail'] .agora-create-btn {
  width: 40px;
  height: 40px;
  padding: 0;
}

.agora-main {
  min-width: 0;
  min-height: 100vh;
}

.agora-shell[data-flush='true'] .agora-main {
  height: 100vh;
  min-height: 0;
  overflow: hidden;
}

.agora-mobile-nav {
  display: none;
}

@media (max-width: 1199px) {
  .agora-shell,
  .agora-shell[data-nav-mode='compact'] {
    grid-template-columns: 68px minmax(0, 1fr);
  }

  .agora-sidenav-inner {
    align-items: center;
    padding: 16px 10px;
  }

  .agora-brand-text,
  .agora-nav-label,
  .agora-create-label,
  .agora-theme-label,
  .agora-user-meta {
    display: none;
  }

  .agora-nav-item,
  .agora-theme-btn,
  .agora-user-chip {
    justify-content: center;
    padding: 0;
    width: 44px;
  }

  .agora-create-btn {
    width: 42px;
    height: 42px;
    padding: 0;
  }
}

@media (max-width: 767px) {
  .agora-shell,
  .agora-shell[data-nav-mode='compact'],
  .agora-shell[data-nav-mode='rail'] {
    grid-template-columns: minmax(0, 1fr);
  }

  .agora-sidenav {
    display: none;
  }

  .agora-main {
    padding-bottom: 56px;
  }

  .agora-shell[data-flush='true'] .agora-main {
    height: calc(100vh - 56px);
    padding-bottom: 0;
  }

  .agora-mobile-nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    height: 56px;
    display: grid;
    grid-template-columns: repeat(4, 1fr);
    background: var(--agora-bg);
    border-top: 1px solid var(--agora-border);
    z-index: 40;
  }

  .agora-mobile-nav-item {
    display: flex;
    flex-direction: column;
    align-items: center;
    justify-content: center;
    gap: 2px;
    text-decoration: none;
    color: var(--astryx-color-text-secondary);
    font-size: 11px;
    font-weight: 500;
  }

  .agora-mobile-nav-item svg {
    width: 20px;
    height: 20px;
  }

  .agora-mobile-nav-item.is-active {
    color: var(--astryx-color-text-primary);
    font-weight: 600;
  }
}
</style>
