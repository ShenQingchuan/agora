<script setup lang="ts">
import { IconButton } from '@astryx-vue/core'
import { FilePlus, Image as ImageIcon, Send, Stop } from 'kubai-icons-vue/duotone'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ComposerAttachment } from './ComposerContextTray.vue'

const props = withDefaults(
  defineProps<{
    disabled: boolean
    canSubmit: boolean
    streaming: boolean
    enableImages?: boolean
    imageCount?: number
    maxImages?: number
  }>(),
  {
    enableImages: false,
    imageCount: 0,
    maxImages: 4,
  },
)

const emit = defineEmits<{
  'add-attachments': [files: ComposerAttachment[]]
  'add-images': [files: File[]]
  submit: []
}>()

const { t } = useI18n()
const fileInputRef = ref<HTMLInputElement | null>(null)
const imageInputRef = ref<HTMLInputElement | null>(null)

const imageButtonDisabled = computed(() => props.disabled || props.imageCount >= props.maxImages)

function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`
}

function openFilePicker() {
  if (props.disabled) return
  fileInputRef.value?.click()
}

function openImagePicker() {
  if (imageButtonDisabled.value) return
  imageInputRef.value?.click()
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

function handleImageSelect(e: Event) {
  const input = e.target as HTMLInputElement
  const files = input.files
  if (!files || files.length === 0) return
  emit('add-images', Array.from(files))
  input.value = ''
}
</script>

<template>
  <div class="composer-toolbar">
    <div class="composer-tools">
      <input
        v-if="enableImages"
        ref="imageInputRef"
        type="file"
        accept="image/png,image/jpeg,image/webp,image/gif,image/avif"
        multiple
        class="composer-file-input"
        @change="handleImageSelect"
      />
      <IconButton
        v-if="enableImages"
        variant="ghost"
        size="sm"
        class="composer-tool-btn"
        :class="{ 'is-disabled': imageButtonDisabled }"
        :label="t('composer.addImage')"
        :title="t('composer.addImage')"
        :is-disabled="imageButtonDisabled"
        @click="openImagePicker"
      >
        <span class="icon-wrap" aria-hidden="true">
          <ImageIcon :size="17" color="currentColor" trigger="parent" />
        </span>
      </IconButton>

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
        <span class="icon-wrap" aria-hidden="true">
          <FilePlus :size="17" color="currentColor" trigger="parent" />
        </span>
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

.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap :deep(svg) {
  display: block;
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

.composer-tool-btn:hover:not(:disabled):not(.is-disabled) {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.composer-tool-btn:disabled,
.composer-tool-btn.is-disabled {
  opacity: 0.4;
  cursor: not-allowed;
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
