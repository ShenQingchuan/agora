<script setup lang="ts">
import { useQueryCache } from '@pinia/colada'
import {
  Bookmark,
  Bot,
  CirclePlus,
  Compass,
  Home,
  Monitor,
  Moon,
  PanelLeftClose,
  Settings,
  Sidebar,
  Sun,
} from 'kubai-icons-vue/duotone'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AgoraLogo from '../components/AgoraLogo.vue'
import ConnectorReauthNotice from '../components/connectors/ConnectorReauthNotice.vue'
import { signOut, useAuthSession } from '../composables/useAuth'
import { openPersonalSettings } from '../composables/useModelsDev'
import { useLocale } from '../i18n'
import { type NavTabKey, scheduleIdleTabWarmup, warmNavTab } from '../utils/tabWarmup'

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
const router = useRouter()
const queryCache = useQueryCache()
const session = useAuthSession()

function handleWarmTab(tab: NavTabKey) {
  warmNavTab(tab, queryCache)
}
const { t } = useI18n()
const { toggleLocale, currentLocale } = useLocale()
const SIDENAV_COLLAPSED_KEY = 'agora-sidenav-collapsed'
const colorScheme = ref<'system' | 'light' | 'dark'>('system')
const userCollapsed = ref(false)
const userMenuOpen = ref(false)
const userMenuRef = ref<HTMLElement | null>(null)

const userName = computed(() => session.value.data?.user?.name || 'Agora')
const userEmail = computed(() => session.value.data?.user?.email || '')
const userInitial = computed(() => userName.value.trim().slice(0, 1).toUpperCase() || 'A')

function toggleUserMenu() {
  userMenuOpen.value = !userMenuOpen.value
}

function handleOpenSettings() {
  userMenuOpen.value = false
  openPersonalSettings()
}

async function handleSignOut() {
  userMenuOpen.value = false
  await signOut()
  router.replace('/login')
}

function handleDocumentClick(event: MouseEvent) {
  if (!userMenuOpen.value) return
  const target = event.target as Node | null
  if (userMenuRef.value && target && !userMenuRef.value.contains(target)) {
    userMenuOpen.value = false
  }
}

function handleDocumentKeydown(event: KeyboardEvent) {
  if (event.key === 'Escape' && userMenuOpen.value) {
    userMenuOpen.value = false
  }
}

const navItems = computed(
  () =>
    [
      { key: 'feed', label: t('nav.feed'), to: '/' },
      { key: 'bots', label: t('nav.bots'), to: '/bots' },
      { key: 'discover', label: t('nav.discover'), to: '/discover' },
      { key: 'bookmarks', label: t('nav.bookmarks'), to: '/bookmarks' },
    ] as const,
)

function isActive(key: 'feed' | 'bots' | 'discover' | 'bookmarks'): boolean {
  if (key === 'feed') return route.path === '/'
  if (key === 'bots') return route.path.startsWith('/bots')
  if (key === 'discover') return route.path.startsWith('/discover')
  if (key === 'bookmarks') return route.path.startsWith('/bookmarks')
  return false
}

const canToggleSidenav = computed(() => !props.collapsed)

const navMode = computed(() => {
  if (props.collapsed || userCollapsed.value) return 'rail'
  if (props.compact) return 'compact'
  return 'full'
})

function toggleSidenav() {
  if (props.collapsed) return
  userCollapsed.value = !userCollapsed.value
  try {
    localStorage.setItem(SIDENAV_COLLAPSED_KEY, userCollapsed.value ? '1' : '0')
  } catch {
    // ignore storage quota errors
  }
}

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
  if (colorScheme.value === 'light') return t('nav.themeLight')
  if (colorScheme.value === 'dark') return t('nav.themeDark')
  return t('nav.themeSystem')
})

onMounted(() => {
  try {
    const saved = localStorage.getItem('agora-color-scheme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      applyColorScheme(saved)
    }
    if (localStorage.getItem(SIDENAV_COLLAPSED_KEY) === '1') {
      userCollapsed.value = true
    }
  } catch {
    // ignore
  }
  document.addEventListener('click', handleDocumentClick)
  document.addEventListener('keydown', handleDocumentKeydown)
  scheduleIdleTabWarmup(queryCache, route.path)
})

onBeforeUnmount(() => {
  document.removeEventListener('click', handleDocumentClick)
  document.removeEventListener('keydown', handleDocumentKeydown)
})
</script>

