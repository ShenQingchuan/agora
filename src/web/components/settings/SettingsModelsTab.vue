<script setup lang="ts">
import type { SupportedModelProvider } from '../../../core/db/types'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute } from 'vue-router'
import {
  useModelSettingsActions,
  useModelSettingsQuery,
  useOpenCodeUsageQuery,
} from '../../composables/useModelsDev'
import { pushToast } from '../../composables/useToast'
import OpenCodeUsageCard from './OpenCodeUsageCard.vue'
import SettingsModelCatalog from './SettingsModelCatalog.vue'

const route = useRoute()
const { t } = useI18n()

const { settings } = useModelSettingsQuery()
const { saveCredential, testCredential, deleteCredential } = useModelSettingsActions()

const selectedProvider = ref<SupportedModelProvider>(
  (route.query.provider as SupportedModelProvider) || 'opencode-go',
)
const apiKeyInput = ref('')
const savingKey = ref(false)
const testingKey = ref(false)

const {
  usage: opencodeUsage,
  usageError: opencodeUsageError,
  refetch: refetchUsage,
} = useOpenCodeUsageQuery(() => selectedProvider.value === 'opencode-go')

const providers = computed(() => settings.value?.providers ?? [])
const currentProviderInfo = computed(() =>
  providers.value.find((p) => p.provider === selectedProvider.value),
)

async function handleSaveKey() {
  const key = apiKeyInput.value.trim()
  if (!key) return
  savingKey.value = true
  try {
    await saveCredential(selectedProvider.value, key)
    apiKeyInput.value = ''
    pushToast({ message: t('settings.keyVerifiedAndSaved'), tone: 'success' })
  } catch (err) {
    pushToast({
      message: err instanceof Error && err.message ? err.message : t('settings.keySaveFailed'),
      tone: 'error',
    })
  } finally {
    savingKey.value = false
  }
}

async function handleTestKey() {
  testingKey.value = true
  try {
    const pendingKey = apiKeyInput.value.trim() || undefined
    await testCredential(selectedProvider.value, pendingKey)
    pushToast({ message: t('settings.keyTestPassed'), tone: 'success' })
  } catch (err) {
    pushToast({
      message: err instanceof Error && err.message ? err.message : t('settings.keyTestFailed'),
      tone: 'error',
    })
  } finally {
    testingKey.value = false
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
</script>

<template>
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

          <div class="credential-actions">
            <button
              v-if="
                currentProviderInfo.userConfigured ||
                currentProviderInfo.envConfigured ||
                apiKeyInput.trim()
              "
              type="button"
              class="subtle-link-btn"
              :disabled="savingKey || testingKey"
              @click="handleTestKey"
            >
              {{ testingKey ? t('settings.testingKey') : t('settings.testKey') }}
            </button>

            <button
              v-if="currentProviderInfo.userConfigured"
              type="button"
              class="danger-link-btn"
              :disabled="savingKey || testingKey"
              @click="handleDeleteKey"
            >
              {{ t('settings.removeKey') }}
            </button>
          </div>
        </div>

        <form class="credential-form" @submit.prevent="handleSaveKey">
          <input
            v-model="apiKeyInput"
            type="password"
            class="field-input"
            autocomplete="off"
            :placeholder="t('settings.apiKeyPlaceholder', { provider: currentProviderInfo.label })"
          />
          <button
            type="submit"
            class="primary-btn"
            :disabled="savingKey || testingKey || !apiKeyInput.trim()"
          >
            {{ savingKey ? t('settings.verifyingKey') : t('settings.saveKey') }}
          </button>
        </form>

        <OpenCodeUsageCard
          v-if="selectedProvider === 'opencode-go' && opencodeUsage"
          :usage="opencodeUsage"
        />
        <div
          v-else-if="selectedProvider === 'opencode-go' && opencodeUsageError"
          class="usage-error-banner"
          role="alert"
        >
          <span>{{ opencodeUsageError }}</span>
          <button type="button" class="usage-retry-btn" @click="refetchUsage()">
            {{ t('skillPacks.retry') }}
          </button>
        </div>
      </div>
    </div>
  </section>

  <SettingsModelCatalog
    :provider="selectedProvider"
    :provider-label="currentProviderInfo?.label ?? selectedProvider"
  />
</template>

<style scoped>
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

.settings-group-label {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--astryx-color-text-secondary);
}

.settings-card {
  border: 1px solid var(--agora-border);
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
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

.danger-link-btn {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-error);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.credential-actions {
  display: inline-flex;
  align-items: center;
  gap: 12px;
}

.subtle-link-btn {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  white-space: nowrap;
}

.subtle-link-btn:hover {
  color: var(--astryx-color-text-primary);
}

.subtle-link-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}

.usage-error-banner {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 10px 12px;
  border-radius: 10px;
  border: 1px solid color-mix(in srgb, var(--astryx-color-text-error) 30%, transparent);
  background: color-mix(in srgb, var(--astryx-color-text-error) 8%, transparent);
  color: var(--astryx-color-text-error);
  font-size: 12.5px;
  line-height: 1.45;
}

.usage-retry-btn {
  flex-shrink: 0;
  border: 1px solid color-mix(in srgb, var(--astryx-color-text-error) 40%, transparent);
  border-radius: 999px;
  background: transparent;
  color: inherit;
  font: inherit;
  font-size: 12px;
  padding: 3px 10px;
  cursor: pointer;
  white-space: nowrap;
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
  min-width: 0;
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
</style>
