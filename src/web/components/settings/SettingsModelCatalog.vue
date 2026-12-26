<script setup lang="ts">
import type { SavedModelEntry, SupportedModelProvider } from '../../../core/db/types'
import { RotateCw, Search } from 'kubai-icons-vue/duotone'
import { computed, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  fetchModelsDevCatalog,
  mergeCatalogModels,
  useModelSettingsActions,
  useModelSettingsQuery,
  type CatalogModelItem,
} from '../../composables/useModelsDev'
import { pushToast } from '../../composables/useToast'

const props = defineProps<{
  provider: SupportedModelProvider
  providerLabel: string
}>()

const { t } = useI18n()
const { settings } = useModelSettingsQuery()
const { savePreferences } = useModelSettingsActions()

const modelSearch = ref('')
const loadingCatalog = ref(false)
const liveCatalog = ref<CatalogModelItem[]>([])

const mergedCatalog = computed(() =>
  mergeCatalogModels(liveCatalog.value, settings.value?.fallbackCatalog ?? []),
)

const filteredModels = computed(() => {
  const q = modelSearch.value.trim().toLowerCase()
  return mergedCatalog.value
    .filter((m) => m.provider === props.provider)
    .filter((m) => !q || m.id.toLowerCase().includes(q) || m.name.toLowerCase().includes(q))
    .slice(0, 80)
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
  void loadCatalog(false)
})
</script>

<template>
  <section class="settings-group">
    <div class="settings-group-head">
      <h2 class="settings-group-label">
        {{ t('settings.catalogSection', { provider: props.providerLabel }) }}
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
            {{ loadingCatalog ? t('settings.refreshingCatalog') : t('settings.refreshCatalog') }}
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
              isDefault(m.provider, m.id) ? t('settings.currentDefault') : t('settings.setDefault')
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

<style scoped>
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
</style>
