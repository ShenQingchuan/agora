<script setup lang="ts">
import { Spinner } from '@astryx-vue/core'
import { RotateCw } from 'kubai-icons-vue/duotone'
import { useI18n } from 'vue-i18n'
import type { ChatImageRefDTO } from '../../../core/actor/protocol'

export interface ChatImageDraft {
  id: string
  previewUrl: string
  name: string
  status: 'uploading' | 'ready' | 'error'
  file: File
  uploaded?: ChatImageRefDTO
  error?: string
}

defineProps<{
  drafts: ChatImageDraft[]
}>()

const emit = defineEmits<{
  remove: [id: string]
  retry: [id: string]
}>()

const { t } = useI18n()
</script>

<template>
  <div v-if="drafts.length > 0" class="chat-image-drafts">
    <div
      v-for="draft in drafts"
      :key="draft.id"
      class="draft-tile"
      :class="{
        'is-uploading': draft.status === 'uploading',
        'is-error': draft.status === 'error',
      }"
    >
      <img :src="draft.previewUrl" :alt="draft.name" class="draft-img" />

      <div v-if="draft.status === 'uploading'" class="draft-overlay">
        <Spinner size="md" shade="onMedia" />
      </div>

      <button
        v-else-if="draft.status === 'error'"
        type="button"
        class="draft-overlay draft-retry-btn"
        :aria-label="t('common.retry')"
        :title="t('common.retry')"
        @click="emit('retry', draft.id)"
      >
        <span class="icon-wrap" aria-hidden="true">
          <RotateCw :size="16" color="currentColor" trigger="parent" />
        </span>
      </button>

      <button
        type="button"
        class="draft-remove-btn"
        :aria-label="t('composer.removeImage')"
        :title="t('composer.removeImage')"
        @click="emit('remove', draft.id)"
      >
        <svg width="10" height="10" viewBox="0 0 12 12" fill="none" aria-hidden="true">
          <path
            d="M3 3l6 6M9 3l-6 6"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
          />
        </svg>
      </button>
    </div>
  </div>
</template>

<style scoped>
.chat-image-drafts {
  display: flex;
  align-items: center;
  gap: 8px;
  overflow-x: auto;
  padding: 10px 12px 0;
  scrollbar-width: none;
}

.chat-image-drafts::-webkit-scrollbar {
  display: none;
}

.draft-tile {
  position: relative;
  flex: 0 0 auto;
  width: 60px;
  height: 60px;
  border-radius: 10px;
  border: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  animation: draft-enter 125ms cubic-bezier(0.24, 1, 0.4, 1) both;
}

.draft-tile.is-error {
  border-color: var(--astryx-color-text-error);
}

.draft-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  border-radius: 9px;
  transition: opacity 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.draft-tile.is-uploading .draft-img {
  opacity: 0.5;
}

.draft-overlay {
  position: absolute;
  inset: 0;
  border-radius: 9px;
  display: grid;
  place-items: center;
  background: color-mix(in srgb, var(--agora-bg) 38%, transparent);
}

.draft-retry-btn {
  border: none;
  padding: 0;
  cursor: pointer;
  color: var(--astryx-color-text-error);
  background: color-mix(in srgb, var(--astryx-color-text-error) 14%, var(--agora-bg));
}

.draft-retry-btn:focus-visible {
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: 1px;
}

.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap :deep(svg) {
  display: block;
}

.draft-remove-btn {
  position: absolute;
  top: -6px;
  right: -6px;
  width: 18px;
  height: 18px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  display: grid;
  place-items: center;
  background: var(--astryx-color-text-primary);
  color: var(--agora-bg);
  box-shadow: 0 0 0 2px var(--agora-bg);
  cursor: pointer;
  opacity: 0;
  transition: opacity 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.draft-remove-btn::after {
  content: '';
  position: absolute;
  inset: -5px;
}

.draft-remove-btn svg {
  display: block;
}

.draft-tile:hover .draft-remove-btn,
.draft-tile:focus-within .draft-remove-btn,
.draft-tile.is-error .draft-remove-btn {
  opacity: 1;
}

.draft-remove-btn:focus-visible {
  opacity: 1;
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: 1px;
}

@media (hover: none) {
  .draft-remove-btn {
    opacity: 1;
  }
}

@media (max-width: 600px) {
  .draft-tile {
    width: 56px;
    height: 56px;
  }
}

@keyframes draft-enter {
  from {
    opacity: 0;
    transform: scale(0.92);
  }
  to {
    opacity: 1;
    transform: scale(1);
  }
}

@media (prefers-reduced-motion: reduce) {
  .draft-tile {
    animation: none;
  }
  .draft-img,
  .draft-remove-btn {
    transition: none;
  }
}
</style>
