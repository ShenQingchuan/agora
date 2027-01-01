<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectorView } from '../../../core/connectors/types'
import { isSecretHeader } from '../../utils/connectors'
import SvgSpinner from '../SvgSpinner.vue'

const props = defineProps<{
  connector: ConnectorView
  busy: boolean
  backLabel?: string
}>()

const emit = defineEmits<{
  back: []
  connect: []
  reauthorize: []
  disconnect: []
  edit: []
  duplicate: []
  deleteCustom: []
}>()

const { t } = useI18n()
const confirmingDisconnect = shallowRef(false)
const confirmingDelete = shallowRef(false)
const iconFailed = shallowRef(false)

watch(
  () => props.connector.id,
  () => {
    confirmingDisconnect.value = false
    confirmingDelete.value = false
    iconFailed.value = false
  },
)

const scopeDescription = computed(() => {
  if (!props.connector.isCustom || props.connector.scope === 'global') {
    return t('connectors.userScope')
  }
  const names = (props.connector.bots ?? []).map((b) => b.name).join('、')
  if (props.connector.scope === 'bot_shared') {
    return t('connectors.manageSharedScope', {
      bots: names || t('connectors.noBotBoundYet'),
    })
  }
  return names
    ? t('connectors.manageBotsScope', { bots: names })
    : t('connectors.manageBotsUnbound')
})

function displayHeaderValue(name: string, value: string): string {
  if (!isSecretHeader(name)) return value
  if (value.length <= 8) return '••••'
  return `${value.slice(0, 4)}••••${value.slice(-4)}`
}
</script>

