<script setup lang="ts">
import type { SelectorOption } from '@astryx-vue/core'
import { Selector } from '@astryx-vue/core'
import type { SavedModelEntry, SupportedModelProvider } from '../../core/db/types'
import {
  Cpu,
  KeyCard,
  Monitor,
  Moon,
  RotateCw,
  Search,
  Settings,
  Sun,
} from 'kubai-icons-vue/duotone'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import { authClient, useAuthSession } from '../composables/useAuth'
import {
  fetchModelsDevCatalog,
  mergeCatalogModels,
  useModelSettingsActions,
  useModelSettingsQuery,
  type CatalogModelItem,
} from '../composables/useModelsDev'
import { pushToast } from '../composables/useToast'
import { useLocale } from '../i18n'

type SettingsTab = 'general' | 'account' | 'models'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const { currentLocale, setLocale } = useLocale()
const session = useAuthSession()

const languageOptions: SelectorOption[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en', label: 'English' },
]

function handleLanguageChange(value: string | number | null | undefined) {
  if (value === 'zh-CN' || value === 'en') {
    setLocale(value)
  }
}

const { settings } = useModelSettingsQuery()
const { saveCredential, deleteCredential, savePreferences } = useModelSettingsActions()

function parseTab(raw: unknown): SettingsTab {
  if (raw === 'general' || raw === 'account' || raw === 'models') return raw
  return 'models'
}

const activeTab = ref<SettingsTab>(parseTab(route.query.tab))
const colorScheme = ref<'system' | 'light' | 'dark'>('system')

const selectedProvider = ref<SupportedModelProvider>(
  (route.query.provider as SupportedModelProvider) || 'opencode-go',
)
const apiKeyInput = ref('')
const savingKey = ref(false)
const modelSearch = ref('')
const loadingCatalog = ref(false)
const liveCatalog = ref<CatalogModelItem[]>([])

interface UsageWindow {
  status?: string
  percent?: number
  resetsAt?: string
}

interface OpenCodeUsage {
  rolling?: UsageWindow
  weekly?: UsageWindow
  monthly?: UsageWindow
}

const opencodeUsage = ref<OpenCodeUsage | null>(null)
const loadingUsage = ref(false)

async function loadOpenCodeUsage() {
  if (selectedProvider.value !== 'opencode-go') return
  loadingUsage.value = true
  try {
    const res = await fetch('/api/settings/usage/opencode-go', { credentials: 'include' })
    if (!res.ok) {
      opencodeUsage.value = null
      return
    }
    const data = (await res.json()) as { available?: boolean; usage?: OpenCodeUsage | null }
    opencodeUsage.value = data.available && data.usage ? data.usage : null
  } catch {
    opencodeUsage.value = null
  } finally {
    loadingUsage.value = false
  }
}

const usageItems = computed(() => {
  const u = opencodeUsage.value
  if (!u) return []
  const rows: Array<{ key: string; label: string; percent: number; resetsAt?: string }> = []
  if (u.rolling && typeof u.rolling.percent === 'number') {
    rows.push({
      key: 'rolling',
      label: t('settings.usageRolling'),
      percent: Math.max(0, Math.min(100, Math.round(u.rolling.percent))),
      resetsAt: u.rolling.resetsAt,
    })
  }
  if (u.weekly && typeof u.weekly.percent === 'number') {
    rows.push({
      key: 'weekly',
      label: t('settings.usageWeekly'),
      percent: Math.max(0, Math.min(100, Math.round(u.weekly.percent))),
      resetsAt: u.weekly.resetsAt,
    })
  }
  if (u.monthly && typeof u.monthly.percent === 'number') {
    rows.push({
      key: 'monthly',
      label: t('settings.usageMonthly'),
      percent: Math.max(0, Math.min(100, Math.round(u.monthly.percent))),
      resetsAt: u.monthly.resetsAt,
    })
  }
  return rows
})

function formatResetTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}

const userName = computed(() => session.value.data?.user?.name || 'Agora')
const userEmail = computed(() => session.value.data?.user?.email || '')
const userInitial = computed(() => userName.value.trim().slice(0, 1).toUpperCase() || 'A')

