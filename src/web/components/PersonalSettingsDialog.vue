<script setup lang="ts">
import type { SavedModelEntry, SupportedModelProvider } from '../../core/db/types'
import { computed, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  closePersonalSettings,
  fetchModelsDevCatalog,
  mergeCatalogModels,
  personalSettingsInitialProvider,
  personalSettingsOpen,
  useModelSettingsActions,
  useModelSettingsQuery,
  type CatalogModelItem,
} from '../composables/useModelsDev'
import { pushToast } from '../composables/useToast'

const { t } = useI18n()
const { settings } = useModelSettingsQuery()
const { saveCredential, deleteCredential, savePreferences } = useModelSettingsActions()

const selectedProvider = ref<SupportedModelProvider>('opencode-go')
const apiKeyInput = ref('')
const savingKey = ref(false)
const modelSearch = ref('')
const loadingCatalog = ref(false)
const liveCatalog = ref<CatalogModelItem[]>([])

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
    .slice(0, 60)
})

const savedModels = computed<SavedModelEntry[]>(() => settings.value?.savedModels ?? [])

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

watch(personalSettingsOpen, (open) => {
  if (open) {
    if (personalSettingsInitialProvider.value) {
      selectedProvider.value = personalSettingsInitialProvider.value
    } else if (settings.value?.defaultProvider) {
      selectedProvider.value = settings.value.defaultProvider
    }
    apiKeyInput.value = ''
    void loadCatalog(false)
  }
})

onMounted(() => {
  if (personalSettingsOpen.value) {
    void loadCatalog(false)
  }
})

async function handleSaveKey() {
  const key = apiKeyInput.value.trim()
  if (!key) return
  savingKey.value = true
  try {
    await saveCredential(selectedProvider.value, key)
    apiKeyInput.value = ''
    pushToast({ message: t('settings.keySaved'), tone: 'success' })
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
  if (tokens >= 1_000_000)
    return `${(tokens / 1_000_000).toFixed(tokens % 1_000_000 === 0 ? 0 : 1)}M`
  return `${Math.round(tokens / 1000)}K`
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="personalSettingsOpen"
      class="settings-backdrop"
      role="dialog"
      aria-modal="true"
      :aria-label="t('settings.title')"
      @click.self="closePersonalSettings"
    >
      <div class="settings-modal">
        <header class="settings-head">
          <div>
            <h2>{{ t('settings.title') }}</h2>
            <p>{{ t('settings.subtitle') }}</p>
          </div>
          <button
            type="button"
            class="settings-close-btn"
            :aria-label="t('drawer.closeLabel')"
            @click="closePersonalSettings"
          >
            ×
          </button>
        </header>

        <div class="settings-body">
          <!-- Provider selector -->
          <section class="settings-section">
            <div class="section-label-row">
              <h3>{{ t('settings.providerSection') }}</h3>
              <button
                type="button"
                class="subtle-action-btn"
                :disabled="loadingCatalog"
                @click="loadCatalog(true)"
              >
                {{
                  loadingCatalog ? t('settings.refreshingCatalog') : t('settings.refreshCatalog')
                }}
              </button>
            </div>

            <div class="provider-tabs" role="tablist">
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

            <!-- API Key input -->
            <div v-if="currentProviderInfo" class="credential-box">
              <div class="credential-status">
                <span v-if="currentProviderInfo.userConfigured" class="status-pill is-ok">
                  {{ t('settings.userKeyConfigured', { hint: currentProviderInfo.keyHint }) }}
                </span>
                <span v-else-if="currentProviderInfo.envConfigured" class="status-pill is-env">
                  {{ t('settings.envKeyConfigured') }}
                </span>
                <span v-else class="status-pill is-missing">
                  {{ t('settings.keyMissing') }}
                </span>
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
            </div>
          </section>

          <!-- Dynamic models.dev browser for selected provider -->
          <section class="settings-section">
            <div class="section-label-row">
              <h3>
                {{
                  t('settings.catalogSection', {
                    provider: currentProviderInfo?.label ?? selectedProvider,
                  })
                }}
              </h3>
              <span class="catalog-source-tag">models.dev</span>
            </div>

            <input
              v-model="modelSearch"
              type="search"
              class="model-search-input"
              :placeholder="t('settings.searchModelsPlaceholder')"
            />

            <div class="model-list">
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
                    :class="{ 'is-active': isSaved(m.provider, m.id) }"
                    @click="toggleSavedModel(m)"
                  >
                    {{
                      isSaved(m.provider, m.id) ? t('settings.saved') : t('settings.addToLibrary')
                    }}
                  </button>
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
        </div>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.settings-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.52);
  backdrop-filter: blur(4px);
  display: grid;
  place-items: center;
  padding: 20px;
}

.settings-modal {
  width: 100%;
  max-width: 680px;
  max-height: min(84vh, 760px);
  display: flex;
  flex-direction: column;
  border-radius: 16px;
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
  box-shadow: var(--astryx-shadow-high);
  overflow: hidden;
}

.settings-head {
  padding: 18px 22px 14px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
}

.settings-head h2 {
  margin: 0;
  font-size: 17px;
  font-weight: 700;
}

.settings-head p {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.settings-close-btn {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
}

.settings-close-btn:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.settings-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 22px 22px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.settings-section {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.section-label-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.section-label-row h3 {
  margin: 0;
  font-size: 13.5px;
  font-weight: 600;
}

.subtle-action-btn {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12.5px;
  cursor: pointer;
  padding: 4px 8px;
  border-radius: var(--astryx-radius-element);
}

.subtle-action-btn:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.provider-tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
}

.provider-tab {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 12px;
  border: 1px solid var(--agora-border);
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.provider-tab.is-active {
  background: var(--agora-neutral);
  border-color: var(--astryx-color-border-emphasized);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.provider-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
}

.provider-dot.is-ready {
  background: var(--astryx-color-success);
}

.provider-dot.is-empty {
  background: var(--astryx-color-text-disabled);
}

.credential-box {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 14px;
  border-radius: var(--astryx-radius-container);
  background: var(--agora-surface-subtle);
}

.credential-status {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12.5px;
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
  gap: 8px;
}

.credential-form input,
.model-search-input {
  flex: 1;
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--agora-border);
  border-radius: var(--astryx-radius-element);
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
  outline: none;
}

.primary-btn {
  height: 36px;
  padding: 0 14px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.primary-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.catalog-source-tag {
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
  padding: 2px 7px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
}

.model-list {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 300px;
  overflow-y: auto;
  padding-right: 4px;
}

.model-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-surface-subtle);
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
  height: 28px;
  padding: 0 10px;
  border: none;
  border-radius: var(--astryx-radius-element);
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
  padding: 20px;
  text-align: center;
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}
</style>