<template>
  <section class="connector-manage">
    <div class="manage-heading">
      <button type="button" class="text-btn" @click="emit('back')">
        <span class="icon-wrap" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path
              d="M10 3.5L5.5 8 10 12.5"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </span>
        <span>{{ backLabel ?? t('connectors.back') }}</span>
      </button>

      <a
        v-if="connector.homepageUrl"
        :href="connector.homepageUrl"
        target="_blank"
        rel="noopener noreferrer"
        class="text-btn"
      >
        <span>{{ t('connectors.openHomepage') }}</span>
        <span aria-hidden="true">↗</span>
      </a>
    </div>

    <div class="manage-app">
      <div class="manage-hero">
        <img
          v-if="connector.iconUrl && !iconFailed"
          class="manage-logo"
          :src="connector.iconUrl"
          alt=""
          @error="iconFailed = true"
        />
        <span v-else class="manage-logo is-fallback" aria-hidden="true">
          <span class="icon-wrap">
            <svg width="18" height="18" viewBox="0 0 16 16" fill="none">
              <path
                d="M6.5 9.5l3-3M5.3 7.2L4 8.5a2.5 2.5 0 0 0 3.5 3.5l1.3-1.3M10.7 8.8L12 7.5A2.5 2.5 0 0 0 8.5 4L7.2 5.3"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            </svg>
          </span>
        </span>
        <div class="manage-hero-copy">
          <div class="manage-title-row">
            <h3>{{ connector.name }}</h3>
            <span v-if="connector.connected && connector.needsReauth" class="status-pill is-reauth">
              {{ t('connectors.reauthRequired') }}
            </span>
            <span v-else-if="connector.connected" class="status-pill is-connected">
              {{ t('connectors.connected') }}
            </span>
          </div>
          <p v-if="connector.description" class="manage-desc">{{ connector.description }}</p>
        </div>
      </div>

      <p v-if="connector.needsReauth" class="reauth-banner" role="status">
        {{ t('connectors.reauthHint') }}
      </p>
      <p v-else-if="connector.unavailableReason" class="reauth-banner is-muted" role="status">
        {{ connector.unavailableReason }}
      </p>

      <dl class="meta-list">
        <div v-if="connector.accountName" class="meta-row">
          <dt>{{ t('connectors.metaAccount') }}</dt>
          <dd class="is-strong">{{ connector.accountName }}</dd>
        </div>
        <div v-if="connector.serverUrl" class="meta-row">
          <dt>{{ t('connectors.urlLabel') }}</dt>
          <dd>
            <code class="meta-code">{{ connector.serverUrl }}</code>
          </dd>
        </div>
        <div v-if="connector.headers?.length" class="meta-row">
          <dt>{{ t('connectors.headersTitle') }}</dt>
          <dd class="header-chips">
            <span v-for="h in connector.headers" :key="h.name" class="header-chip">
              {{ h.name }}: {{ displayHeaderValue(h.name, h.value) }}
            </span>
          </dd>
        </div>
        <div class="meta-row">
          <dt>{{ t('connectors.metaScope') }}</dt>
          <dd>{{ scopeDescription }}</dd>
        </div>
      </dl>
    </div>

    <div v-if="!connector.autoConnect" class="manage-footer">
      <div v-if="confirmingDisconnect" class="confirm-bar">
        <span>{{ t('connectors.disconnectHint') }}</span>
        <button
          type="button"
          class="action-btn is-danger"
          :disabled="busy"
          @click="
            emit('disconnect');
            confirmingDisconnect = false
          "
        >
          {{ t('connectors.confirmDisconnect') }}
        </button>
        <button
          type="button"
          class="action-btn"
          :disabled="busy"
          @click="confirmingDisconnect = false"
        >
          {{ t('connectors.cancel') }}
        </button>
      </div>

      <div v-else-if="confirmingDelete" class="confirm-bar">
        <span>{{ t('connectors.deleteHint', { name: connector.name }) }}</span>
        <button
          type="button"
          class="action-btn is-danger"
          :disabled="busy"
          @click="
            emit('deleteCustom');
            confirmingDelete = false
          "
        >
          {{ t('connectors.confirmDelete') }}
        </button>
        <button type="button" class="action-btn" :disabled="busy" @click="confirmingDelete = false">
          {{ t('connectors.cancel') }}
        </button>
      </div>

      <div v-else class="manage-actions">
        <button
          v-if="!connector.connected"
          type="button"
          class="action-btn is-primary"
          :disabled="busy"
          @click="emit('connect')"
        >
          <span v-if="busy" class="icon-wrap"><SvgSpinner name="ring-resize" :size="14" /></span>
          <span>{{ t('connectors.connect') }}</span>
        </button>

        <button
          v-else-if="connector.connectMode === 'oauth'"
          type="button"
          class="action-btn"
          :class="{ 'is-primary': connector.needsReauth }"
          :disabled="busy"
          @click="emit('reauthorize')"
        >
          <span v-if="busy" class="icon-wrap"><SvgSpinner name="ring-resize" :size="14" /></span>
          <span>{{ t('connectors.reauthorize') }}</span>
        </button>

        <button
          v-if="connector.isCustom"
          type="button"
          class="action-btn"
          :disabled="busy"
          @click="emit('edit')"
        >
          {{ t('connectors.edit') }}
        </button>

        <button
          v-if="connector.isCustom"
          type="button"
          class="action-btn"
          :disabled="busy"
          @click="emit('duplicate')"
        >
          {{ t('connectors.duplicate') }}
        </button>

        <button
          v-if="connector.connected"
          type="button"
          class="action-btn is-danger"
          :disabled="busy"
          @click="confirmingDisconnect = true"
        >
          {{ t('connectors.disconnect') }}
        </button>

        <button
          v-if="connector.isCustom"
          type="button"
          class="action-btn is-danger ml-auto"
          :disabled="busy"
          @click="confirmingDelete = true"
        >
          {{ t('connectors.delete') }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap svg {
  display: block;
}

.manage-heading {
  display: flex;
  align-items: center;
  justify-content: space-between;
  min-height: 32px;
}

.text-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 4px 0;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12.5px;
  text-decoration: none;
  cursor: pointer;
}