const providers = computed(() => settings.value?.providers ?? [])
const currentProviderInfo = computed(() =>
  providers.value.find((p) => p.provider === selectedProvider.value),
)
const mergedCatalog = computed(() =>
  mergeCatalogModels(liveCatalog.value, settings.value?.fallbackCatalog ?? []),
)
const filteredModels = computed(() => {
  const q = modelSearch.value.trim().toLowerCase()
  return mergedCatalog.value
    .filter((m) => m.provider === selectedProvider.value)
    .filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
    .slice(0, 80)
})
const savedModels = computed<SavedModelEntry[]>(() => settings.value?.savedModels ?? [])

watch(
  () => route.query.tab,
  (tab) => {
    if (tab) activeTab.value = parseTab(tab)
  },
)

function selectTab(tab: SettingsTab) {
  activeTab.value = tab
  router.replace({ query: { ...route.query, tab } })
}

function handleClose() {
  if (window.history.length > 1) {
    router.back()
  } else {
    router.push('/')
  }
}

function applyColorScheme(mode: 'system' | 'light' | 'dark') {
  colorScheme.value = mode
  document.documentElement.style.colorScheme = mode === 'system' ? 'light dark' : mode
  try {
    localStorage.setItem('agora-color-scheme', mode)
  } catch {
    // ignore
  }
}

async function handleSignOut() {
  await authClient.signOut()
  router.replace('/login')
}

function isSaved(provider: SupportedModelProvider, modelId: string): boolean {
  return savedModels.value.some((m) => m.provider === provider && m.modelId === modelId)
}

function isDefault(provider: SupportedModelProvider, modelId: string): boolean {
  return settings.value?.defaultProvider === provider && settings.value?.defaultModelId === modelId
}

async function loadCatalog(force = false) {
  loadingCatalog.value = true
  try {
    liveCatalog.value = await fetchModelsDevCatalog(force)
  } finally {
    loadingCatalog.value = false
  }
}

async function handleSaveKey() {
  const key = apiKeyInput.value.trim()
  if (!key) return
  savingKey.value = true
  try {
    await saveCredential(selectedProvider.value, key)
    apiKeyInput.value = ''
    pushToast({ message: t('settings.keySaved'), tone: 'success' })
    void loadOpenCodeUsage()
  } catch {
    pushToast({ message: t('settings.keySaveFailed'), tone: 'error' })
  } finally {
    savingKey.value = false
  }
}

async function handleDeleteKey() {
  savingKey.value = true
  try {
    await deleteCredential(selectedProvider.value)
    pushToast({ message: t('settings.keyRemoved'), tone: 'info' })
    void loadOpenCodeUsage()
  } finally {
    savingKey.value = false
  }
}

async function toggleSavedModel(item: CatalogModelItem) {
  const exists = isSaved(item.provider, item.id)
  const next = exists
    ? savedModels.value.filter((m) => !(m.provider === item.provider && m.modelId === item.id))
    : [...savedModels.value, { provider: item.provider, modelId: item.id, name: item.name }]
  await savePreferences({ savedModels: next })
}

async function setGlobalDefault(provider: SupportedModelProvider, modelId: string, name: string) {
  const nextSaved = isSaved(provider, modelId)
    ? savedModels.value
    : [...savedModels.value, { provider, modelId, name }]
  await savePreferences({
    defaultProvider: provider,
    defaultModelId: modelId,
    savedModels: nextSaved,
  })
  pushToast({ message: t('settings.defaultUpdated', { model: name }), tone: 'success' })
}

