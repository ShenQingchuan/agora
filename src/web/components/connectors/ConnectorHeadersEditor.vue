<script setup lang="ts">
import { Button, IconButton } from '@astryx-vue/core'
import { Eye, EyeOff } from 'kubai-icons-vue/duotone'
import { reactive } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  isSecretHeader,
  matchHeaderPresets,
  matchHeaderValuePresets,
} from '../../utils/connectorHeaderPresets'
import ConnectorSuggestInput, { type SuggestOption } from './ConnectorSuggestInput.vue'

export interface EditableHeaderRow {
  id: number
  name: string
  value: string
  /** True when a secret header value was cleared on duplicate prefill. */
  secretCleared?: boolean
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

function nameOptions(row: EditableHeaderRow): SuggestOption[] {
  return matchHeaderPresets(row.name).map((preset) => ({
    value: preset.name,
    label: t(`connectors.headerPresets.${preset.labelKey}`),
  }))
}

function valueOptions(row: EditableHeaderRow): SuggestOption[] {
  return matchHeaderValuePresets(row.name, row.value).map((item) => ({
    value: item.value,
    label: t(`connectors.headerPresets.${item.labelKey}`),
  }))
}

function isMasked(row: EditableHeaderRow): boolean {
  return isSecretHeader(row.name) && !revealed.has(row.id)
}

function valuePlaceholder(row: EditableHeaderRow): string {
  if (row.secretCleared && isSecretHeader(row.name)) return '••••••••'
  return t('connectors.headerValuePlaceholder')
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
      <Button variant="secondary" size="sm" :label="t('connectors.addHeader')" @click="emit('add')">
        <template #icon>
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
        </template>
      </Button>
    </div>

    <div v-for="row in props.rows" :key="row.id" class="header-row">
      <div class="header-name-cell">
        <ConnectorSuggestInput
          v-model="row.name"
          :options="nameOptions(row)"
          :label="t('connectors.headerNamePlaceholder')"
          :list-label="t('connectors.headerPresets.nameList')"
          :placeholder="t('connectors.headerNamePlaceholder')"
        />
      </div>

      <div class="header-value-cell">
        <ConnectorSuggestInput
          v-model="row.value"
          :options="valueOptions(row)"
          :masked="isMasked(row)"
          :label="t('connectors.headerValuePlaceholder')"
          :list-label="t('connectors.headerPresets.valueList')"
          :placeholder="valuePlaceholder(row)"
        >
          <template v-if="isSecretHeader(row.name)" #trailing>
            <IconButton
              variant="ghost"
              size="sm"
              class="eye-toggle"
              :label="
                revealed.has(row.id)
                  ? t('connectors.hideHeaderValue')
                  : t('connectors.showHeaderValue')
              "
              :aria-pressed="revealed.has(row.id)"
              @click="toggleReveal(row.id)"
            >
              <span class="icon-wrap" aria-hidden="true">
                <EyeOff v-if="revealed.has(row.id)" :size="14" color="currentColor" />
                <Eye v-else :size="14" color="currentColor" />
              </span>
            </IconButton>
          </template>
        </ConnectorSuggestInput>
      </div>

      <div class="header-remove-cell">
        <IconButton
          variant="ghost"
          size="sm"
          :is-disabled="props.requireAtLeastOne && props.rows.length <= 1"
          :label="t('connectors.removeHeader')"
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
        </IconButton>
      </div>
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

.header-row {
  display: grid;
  grid-template-columns: minmax(0, 0.85fr) minmax(0, 1.35fr) auto;
  grid-template-areas: 'name value remove';
  gap: 6px;
  align-items: center;
}

.header-name-cell {
  grid-area: name;
  min-width: 0;
}

.header-value-cell {
  grid-area: value;
  min-width: 0;
}

.header-remove-cell {
  grid-area: remove;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.eye-toggle {
  width: 28px;
  height: 28px;
  min-width: 28px;
}

@media (max-width: 640px) {
  .header-row {
    grid-template-columns: minmax(0, 1fr) auto;
    grid-template-areas:
      'name remove'
      'value value';
  }
}
</style>
