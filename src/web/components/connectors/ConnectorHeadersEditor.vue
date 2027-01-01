<script setup lang="ts">
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import { CONNECTOR_HEADER_PRESETS, isSecretHeader } from '../../utils/connectors'

export interface EditableHeaderRow {
  id: number
  name: string
  value: string
}

const props = withDefaults(
  defineProps<{
    rows: EditableHeaderRow[]
    requireAtLeastOne?: boolean
  }>(),
  {
    requireAtLeastOne: true,
  },
)

const emit = defineEmits<{
  add: []
  remove: [id: number]
}>()

const { t } = useI18n()
const revealed = reactive(new Set<number>())

function isMasked(row: EditableHeaderRow): boolean {
  return isSecretHeader(row.name) && !revealed.has(row.id)
}

function toggleReveal(id: number) {
  if (revealed.has(id)) revealed.delete(id)
  else revealed.add(id)
}
</script>

<template>
  <div class="headers-box">
    <div class="headers-head">
      <span>{{ t('connectors.headersTitle') }}</span>
      <button type="button" class="add-header-btn" @click="emit('add')">
        <span class="icon-wrap" aria-hidden="true">
          <svg width="13" height="13" viewBox="0 0 16 16" fill="none">
            <path
              d="M8 3v10M3 8h10"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </span>
        <span>{{ t('connectors.addHeader') }}</span>
      </button>
    </div>

    <datalist id="agora-connector-header-presets">
      <option
        v-for="preset in CONNECTOR_HEADER_PRESETS"
        :key="preset.name"
        :value="preset.name"
        :label="preset.label"
      />
    </datalist>

    <div v-for="row in props.rows" :key="row.id" class="header-row">
      <input
        v-model="row.name"
        type="text"
        list="agora-connector-header-presets"
        autocomplete="off"
        spellcheck="false"
        class="header-input"
        :placeholder="t('connectors.headerNamePlaceholder')"
        :aria-label="t('connectors.headerNamePlaceholder')"
      />

      <div class="value-wrap">
        <input
          v-model="row.value"
          :type="isMasked(row) ? 'password' : 'text'"
          autocomplete="off"
          spellcheck="false"
          class="header-input"
          :placeholder="t('connectors.headerValuePlaceholder')"
          :aria-label="t('connectors.headerValuePlaceholder')"
        />
        <button
          v-if="isSecretHeader(row.name)"
          type="button"
          class="icon-btn"
          :aria-label="
            revealed.has(row.id) ? t('connectors.hideHeaderValue') : t('connectors.showHeaderValue')
          "
          :aria-pressed="revealed.has(row.id)"
          @click="toggleReveal(row.id)"
        >
          <span class="icon-wrap" aria-hidden="true">
            <svg v-if="revealed.has(row.id)" width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M2.2 2.2l11.6 11.6M6.7 6.8a1.8 1.8 0 0 0 2.5 2.5M4.4 4.5C2.8 5.5 1.8 8 1.8 8s2.2 4 6.2 4c1.2 0 2.2-.3 3.1-.8M7 4.1c.3-.1.7-.1 1-.1 4 0 6.2 4 6.2 4s-.6 1.2-1.7 2.3"
                stroke="currentColor"
                stroke-width="1.35"
                stroke-linecap="round"
              />
            </svg>
            <svg v-else width="14" height="14" viewBox="0 0 16 16" fill="none">
              <path
                d="M1.8 8s2.2-4 6.2-4 6.2 4 6.2 4-2.2 4-6.2 4-6.2-4-6.2-4Z"
                stroke="currentColor"
                stroke-width="1.35"
              />
              <circle cx="8" cy="8" r="1.8" stroke="currentColor" stroke-width="1.35" />
            </svg>
          </span>
        </button>
      </div>

      <button
        type="button"
        class="icon-btn is-danger"
        :disabled="props.requireAtLeastOne && props.rows.length <= 1"
        :aria-label="t('connectors.removeHeader')"
        @click="emit('remove', row.id)"
      >
        <span class="icon-wrap" aria-hidden="true">
          <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
            <path
              d="M4 4l8 8M12 4l-8 8"
              stroke="currentColor"
              stroke-width="1.5"
              stroke-linecap="round"
            />
          </svg>
        </span>
      </button>
    </div>
  </div>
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

.headers-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding: 10px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-surface-subtle);
}

.headers-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
}

.add-header-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--agora-border);
  border-radius: 6px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 11.5px;
  cursor: pointer;
}

.add-header-btn:hover {
  background: var(--agora-neutral);
}

.header-row {
  display: grid;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.35fr) auto;
  gap: 6px;
  align-items: center;
}

.value-wrap {
  display: flex;
  align-items: center;
  gap: 4px;
  min-width: 0;
}

.header-input {
  width: 100%;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--agora-border);
  border-radius: 7px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font-family: var(--agora-font-mono);
  font-size: 12px;
}

.icon-btn {
  width: 28px;
  height: 28px;
  flex-shrink: 0;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.icon-btn:hover:not(:disabled) {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.icon-btn.is-danger:hover:not(:disabled) {
  background: color-mix(in srgb, var(--astryx-color-text-error) 12%, transparent);
  color: var(--astryx-color-text-error);
}

.icon-btn:disabled {
  opacity: 0.35;
  cursor: not-allowed;
}

@media (max-width: 640px) {
  .header-row {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