function formatContextWindow(tokens?: number): string {
  if (!tokens) return ''
  if (tokens >= 1_000_000) {
    return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`
  }
  return `${Math.round(tokens / 1000)}K`
}

onMounted(() => {
  try {
    const saved = localStorage.getItem('agora-color-scheme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      colorScheme.value = saved
    }
  } catch {
    // ignore
  }
  void loadCatalog(false)
  void loadOpenCodeUsage()
})
</script>

<template>
  <div class="settings-page">
    <aside class="settings-nav" :aria-label="t('settings.title')">
      <nav class="settings-nav-list">
        <button
          type="button"
          class="settings-nav-item"
          :class="{ 'is-active': activeTab === 'general' }"
          @click="selectTab('general')"
        >
          <Settings :size="16" color="currentColor" trigger="parent" />
          <span>{{ t('settings.navGeneral') }}</span>
        </button>

        <button
          type="button"
          class="settings-nav-item"
          :class="{ 'is-active': activeTab === 'account' }"
          @click="selectTab('account')"
        >
          <KeyCard :size="16" color="currentColor" trigger="parent" />
          <span>{{ t('settings.navAccount') }}</span>
        </button>

        <button
          type="button"
          class="settings-nav-item"
          :class="{ 'is-active': activeTab === 'models' }"
          @click="selectTab('models')"
        >
          <Cpu :size="16" color="currentColor" trigger="parent" />
          <span>{{ t('settings.navModels') }}</span>
        </button>
      </nav>
      <button
        type="button"
        class="settings-close-btn is-mobile-close"
        :aria-label="t('drawer.closeLabel')"
        @click="handleClose"
      >
        ×
      </button>
    </aside>

    <main class="settings-main">
      <button
        type="button"
        class="settings-close-btn is-desktop-close"
        :aria-label="t('drawer.closeLabel')"
        @click="handleClose"
      >
        ×
      </button>

      <div class="settings-content">
        <!-- General -->
        <template v-if="activeTab === 'general'">
          <h1 class="settings-title">{{ t('settings.navGeneral') }}</h1>

          <section class="settings-group">
            <div class="settings-card">
              <div class="settings-card-row">
                <div class="settings-card-copy">
                  <div class="settings-card-title">{{ t('nav.appearance') }}</div>
                </div>
                <div class="theme-segment" role="group" :aria-label="t('nav.appearance')">
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ 'is-active': colorScheme === 'system' }"
                    @click="applyColorScheme('system')"
                  >
                    <Monitor :size="14" color="currentColor" trigger="parent" />
                    <span>{{ t('nav.themeSystem') }}</span>
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ 'is-active': colorScheme === 'light' }"
                    @click="applyColorScheme('light')"
                  >
                    <Sun :size="14" color="currentColor" trigger="parent" />
                    <span>{{ t('nav.themeLight') }}</span>
                  </button>
                  <button
                    type="button"
                    class="seg-btn"
                    :class="{ 'is-active': colorScheme === 'dark' }"
                    @click="applyColorScheme('dark')"
                  >
                    <Moon :size="14" color="currentColor" trigger="parent" />
                    <span>{{ t('nav.themeDark') }}</span>
                  </button>
                </div>
              </div>

              <div class="settings-card-divider" />

              <div class="settings-card-row">
                <div class="settings-card-copy">
                  <div class="settings-card-title">{{ t('nav.language') }}</div>
                </div>
                <div class="settings-lang-select">
                  <Selector
                    :model-value="currentLocale"
                    :options="languageOptions"
                    size="sm"
                    @update:model-value="handleLanguageChange"
                  />
                </div>
              </div>
            </div>
          </section>
        </template>

        <!-- Account -->
        <template v-else-if="activeTab === 'account'">
          <h1 class="settings-title">{{ t('settings.navAccount') }}</h1>

          <section class="settings-group">
            <h2 class="settings-group-label">{{ t('settings.profileSection') }}</h2>
            <div class="settings-card">
              <div class="settings-card-row">
                <div class="account-profile">
                  <span class="account-avatar" aria-hidden="true">{{ userInitial }}</span>
                  <div class="settings-card-copy">
                    <div class="settings-card-title">{{ userName }}</div>
                    <div class="settings-card-sub">
                      {{ t('settings.accountPersonal') }} · {{ userEmail }}
                    </div>
                  </div>
                </div>
                <button type="button" class="pill-btn" @click="handleSignOut">
                  {{ t('nav.signOut') }}
                </button>
              </div>
            </div>
          </section>
        </template>

        <!-- Models & Credentials -->
        <template v-else>
          <h1 class="settings-title">{{ t('settings.navModels') }}</h1>

          <section class="settings-group">
            <h2 class="settings-group-label">{{ t('settings.providerSection') }}</h2>

            <div class="settings-card provider-tabpanel">
              <div class="provider-tabbar" role="tablist">
                <button
                  v-for="p in providers"
                  :key="p.provider"
                  type="button"
                  role="tab"
                  class="provider-tab"
                  :class="{ 'is-active': selectedProvider === p.provider }"
                  :aria-selected="selectedProvider === p.provider"
                  @click="selectedProvider = p.provider"
                >
                  <span
                    class="provider-dot"
                    :class="p.userConfigured || p.envConfigured ? 'is-ready' : 'is-empty'"
                  />
                  <span>{{ p.label }}</span>
                </button>
              </div>

              <div v-if="currentProviderInfo" class="credential-area">
                <div class="credential-status">
                  <div class="credential-label-row">
                    <span class="credential-field-label">API Key</span>
                    <span v-if="currentProviderInfo.userConfigured" class="status-badge">
                      {{ currentProviderInfo.keyHint }}
                    </span>
                  </div>

                  <button
                    v-if="currentProviderInfo.userConfigured"
                    type="button"
                    class="danger-link-btn"
                    :disabled="savingKey"
                    @click="handleDeleteKey"
                  >
                    {{ t('settings.removeKey') }}
                  </button>
                </div>

                <form class="credential-form" @submit.prevent="handleSaveKey">
                  <input
                    v-model="apiKeyInput"
                    type="password"
                    class="field-input"
                    autocomplete="off"
                    :placeholder="
                      t('settings.apiKeyPlaceholder', { provider: currentProviderInfo.label })
                    "
                  />
                  <button
                    type="submit"
                    class="primary-btn"
                    :disabled="savingKey || !apiKeyInput.trim()"
                  >
                    {{ t('settings.saveKey') }}
                  </button>
                </form>

                <div
                  v-if="selectedProvider === 'opencode-go' && usageItems.length > 0"
                  class="usage-section"
                >
                  <div class="usage-header">
                    <span class="usage-title">{{ t('settings.usageTitle') }}</span>
                  </div>
                  <div class="usage-grid">
                    <div v-for="item in usageItems" :key="item.key" class="usage-item">
                      <div class="usage-item-head">
                        <span class="usage-item-label">{{ item.label }}</span>
                        <span class="usage-item-pct">{{ item.percent }}%</span>
                      </div>
                      <div class="usage-bar-track">
                        <div class="usage-bar-fill" :style="{ width: `${item.percent}%` }" />
                      </div>
                      <span v-if="item.resetsAt" class="usage-reset">
                        {{ t('settings.usageResetsAt', { time: formatResetTime(item.resetsAt) }) }}
                      </span>
                    </div>
                  </div>
                </div>
              </div>
            </div>
          </section>

          <section class="settings-group">
            <div class="settings-group-head">
              <h2 class="settings-group-label">
                {{
                  t('settings.catalogSection', {
                    provider: currentProviderInfo?.label ?? selectedProvider,
                  })
                }}
              </h2>
              <div class="catalog-head-actions">
                <button
                  type="button"
                  class="subtle-link-btn"
                  :disabled="loadingCatalog"
                  @click="loadCatalog(true)"
                >
                  <RotateCw
                    class="refresh-icon"
                    :class="{ 'is-spinning': loadingCatalog }"
                    :size="13"
                    color="currentColor"
                    trigger="parent"
                  />
                  <span>
                    {{
                      loadingCatalog
                        ? t('settings.refreshingCatalog')
                        : t('settings.refreshCatalog')
                    }}
                  </span>
                </button>
              </div>
            </div>

            <div class="search-field-wrap">
              <Search
                class="search-field-icon"
                :size="15"
                color="var(--agora-icon-subtle)"
                trigger="none"
              />
              <input
                v-model="modelSearch"
                type="search"
                class="field-input search-field-input"
                :placeholder="t('settings.searchModelsPlaceholder')"
              />
            </div>

            <div class="model-list-card">
              <div v-for="m in filteredModels" :key="`${m.provider}:${m.id}`" class="model-row">
                <div class="model-meta">
                  <div class="model-name-line">
                    <span class="model-name">{{ m.name }}</span>
                    <span v-if="m.contextWindow" class="model-chip">
                      {{ formatContextWindow(m.contextWindow) }}
                    </span>
                    <span v-if="m.reasoning" class="model-chip">Reasoning</span>
                  </div>
                  <div class="model-id-line">
                    <span>{{ m.id }}</span>
                    <span v-if="m.costInput !== undefined && m.costOutput !== undefined">
                      · ${{ m.costInput }} / ${{ m.costOutput }}
                    </span>
                  </div>
                </div>

                <div class="model-actions">
                  <button
                    type="button"
                    class="row-btn"
                    :class="{ 'is-default': isDefault(m.provider, m.id) }"
                    @click="setGlobalDefault(m.provider, m.id, m.name)"
                  >
                    {{
                      isDefault(m.provider, m.id)
                        ? t('settings.currentDefault')
                        : t('settings.setDefault')
                    }}
                  </button>
                </div>
              </div>

              <div v-if="filteredModels.length === 0" class="model-empty">
                {{ t('settings.noModelsFound') }}
              </div>
            </div>
          </section>
        </template>
      </div>
    </main>
  </div>
</template>

<style scoped>
.settings-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 232px minmax(0, 1fr);
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
}

.settings-nav {
  border-right: 1px solid var(--agora-border);
  padding: 20px 12px;
}

.settings-nav-list {
  position: sticky;
  top: 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.settings-nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

.settings-nav-item:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.settings-nav-item.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.settings-main {
  position: relative;
  padding: 36px 48px 72px;
  min-width: 0;
}

.settings-close-btn {
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.settings-close-btn.is-desktop-close {
  position: fixed;
  top: 18px;
  right: 22px;
}

.settings-close-btn.is-mobile-close {
  display: none;
}

.settings-close-btn:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.settings-content {
  width: 100%;
  max-width: 720px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

.settings-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.settings-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.settings-group-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.settings-group-label {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--astryx-color-text-secondary);
}

.subtle-link-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  padding: 3px 8px;
  border-radius: 6px;
}

.subtle-link-btn:hover {
  color: var(--astryx-color-text-primary);
  background: var(--agora-overlay-hover);
}

.catalog-head-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.refresh-icon.is-spinning {
  animation: agora-spin 0.9s linear infinite;
}

@keyframes agora-spin {
  to {
    transform: rotate(360deg);
  }
}

.credential-label-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.credential-field-label {
  font-size: 13px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
}

.status-badge {
  font-family: var(--agora-font-mono);
  font-size: 11px;
  padding: 2px 7px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-secondary);
}

.settings-card {
  border: 1px solid var(--agora-border);
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
}

.settings-card-padded {
  padding: 16px 18px;
  display: flex;
  flex-direction: column;
  gap: 14px;
}

.settings-card-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
}

.settings-card-divider {
  height: 1px;
  margin: 0 18px;
  background: var(--agora-border);
}

.settings-card-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.settings-card-title {
  font-size: 14.5px;
  font-weight: 600;
}

.settings-card-sub {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.account-profile {
  display: flex;
  align-items: center;
  gap: 14px;
  min-width: 0;
}

.account-avatar {
  width: 44px;
  height: 44px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  display: grid;
  place-items: center;
  font-size: 16px;
  font-weight: 600;
  flex-shrink: 0;
}

.pill-btn {
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
}

.pill-btn:hover {
  background: var(--agora-overlay-hover);
}

.settings-lang-select {
  width: 148px;
}

.theme-segment {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9999px;
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
}

.seg-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.seg-btn.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.provider-tabpanel {
  display: flex;
  flex-direction: column;
}

.provider-tabbar {
  display: flex;
  align-items: center;
  gap: 20px;
  padding: 0 18px;
  border-bottom: 1px solid var(--agora-border);
  overflow-x: auto;
}

.provider-tab {
  position: relative;
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 44px;
  padding: 0 2px;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
  transition: color 120ms ease;
}

.provider-tab:hover {
  color: var(--astryx-color-text-primary);
}

.provider-tab.is-active {
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.provider-tab.is-active::after {
  content: '';
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--astryx-color-accent);
}

.provider-dot {
  width: 6px;
  height: 6px;
  border-radius: 9999px;
}

.provider-dot.is-ready {
  background: var(--astryx-color-success);
}

.provider-dot.is-empty {
  background: var(--astryx-color-text-disabled);
}

.credential-area {
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.credential-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 13px;
}

.credential-provider-title {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  flex-wrap: wrap;
}

.status-pill.is-ok,
.status-pill.is-env {
  color: var(--astryx-color-success);
  font-weight: 500;
}

.status-pill.is-missing {
  color: var(--astryx-color-text-secondary);
}

.danger-link-btn {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-error);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.credential-form {
  display: flex;
  align-items: center;
  gap: 8px;
}

.field-input {
  width: 100%;
  height: 40px;
  padding: 0 12px;
  border: 1px solid var(--agora-border);
  border-radius: 10px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13.5px;
  outline: none;
}

.field-input:focus {
  border-color: var(--astryx-color-border-emphasized);
}

.credential-form .field-input {
  flex: 1;
}

.search-field-wrap {
  position: relative;
  display: flex;
  align-items: center;
}

.search-field-icon {
  position: absolute;
  left: 12px;
  pointer-events: none;
}

.search-field-input {
  padding-left: 36px;
}

.primary-btn {
  height: 40px;
  padding: 0 16px;
  border: none;
  border-radius: 10px;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.primary-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.usage-section {
  margin-top: 4px;
  padding-top: 14px;
  border-top: 1px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.usage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.usage-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--astryx-color-text-secondary);
}

.usage-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.usage-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usage-item-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.usage-item-label {
  font-size: 12.5px;
  color: var(--astryx-color-text-primary);
}

.usage-item-pct {
  font-family: var(--agora-font-mono);
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.usage-bar-track {
  height: 5px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  overflow: hidden;
}

.usage-bar-fill {
  height: 100%;
  border-radius: 9999px;
  background: var(--astryx-color-accent);
  transition: width 220ms ease;
}

.usage-reset {
  font-size: 11px;
  color: var(--agora-text-muted);
}

@media (max-width: 640px) {
  .usage-grid {
    grid-template-columns: 1fr;
  }
}

.model-list-card {
  border: 1px solid var(--agora-border);
  border-radius: 14px;
  height: 420px;
  overflow-y: auto;
  background: var(--agora-surface-subtle);
}

.model-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border-bottom: 1px solid var(--agora-border);
}

.model-row:last-child {
  border-bottom: none;
}

.model-meta {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 3px;
}

.model-name-line {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-wrap: wrap;
}

.model-name {
  font-size: 13.5px;
  font-weight: 600;
}

.model-chip {
  font-family: var(--agora-font-mono);
  font-size: 10.5px;
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-secondary);
}

.model-id-line {
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.model-actions {
  display: flex;
  align-items: center;
  gap: 6px;
  flex-shrink: 0;
}

.row-btn {
  height: 30px;
  padding: 0 11px;
  border: none;
  border-radius: 8px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.row-btn.is-default {
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.model-empty {
  padding: 28px;
  text-align: center;
  font-size: 13.5px;
  color: var(--astryx-color-text-secondary);
}

@media (max-width: 767px) {
  .settings-page {
    grid-template-columns: 1fr;
  }

  .settings-nav {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    border-right: none;
    border-bottom: 1px solid var(--agora-border);
    padding: 10px 12px;
  }

  .settings-nav-list {
    position: static;
    flex-direction: row;
    overflow-x: auto;
    min-width: 0;
  }

  .settings-close-btn.is-desktop-close {
    display: none;
  }

  .settings-close-btn.is-mobile-close {
    display: inline-flex;
  }

  .settings-nav-item {
    width: auto;
    white-space: nowrap;
  }

  .settings-main {
    padding: 24px 16px 48px;
  }
}
</style>
