<script setup lang="ts">
import { Badge, Button } from '@astryx-vue/core'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ConnectorView } from '../../../core/connectors/types'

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
        <Badge v-if="customBadge" variant="neutral" :label="customBadge" />
      </span>
    </button>

    <Button
      v-if="connector.connected && connector.needsReauth"
      variant="ghost"
      size="sm"
      :is-loading="busy"
      :label="t('connectors.reauthRequired')"
      class="status-action is-reauth"
      @click="emit('manage')"
    >
      <template #icon>
        <span class="icon-wrap" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <circle cx="8" cy="8" r="6.5" stroke="currentColor" stroke-width="1.4" />
            <path
              d="M8 4.8v3.6M8 11h.01"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </span>
      </template>
    </Button>

    <Button
      v-else-if="connector.connected"
      variant="ghost"
      size="sm"
      :is-disabled="busy"
      :label="t('connectors.connected')"
      class="status-action is-connected"
      @click="emit('manage')"
    >
      <template #icon>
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
      </template>
    </Button>

    <Button
      v-else-if="connector.unavailableReason"
      variant="ghost"
      size="sm"
      :label="t('connectors.unavailable')"
      class="status-action is-muted"
      @click="emit('manage')"
    />

    <Button
      v-else-if="connector.isCustom"
      variant="secondary"
      size="sm"
      :is-loading="busy"
      :label="t('connectors.manage')"
      @click="emit('manage')"
    />

    <Button
      v-else
      variant="secondary"
      size="sm"
      :is-loading="busy"
      :label="busy ? t('connectors.connecting') : t('connectors.connect')"
      @click="emit('connect')"
    />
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
  padding: 6px 10px 6px 6px;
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
  align-items: flex-start;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

.connector-name {
  max-width: 100%;
  font-size: 13.5px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.status-action.is-connected {
  color: var(--astryx-color-success);
}

.status-action.is-reauth {
  color: light-dark(#b45309, #fbbf24);
}

.status-action.is-muted {
  color: var(--agora-text-muted);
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
