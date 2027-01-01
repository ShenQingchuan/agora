<script setup lang="ts">
import { computed, reactive, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import type { ConnectorView } from '../../../core/connectors/types'
import { useConnectors } from '../../composables/useConnectors'
import SvgSpinner from '../SvgSpinner.vue'

const { t } = useI18n()
const router = useRouter()
const { reauthConnectors, authorize, busyId } = useConnectors()
const dismissedIds = reactive(new Set<string>())
const failedIcons = shallowRef<string[]>([])

const visibleConnectors = computed(() =>
  reauthConnectors.value.filter((c) => !dismissedIds.has(c.id)),
)

async function handleReauth(connector: ConnectorView) {
  if (busyId.value === connector.id) return
  const res = await authorize(connector.id)
  if (res.blocked) {
    void router.push(`/bots/connectors/${encodeURIComponent(connector.id)}`)
  } else if (res.ok) {
    dismissedIds.add(connector.id)
  }
}

function dismiss(connectorId: string) {
  dismissedIds.add(connectorId)
}

function markIconFailed(connectorId: string) {
  if (!failedIcons.value.includes(connectorId)) {
    failedIcons.value = [...failedIcons.value, connectorId]
  }
}
</script>

<template>
  <Teleport to="body">
    <TransitionGroup
      v-if="visibleConnectors.length > 0"
      tag="div"
      name="reauth-notice"
      class="reauth-notice-list"
      role="region"
      :aria-label="t('connectors.reauthRegion')"
    >
      <div
        v-for="connector in visibleConnectors"
        :key="connector.id"
        class="reauth-notice"
        role="status"
        @click="handleReauth(connector)"
      >
        <div class="reauth-logo">
          <img
            v-if="connector.iconUrl && !failedIcons.includes(connector.id)"
            :src="connector.iconUrl"
            alt=""
            @error="markIconFailed(connector.id)"
          />
          <span v-else class="icon-wrap" aria-hidden="true">
            <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M6.5 9.5l3-3M5.3 7.2L4 8.5a2.5 2.5 0 0 0 3.5 3.5l1.3-1.3M10.7 8.8L12 7.5A2.5 2.5 0 0 0 8.5 4L7.2 5.3"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            </svg>
          </span>
        </div>

        <div class="reauth-main">
          <strong>{{ t('connectors.reauthNoticeTitle', { name: connector.name }) }}</strong>
          <span>{{ t('connectors.reauthNoticeHint') }}</span>
        </div>

        <div class="reauth-actions">
          <button
            type="button"
            class="reauth-btn"
            :disabled="busyId === connector.id"
            @click.stop="handleReauth(connector)"
          >
            <span v-if="busyId === connector.id" class="icon-wrap">
              <SvgSpinner name="ring-resize" :size="13" />
            </span>
            <span>{{ t('connectors.reauthorize') }}</span>
          </button>
          <button
            type="button"
            class="reauth-close"
            :aria-label="t('connectors.close')"
            @click.stop="dismiss(connector.id)"
          >
            <span class="icon-wrap" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                />
              </svg>
            </span>
          </button>
        </div>
      </div>
    </TransitionGroup>
  </Teleport>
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

.reauth-notice-list {
  position: fixed;
  z-index: 950;
  top: 16px;
  right: 16px;
  display: flex;
  flex-direction: column;
  gap: 8px;
  width: min(390px, calc(100vw - 28px));
}

.reauth-notice {
  display: grid;
  grid-template-columns: 28px minmax(0, 1fr) auto;
  align-items: center;
  gap: 10px;
  padding: 10px 8px 10px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  box-shadow: light-dark(0 12px 30px rgba(0, 0, 0, 0.12), 0 12px 32px rgba(0, 0, 0, 0.45));
  cursor: pointer;
}

.reauth-logo {
  width: 28px;
  height: 28px;
  border-radius: 7px;
  background: var(--agora-surface-subtle);
  color: var(--agora-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  overflow: hidden;
}

.reauth-logo img {
  width: 100%;
  height: 100%;
  object-fit: cover;
}

.reauth-main {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
}

.reauth-main strong,
.reauth-main > span {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.reauth-main strong {
  font-size: 13px;
  font-weight: 600;
}

.reauth-main > span {
  font-size: 11.5px;
  color: var(--agora-text-muted);
}

.reauth-actions {
  display: inline-flex;
  align-items: center;
  gap: 4px;
}

.reauth-btn {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  height: 28px;
  padding: 0 9px;
  border: 1px solid var(--agora-border);
  border-radius: 7px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  cursor: pointer;
}

.reauth-btn:hover:not(:disabled) {
  background: var(--agora-neutral);
}

.reauth-close {
  width: 26px;
  height: 26px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.reauth-close:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.reauth-notice-enter-active,
.reauth-notice-leave-active {
  transition:
    opacity 160ms ease,
    transform 160ms ease;
}

.reauth-notice-enter-from,
.reauth-notice-leave-to {
  opacity: 0;
  transform: translateY(-6px);
}
</style>
