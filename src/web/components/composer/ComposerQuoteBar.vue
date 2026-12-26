<script setup lang="ts">
import { Reply } from 'kubai-icons-vue/duotone'
import { useI18n } from 'vue-i18n'
import { stripMarkdown } from '../../utils/format'

export interface ComposerQuotedMessage {
  id: string
  role: 'user' | 'bot'
  author: string
  content: string
}

defineProps<{
  quotedMessage: ComposerQuotedMessage
}>()

const emit = defineEmits<{
  clear: []
}>()

const { t } = useI18n()
</script>

<template>
  <div class="composer-quote-bar">
    <div class="composer-quote-body">
      <span class="composer-quote-author">
        <Reply :size="13" color="currentColor" trigger="none" />
        <span>{{ t('bots.quoting', { author: quotedMessage.author }) }}</span>
      </span>
      <span class="composer-quote-preview">
        {{ stripMarkdown(quotedMessage.content) }}
      </span>
    </div>
    <button
      type="button"
      class="composer-quote-close"
      :aria-label="t('bots.clearQuote')"
      @click="emit('clear')"
    >
      ×
    </button>
  </div>
</template>

<style scoped>
.composer-quote-bar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 7px 10px;
  border-radius: 10px;
  background: var(--agora-neutral);
}

.composer-quote-body {
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.composer-quote-author {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 11.5px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
}

.composer-quote-preview {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.composer-quote-close {
  width: 22px;
  height: 22px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 15px;
  line-height: 1;
  cursor: pointer;
  flex-shrink: 0;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.composer-quote-close:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}
</style>
