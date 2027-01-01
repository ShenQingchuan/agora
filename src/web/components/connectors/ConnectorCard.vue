<script setup lang="ts">
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectorView } from '../../../core/connectors/types'
import SvgSpinner from '../SvgSpinner.vue'

const props = defineProps<{
  connector: ConnectorView
  busy: boolean
  unbound?: boolean
}>()

const emit = defineEmits<{
  connect: []
  manage: []
}>()

const { t } = useI18n()
const iconFailed = shallowRef(false)
watch(
  () => props.connector.iconUrl,
  () => {
    iconFailed.value = false
  },
)

const customBadge = computed(() => {
  if (!props.connector.isCustom) return ''
  if (props.connector.scope === 'global') return t('connectors.badgeGlobal')
  if (props.unbound) return t('connectors.badgeUnbound')
  const count = props.connector.bots?.length ?? 0
  if (props.connector.scope === 'bot_shared') {
    return t('connectors.badgeShared', { count })
  }
  return count > 0 ? t('connectors.badgeBots', { count }) : t('connectors.badgePerBot')
})
</script>

<template>
  <article class="connector-card" :class="{ 'is-busy': busy }">
    <button
      type="button"
      class="connector-card-main"
      :disabled="busy"
      :aria-label="connector.name"
      @click="emit('manage')"
    >
      <img
        v-if="connector.iconUrl && !iconFailed"
        class="connector-logo"
        :src="connector.iconUrl"
        alt=""
        @error="iconFailed = true"
      />
      <span v-else class="connector-logo connector-fallback" aria-hidden="true">
        <span class="icon-wrap">
          <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
            <path
              d="M6.5 9.5l3-3M5.3 7.2L4 8.5a2.5 2.5 0 0 0 3.5 3.5l1.3-1.3M10.7 8.8L12 7.5A2.5 2.5 0 0 0 8.5 4L7.2 5.3"
              stroke="currentColor"
              stroke-width="1.4"
              stroke-linecap="round"
            />
          </svg>
        </span>
      </span>
      <span class="connector-copy">
        <span class="connector-name" :title="connector.name">{{ connector.name }}</span>
        <span v-if="customBadge" class="connector-badge">{{ customBadge }}</span>
      </span>
    </button>

    <button
      v-if="connector.connected && connector.needsReauth"
      type="button"
      class="connector-action is-reauth"
      :disabled="busy"
      @click="emit('manage')"
    >
      <span class="icon-wrap" aria-hidden="true">
        <SvgSpinner v-if="busy" name="ring-resize" :size="14" />
        <svg v-else width="14" height="14" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4" />
          <path
            d="M8 4.8v3.6M8 11h.01"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
          />
        </svg>
      </span>
      <span>{{ t('connectors.reauthRequired') }}</span>
    </button>

    <button
      v-else-if="connector.connected"
      type="button"
      class="connector-action is-connected"
      :disabled="busy"
      @click="emit('manage')"
    >
      <span class="icon-wrap" aria-hidden="true">
        <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
          <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4" />
          <path
            d="M5.4 8.2l1.8 1.8 3.5-3.8"
            stroke="currentColor"
            stroke-width="1.5"
            stroke-linecap="round"
            stroke-linejoin="round"
          />
        </svg>
      </span>
      <span>{{ t('connectors.connected') }}</span>
    </button>

    <button
      v-else-if="connector.unavailableReason"
      type="button"
      class="connector-action is-muted"
      @click="emit('manage')"
    >
      <span>{{ t('connectors.unavailable') }}</span>
    </button>

    <button
      v-else-if="connector.isCustom"
      type="button"
      class="connector-action"
      :disabled="busy"
      @click="emit('manage')"
    >
      <span v-if="busy" class="icon-wrap" aria-hidden="true">
        <SvgSpinner name="ring-resize" :size="14" />
      </span>
      <span>{{ t('connectors.manage') }}</span>
    </button>

    <button v-else type="button" class="connector-action" :disabled="busy" @click="emit('connect')">
      <span v-if="busy" class="icon-wrap" aria-hidden="true">
        <SvgSpinner name="ring-resize" :size="14" />
      </span>
      <span>{{ busy ? t('connectors.connecting') : t('connectors.connect') }}</span>
    </button>
  </article>
</template>

<style scoped>
.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
  line-height: 0;
}

.icon-wrap svg {
  display: block;
}

.connector-card {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  min-height: 64px;
  padding: 6px 12px 6px 6px;
  border: 1px solid var(--agora-border);
  border-radius: 10px;
  background: var(--agora-bg);
  transition:
    background-color 140ms ease,
    border-color 140ms ease;
}

.connector-card:hover {
  background: var(--agora-overlay-hover);
}

.connector-card-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 4px 6px;
  border: none;
  border-radius: 7px;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.connector-logo {
  width: 32px;
  height: 32px;
  flex: 0 0 32px;
  border-radius: 8px;
  object-fit: cover;
  background: var(--agora-surface-subtle);
}

.connector-fallback {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--agora-text-muted);
}

.connector-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

.connector-name {
  font-size: 13.5px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.connector-badge {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  max-width: 100%;
  padding: 1px 7px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--agora-text-muted);
  font-size: 10.5px;
  line-height: 1.45;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.connector-action {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 5px;
  min-width: 60px;
  height: 30px;
  flex: 0 0 auto;
  padding: 0 10px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.connector-action:hover:not(:disabled) {
  background: var(--agora-neutral);
}

.connector-action:disabled {
  opacity: 0.55;
  cursor: wait;
}

.connector-action.is-connected {
  min-width: 0;
  border-color: transparent;
  background: transparent;
  color: var(--astryx-color-success);
  font-weight: 400;
}

.connector-action.is-reauth {
  min-width: 0;
  border-color: color-mix(in srgb, #f59e0b 35%, transparent);
  background: color-mix(in srgb, #f59e0b 12%, transparent);
  color: light-dark(#b45309, #fbbf24);
}

.connector-action.is-muted {
  min-width: 0;
  border-color: transparent;
  background: transparent;
  color: var(--agora-text-muted);
  font-weight: 400;
}

@media (max-width: 640px) {
  .connector-card {
    min-height: 58px;
    padding: 4px 10px 4px 4px;
  }

  .connector-logo {
    width: 28px;
    height: 28px;
    flex-basis: 28px;
  }
}
</style>
