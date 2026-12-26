<script setup lang="ts">
import { FilePlus, Send, Stop } from 'kubai-icons-vue/duotone'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComposerAttachment } from './ComposerContextTray.vue'

const props = defineProps<{
  disabled: boolean
  canSubmit: boolean
  streaming: boolean
}>()

const emit = defineEmits<{
  'add-attachments': [files: ComposerAttachment[]]
  submit: []
}>()

const { t } = useI18n()
const fileInputRef = ref<HTMLInputElement | null>(null)

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function openFilePicker() {
  if (props.disabled) return
  fileInputRef.value?.click()
}

function handleFileSelect(e: Event) {
  const input = e.target as HTMLInputElement
  const files = input.files
  if (!files || files.length === 0) return
  const next = Array.from(files).map((file, idx) => ({
    id: `${Date.now()}-${idx}-${file.name}`,
    name: file.name,
    sizeLabel: formatFileSize(file.size),
  }))
  emit('add-attachments', next)
  input.value = ''
}
</script>

<template>
  <div class="composer-toolbar">
    <div class="composer-tools">
      <input
        ref="fileInputRef"
        type="file"
        multiple
        class="composer-file-input"
        @change="handleFileSelect"
      />
      <button
        type="button"
        class="composer-tool-btn"
        :title="t('composer.addAttachment')"
        :aria-label="t('composer.addAttachment')"
        :disabled="disabled"
        @click="openFilePicker"
      >
        <FilePlus :size="17" color="currentColor" trigger="parent" />
      </button>
      <slot name="toolbar-left" />
    </div>
    <button
      type="button"
      class="composer-send-btn"
      :class="{ 'is-ready': canSubmit || streaming }"
      :disabled="!canSubmit && !streaming"
      :aria-label="streaming ? t('composer.stop') : t('composer.send')"
      @click="emit('submit')"
    >
      <Stop v-if="streaming" :size="14" color="currentColor" trigger="parent" />
      <Send v-else :size="16" color="currentColor" trigger="parent" />
    </button>
  </div>
</template>

<style scoped>
.composer-toolbar {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
}

.composer-tools {
  display: flex;
  align-items: center;
  gap: 4px;
}

.composer-file-input {
  display: none;
}

.composer-tool-btn {
  width: 28px;
  height: 28px;
  border: none;
  border-radius: var(--astryx-radius-full);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-family: var(--agora-font-mono);
  font-size: 13.5px;
  font-weight: 600;
  display: grid;
  place-items: center;
  cursor: pointer;
}

.composer-tool-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.composer-send-btn {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: var(--astryx-radius-full);
  display: grid;
  place-items: center;
  flex-shrink: 0;
  cursor: not-allowed;
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-disabled);
  transition:
    background 125ms cubic-bezier(0.24, 1, 0.4, 1),
    color 125ms cubic-bezier(0.24, 1, 0.4, 1),
    transform 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.composer-send-btn.is-ready {
  cursor: pointer;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.composer-send-btn.is-ready:hover {
  transform: scale(1.04);
}
</style>