.text-btn:hover {
  color: var(--astryx-color-text-primary);
}

.manage-app {
  display: flex;
  flex-direction: column;
  gap: 16px;
  padding: 14px 0 18px;
}

.manage-hero {
  display: flex;
  align-items: flex-start;
  gap: 12px;
}

.manage-logo {
  width: 40px;
  height: 40px;
  flex: 0 0 40px;
  border-radius: 10px;
  object-fit: cover;
  background: var(--agora-surface-subtle);
}

.manage-logo.is-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--agora-text-muted);
}

.manage-hero-copy {
  flex: 1;
  min-width: 0;
}

.manage-title-row {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.manage-title-row h3 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.status-pill {
  display: inline-flex;
  align-items: center;
  padding: 2px 8px;
  border-radius: 9999px;
  font-size: 11px;
  font-weight: 500;
}

.status-pill.is-connected {
  background: color-mix(in srgb, var(--astryx-color-success) 14%, transparent);
  color: var(--astryx-color-success);
}

.status-pill.is-reauth {
  background: color-mix(in srgb, #f59e0b 14%, transparent);
  color: light-dark(#b45309, #fbbf24);
}

.manage-desc {
  margin: 4px 0 0;
  font-size: 12.5px;
  line-height: 1.55;
  color: var(--astryx-color-text-secondary);
}

.reauth-banner {
  margin: 0;
  padding: 9px 12px;
  border: 1px solid color-mix(in srgb, #f59e0b 32%, transparent);
  border-radius: 9px;
  background: color-mix(in srgb, #f59e0b 10%, transparent);
  color: light-dark(#b45309, #fbbf24);
  font-size: 12.5px;
  line-height: 1.5;
}

.reauth-banner.is-muted {
  border-color: var(--agora-border);
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-secondary);
}

.meta-list {
  margin: 0;
  border: 1px solid var(--agora-border);
  border-radius: 10px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
}

.meta-row {
  display: grid;
  grid-template-columns: 80px minmax(0, 1fr);
  align-items: baseline;
  gap: 12px;
  padding: 10px 14px;
  font-size: 12.5px;
}

.meta-row + .meta-row {
  border-top: 1px solid var(--agora-border);
}

.meta-row dt {
  color: var(--agora-text-muted);
}

.meta-row dd {
  margin: 0;
  min-width: 0;
  color: var(--astryx-color-text-primary);
  word-break: break-word;
}

.meta-row dd.is-strong {
  font-weight: 500;
}

.meta-code {
  display: inline-block;
  max-width: 100%;
  padding: 2px 7px;
  border-radius: 5px;
  background: var(--agora-neutral);
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
  word-break: break-all;
}

.header-chips {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
}

.header-chip {
  padding: 2px 7px;
  border: 1px solid var(--agora-border);
  border-radius: 5px;
  background: var(--agora-bg);
  font-family: var(--agora-font-mono);
  font-size: 11px;
}

.manage-footer {
  padding-top: 16px;
  border-top: 1px solid var(--agora-border);
}

.manage-actions,
.confirm-bar {
  display: flex;
  flex-wrap: wrap;
  align-items: center;
  gap: 8px;
}

.confirm-bar {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
}

.confirm-bar > span {
  flex: 1;
  min-width: 180px;
}

.action-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 34px;
  padding: 0 13px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.action-btn:hover:not(:disabled) {
  background: var(--agora-neutral);
}

.action-btn.is-primary {
  border-color: transparent;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.action-btn.is-danger {
  border-color: color-mix(in srgb, var(--astryx-color-text-error) 30%, transparent);
  color: var(--astryx-color-text-error);
}

.action-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--astryx-color-text-error) 12%, transparent);
}

.ml-auto {
  margin-left: auto;
}

@media (max-width: 640px) {
  .meta-row {
    grid-template-columns: 1fr;
    gap: 3px;
  }

  .ml-auto {
    margin-left: 0;
  }
}
</style>
