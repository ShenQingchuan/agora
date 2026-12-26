<script setup lang="ts">
import { FilePlus } from 'kubai-icons-vue/duotone'
import { useI18n } from 'vue-i18n'
import type { PastedSnippet } from '../../composables/rich-composer'

export interface ComposerAttachment {
  id: string
  name: string
  sizeLabel: string
}

defineProps<{
  pastes: PastedSnippet[]
  attachments: ComposerAttachment[]
}>()

const emit = defineEmits<{
  'remove-paste': [id: string]
  'remove-attachment': [id: string]
}>()

const { t } = useI18n()
</script>

<template>
  <div v-if="pastes.length > 0 || attachments.length > 0" class="composer-context-tray">
    <div v-for="snippet in pastes" :key="snippet.id" class="composer-context-card is-paste">
      <span class="composer-context-label">
        {{ t('composer.pastedSnippet', { count: snippet.charCount }) }}
      </span>
      <button
        type="button"
        class="composer-chip-close"
        :aria-label="t('composer.removePaste')"
        @click="emit('remove-paste', snippet.id)"
      >
        ×
      </button>
    </div>

    <div v-for="file in attachments" :key="file.id" class="composer-context-card is-paste">
      <FilePlus :size="14" color="currentColor" trigger="none" />
      <span class="composer-context-label">{{ file.name }} · {{ file.sizeLabel }}</span>
      <button
        type="button"
        class="composer-chip-close"
        :aria-label="t('composer.removeAttachment')"
        @click="emit('remove-attachment', file.id)"
      >
        ×
      </button>
    </div>
  </div>
</template>

<style scoped>
.composer-context-tray {
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  margin-bottom: 8px;
}

.composer-context-card {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  padding: 5px 10px 5px 7px;
  border-radius: 12px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font-size: 12.5px;
  font-weight: 500;
  box-shadow: var(--astryx-shadow-low);
}

.composer-context-card.is-paste {
  padding-left: 10px;
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
}

.composer-context-label {
  line-height: 1.2;
}

.composer-chip-close {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  cursor: pointer;
  padding: 0 2px;
  font-size: 14px;
  line-height: 1;
}

.composer-chip-close:hover {
  color: var(--astryx-color-text-primary);
}
</style>