<template>
  <div class="agora-shell" :data-nav-mode="navMode" :data-flush="flushMain ? 'true' : 'false'">
    <aside class="agora-sidenav" :aria-label="t('nav.mainLabel')">
      <div class="agora-sidenav-inner">
        <div class="agora-brand-row">
          <RouterLink to="/" class="agora-brand-link" title="Agora">
            <AgoraLogo :size="28" />
            <span class="agora-brand-text">Agora</span>
          </RouterLink>
          <button
            v-if="canToggleSidenav"
            type="button"
            class="agora-collapse-btn"
            :title="navMode === 'rail' ? t('nav.expandSidebar') : t('nav.collapseSidebar')"
            :aria-label="navMode === 'rail' ? t('nav.expandSidebar') : t('nav.collapseSidebar')"
            @click="toggleSidenav"
          >
            <Sidebar v-if="navMode === 'rail'" :size="18" color="currentColor" trigger="parent" />
            <PanelLeftClose v-else :size="18" color="currentColor" trigger="parent" />
          </button>
        </div>

        <nav class="agora-nav-list">
          <RouterLink
            v-for="item in navItems"
            :key="item.key"
            :to="item.to"
            class="agora-nav-item"
            :class="{ 'is-active': isActive(item.key) }"
            :title="item.label"
            :aria-current="isActive(item.key) ? 'page' : undefined"
            @mouseenter="handleWarmTab(item.key)"
            @pointerdown="handleWarmTab(item.key)"
          >
            <Home
              v-if="item.key === 'feed'"
              class="agora-nav-icon"
              :size="20"
              color="currentColor"
              trigger="parent"
            />
            <Bot
              v-else-if="item.key === 'bots'"
              class="agora-nav-icon"
              :size="20"
              color="currentColor"
              trigger="parent"
            />
            <Compass
              v-else-if="item.key === 'discover'"
              class="agora-nav-icon"
              :size="20"
              color="currentColor"
              trigger="parent"
            />
            <Bookmark
              v-else
              class="agora-nav-icon"
              :size="20"
              color="currentColor"
              trigger="parent"
            />
            <span class="agora-nav-label">{{ item.label }}</span>
          </RouterLink>
        </nav>

        <div class="agora-nav-actions">
          <RouterLink to="/bots/new" class="agora-create-btn" :title="t('nav.createBot')">
            <CirclePlus class="agora-plus-icon" :size="19" color="currentColor" trigger="parent" />
            <span class="agora-create-label">{{ t('nav.createBot') }}</span>
          </RouterLink>
        </div>

        <div ref="userMenuRef" class="agora-sidenav-footer">
          <div
            v-if="userMenuOpen"
            class="agora-user-popover"
            role="menu"
            :aria-label="t('nav.accountMenu')"
          >
            <div class="popover-user-head">
              <div class="popover-user-name">{{ userName }}</div>
              <div v-if="userEmail" class="popover-user-email">{{ userEmail }}</div>
            </div>

            <div class="popover-divider" />

            <div class="popover-theme-block">
              <span class="popover-section-label">{{ t('nav.appearance') }}</span>
              <div class="popover-theme-segment" role="group" :aria-label="t('nav.appearance')">
                <button
                  type="button"
                  class="popover-seg-btn"
                  :class="{ 'is-active': colorScheme === 'system' }"
                  :title="t('nav.themeSystem')"
                  @click="applyColorScheme('system')"
                >
                  <Monitor :size="15" color="currentColor" trigger="parent" />
                </button>
                <button
                  type="button"
                  class="popover-seg-btn"
                  :class="{ 'is-active': colorScheme === 'light' }"
                  :title="t('nav.themeLight')"
                  @click="applyColorScheme('light')"
                >
                  <Sun :size="15" color="currentColor" trigger="parent" />
                </button>
                <button
                  type="button"
                  class="popover-seg-btn"
                  :class="{ 'is-active': colorScheme === 'dark' }"
                  :title="t('nav.themeDark')"
                  @click="applyColorScheme('dark')"
                >
                  <Moon :size="15" color="currentColor" trigger="parent" />
                </button>
              </div>
            </div>

            <button type="button" class="popover-item" role="menuitem" @click="toggleLocale">
              <span class="popover-item-label">{{ t('nav.language') }}</span>
              <span class="popover-item-value">{{
                currentLocale === 'zh-CN' ? '简体中文' : 'English'
              }}</span>
            </button>

            <button type="button" class="popover-item" role="menuitem" @click="handleOpenSettings">
              <span class="popover-item-label">{{ t('nav.settings') }}</span>
            </button>

            <div class="popover-divider" />

            <button
              type="button"
              class="popover-item is-danger"
              role="menuitem"
              @click="handleSignOut"
            >
              <span class="popover-item-label">{{ t('nav.signOut') }}</span>
            </button>
          </div>

          <button
            type="button"
            class="agora-user-chip"
            :class="{ 'is-open': userMenuOpen }"
            :aria-expanded="userMenuOpen"
            aria-haspopup="menu"
            :title="t('nav.accountMenu')"
            @click="toggleUserMenu"
          >
            <span class="agora-user-avatar" aria-hidden="true">{{ userInitial }}</span>
            <div class="agora-user-meta">
              <span class="agora-user-name">{{ userName }}</span>
              <span class="agora-user-handle">{{ userEmail }}</span>
            </div>
          </button>
        </div>
      </div>
    </aside>

    <main class="agora-main">
      <slot />
    </main>

    <ConnectorReauthNotice />

    <nav class="agora-mobile-nav" :aria-label="t('nav.mobileLabel')">
      <RouterLink
        v-for="item in navItems"
        :key="item.key"
        :to="item.to"
        class="agora-mobile-nav-item"
        :class="{ 'is-active': isActive(item.key) }"
        :aria-current="isActive(item.key) ? 'page' : undefined"
        @pointerdown="handleWarmTab(item.key)"
      >
        <Home v-if="item.key === 'feed'" :size="20" color="currentColor" trigger="parent" />
        <Bot v-else-if="item.key === 'bots'" :size="20" color="currentColor" trigger="parent" />
        <Compass
          v-else-if="item.key === 'discover'"
          :size="20"
          color="currentColor"
          trigger="parent"
        />
        <Bookmark v-else :size="20" color="currentColor" trigger="parent" />
        <span>{{ item.label }}</span>
      </RouterLink>

      <RouterLink
        to="/settings"
        class="agora-mobile-nav-item"
        :class="{ 'is-active': route.path.startsWith('/settings') }"
        :aria-current="route.path.startsWith('/settings') ? 'page' : undefined"
        @pointerdown="handleWarmTab('settings')"
      >
        <Settings :size="20" color="currentColor" trigger="parent" />
        <span>{{ t('nav.settings') }}</span>
      </RouterLink>
    </nav>
  </div>
