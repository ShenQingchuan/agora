<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import type { ParsedImportPreview } from '../../utils/connectors'

defineProps<{
  modelValue: string
  preview: ParsedImportPreview
}>()

const emit = defineEmits<{
  'update:modelValue': [value: string]
}>()

const { t } = useI18n()
</script>

<template>
  <label class="field">
    <span class="field-label">{{ t('connectors.jsonLabel') }}</span>
    <textarea
      :value="modelValue"
      class="field-textarea"
      spellcheck="false"
      :placeholder="t('connectors.jsonPlaceholder')"
      @input="emit('update:modelValue', ($event.target as HTMLTextAreaElement).value)"
    />
  </label>

  <div v-if="preview.error" class="preview-error" role="alert">
    {{ t(`connectors.jsonErrors.${preview.error}`) }}
  </div>
  <div v-else-if="preview.entries.length > 0" class="preview-box">
    <div v-for="entry in preview.entries" :key="entry.name" class="preview-row">
      <span class="preview-name">{{ entry.name }}</span>
      <span v-if="entry.error" class="preview-err">
        {{ t(`connectors.jsonErrors.${entry.error}`) }}
      </span>
      <span v-else class="preview-url">{{ entry.url }}</span>
    </div>
  </div>
</template>

<style scoped>
.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
}

.field-textarea {
  width: 100%;
  min-height: 126px;
  padding: 8px 11px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font-family: var(--agora-font-mono);
  font-size: 12px;
  resize: vertical;
  line-height: 1.5;
}

.preview-box {
  padding: 8px 11px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.preview-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  font-size: 12px;
}

.preview-name {
  font-weight: 600;
  flex-shrink: 0;
}

.preview-url {
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--agora-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.preview-err,
.preview-error {
  margin: 0;
  font-size: 12px;
  color: var(--astryx-color-text-error);
}
</style>