</template>

<style scoped>
.agora-shell {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 236px minmax(0, 1fr);
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
}

.agora-shell[data-nav-mode='compact'] {
  grid-template-columns: 216px minmax(0, 1fr);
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
  z-index: 30;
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

.agora-brand-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  margin-bottom: 12px;
}

.agora-brand-link {
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 0 10px;
  border-radius: var(--astryx-radius-element);
  text-decoration: none;
  color: var(--astryx-color-text-primary);
}

.agora-collapse-btn {
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--agora-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background-color 125ms ease,
    color 125ms ease;
}

.agora-collapse-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.agora-shell[data-nav-mode='rail'] .agora-brand-row {
  flex-direction: column;
  align-items: center;
  gap: 10px;
  margin-bottom: 8px;
}

.agora-shell[data-nav-mode='rail'] .agora-brand-link {
  padding: 0;
}

.agora-shell[data-nav-mode='rail'] .agora-collapse-btn {
  width: 36px;
  height: 36px;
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

.agora-nav-item:focus {
  outline: none;
}

.agora-nav-item:focus-visible {
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: 2px;
}

.agora-nav-item.is-active {
  color: var(--astryx-color-text-primary);
  background: var(--agora-neutral);
  font-weight: 600;
}

.agora-nav-icon {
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
  height: 38px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  text-decoration: none;
  font-size: 13.5px;
  font-weight: 600;
  transition: background-color 140ms ease;
}

.agora-create-btn:hover {
  background: var(--agora-overlay-hover);
}

.agora-plus-icon {
  flex-shrink: 0;
}

.agora-sidenav-footer {
  margin-top: auto;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.agora-footer-controls {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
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
  flex: 1;
  min-width: 0;
}

.agora-theme-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.agora-theme-icon {
  flex-shrink: 0;
}

.agora-lang-btn {
  height: 30px;
  min-width: 38px;
  padding: 0 8px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
  transition:
    background 125ms ease,
    color 125ms ease;
}

.agora-lang-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.agora-user-chip {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 125ms ease;
}

.agora-user-chip:hover,
.agora-user-chip.is-open {
  background: var(--agora-overlay-hover);
}

.agora-sidenav-footer {
  position: relative;
}

.agora-user-popover {
  position: absolute;
  left: 0;
  bottom: calc(100% + 8px);
  width: 232px;
  padding: 6px;
  border-radius: 14px;
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
  box-shadow: var(--astryx-shadow-high);
  display: flex;
  flex-direction: column;
  gap: 2px;
  z-index: 60;
}

.popover-user-head {
  padding: 8px 10px 6px;
}

.popover-user-name {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.popover-user-email {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.popover-divider {
  height: 1px;
  margin: 4px 6px;
  background: var(--agora-border);
}

.popover-theme-block {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding: 6px 10px;
}

.popover-section-label {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.popover-theme-segment {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 2px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
}

.popover-seg-btn {
  width: 28px;
  height: 26px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.popover-seg-btn.is-active {
  background: var(--agora-bg);
  box-shadow: var(--astryx-shadow-low);
}

.popover-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  height: 36px;
  padding: 0 10px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13.5px;
  text-align: left;
  cursor: pointer;
  transition: background-color 120ms ease;
}

.popover-item:hover {
  background: var(--agora-overlay-hover);
}

.popover-item-label {
  flex: 1;
}

.popover-item-value {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.popover-item.is-danger {
  color: var(--astryx-color-text-error);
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

.agora-shell[data-nav-mode='rail'] .agora-footer-controls {
  flex-direction: column;
  gap: 4px;
}

.agora-shell[data-nav-mode='rail'] .agora-nav-item {
  justify-content: center;
  padding: 0;
  width: 40px;
  height: 40px;
}

.agora-shell[data-nav-mode='rail'] .agora-user-chip {
  justify-content: center;
  padding: 0;
  width: 42px;
  height: 42px;
  border-radius: 9999px;
}

.agora-shell[data-nav-mode='rail'] .agora-create-btn {
  width: 38px;
  height: 38px;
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
  .agora-user-meta,
  .agora-collapse-btn {
    display: none;
  }

  .agora-footer-controls {
    flex-direction: column;
    gap: 4px;
  }

  .agora-nav-item {
    justify-content: center;
    padding: 0;
    width: 44px;
  }

  .agora-user-chip {
    justify-content: center;
    padding: 0;
    width: 42px;
    height: 42px;
    border-radius: 9999px;
  }

  .agora-create-btn {
    width: 38px;
    height: 38px;
    padding: 0;
  }
}

@media (max-height: 520px) and (min-width: 768px) {
  .agora-sidenav-inner {
    padding: 8px 6px;
    gap: 4px;
    overflow-y: auto;
    scrollbar-width: none;
  }

  .agora-sidenav-inner::-webkit-scrollbar {
    display: none;
  }

  .agora-brand-link {
    margin-bottom: 4px;
    padding: 0;
  }

  .agora-nav-list {
    gap: 2px;
  }

  .agora-nav-item {
    height: 36px;
    width: 36px;
  }

  .agora-create-btn {
    width: 34px;
    height: 34px;
  }

  .agora-user-chip {
    width: 36px;
    height: 36px;
  }

  .agora-user-avatar {
    width: 32px;
    height: 32px;
    font-size: 13px;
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
    padding-bottom: calc(56px + env(safe-area-inset-bottom, 0px));
  }

  .agora-shell[data-flush='true'] .agora-main {
    height: calc(100vh - 56px - env(safe-area-inset-bottom, 0px));
    padding-bottom: 0;
  }

  .agora-mobile-nav {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    min-height: 56px;
    padding-bottom: env(safe-area-inset-bottom, 0px);
    display: grid;
    grid-template-columns: repeat(5, 1fr);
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
    user-select: none;
    -webkit-user-select: none;
    -webkit-touch-callout: none;
    transition:
      color 120ms ease,
      transform 100ms ease;
  }

  .agora-mobile-nav-item:active {
    transform: scale(0.94);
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
