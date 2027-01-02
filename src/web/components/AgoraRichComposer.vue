<script setup lang="ts">
import { EditorContent } from '@tiptap/vue-3'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ChatImageRefDTO } from '../../core/actor/protocol'
import type {
  ComposerSubmitPayload,
  PastedSnippet,
  TriggerOption,
} from '../composables/rich-composer'
import { pushToast } from '../composables/useToast'
import { apiFetch } from '../utils/runtime'
import ChatImageDrafts, { type ChatImageDraft } from './chat/ChatImageDrafts.vue'
import ComposerContextTray, { type ComposerAttachment } from './composer/ComposerContextTray.vue'
import ComposerQuoteBar, { type ComposerQuotedMessage } from './composer/ComposerQuoteBar.vue'
import ComposerToolbar from './composer/ComposerToolbar.vue'
import ComposerTriggerPopover from './composer/ComposerTriggerPopover.vue'
import { useWysiwygEditor } from './composer/useWysiwygEditor'

export type { ComposerQuotedMessage }

const MAX_CHAT_IMAGES = 4
const MAX_CHAT_IMAGE_BYTES = 10 * 1024 * 1024
const ALLOWED_IMAGE_TYPES = new Set([
  'image/png',
  'image/jpeg',
  'image/webp',
  'image/gif',
  'image/avif',
])

const props = withDefaults(
  defineProps<{
    modelValue?: string
    botId?: string
    draftKey?: string
    placeholder?: string
    disabled?: boolean
    streaming?: boolean
    mentionOptions?: TriggerOption[]
    slashOptions?: TriggerOption[]
    quotedMessage?: ComposerQuotedMessage | null
  }>(),
  {
    modelValue: '',
    botId: '',
    draftKey: '',
    placeholder: '',
    disabled: false,
    streaming: false,
    mentionOptions: () => [],
    slashOptions: () => [],
    quotedMessage: null,
  },
)

const { t } = useI18n()
const resolvedPlaceholder = computed(() => props.placeholder || t('composer.defaultPlaceholder'))
const imagesEnabled = computed(() => Boolean(props.botId))

const emit = defineEmits<{
  'update:modelValue': [value: string]
  submit: [payload: ComposerSubmitPayload]
  stop: []
  'clear-quote': []
}>()

const attachments = ref<ComposerAttachment[]>([])
const pastes = ref<PastedSnippet[]>([])
const imageDrafts = ref<ChatImageDraft[]>([])
const isDraggingImage = ref(false)
let dragCounter = 0
let draftSeq = 0

const wysiwyg = useWysiwygEditor({
  modelValue: () => props.modelValue,
  draftKey: () => props.draftKey,
  placeholder: () => resolvedPlaceholder.value,
  disabled: () => props.disabled,
  mentionOptions: () => props.mentionOptions,
  slashOptions: () => props.slashOptions,
  onModelValueChange: (val) => emit('update:modelValue', val),
  onCollapsedPaste: (snippet) => {
    pastes.value = [...pastes.value, snippet]
  },
  onSubmit: submit,
})

defineExpose({
  focus: () => wysiwyg.focus(),
})

const hasPendingOrErroredImages = computed(() =>
  imageDrafts.value.some((d) => d.status === 'uploading' || d.status === 'error'),
)

const readyImages = computed<ChatImageRefDTO[]>(() =>
  imageDrafts.value
    .filter(
      (d): d is ChatImageDraft & { uploaded: ChatImageRefDTO } =>
        d.status === 'ready' && Boolean(d.uploaded),
    )
    .map((d) => d.uploaded),
)

const canSubmit = computed(() => {
  if (props.disabled) return false
  if (hasPendingOrErroredImages.value) return false
  return (
    wysiwyg.markdownText.value.trim().length > 0 ||
    pastes.value.length > 0 ||
    readyImages.value.length > 0
  )
})

function revokeDraftUrl(url: string) {
  if (url.startsWith('blob:')) {
    try {
      URL.revokeObjectURL(url)
    } catch {
      // ignore
    }
  }
}

function clearImageDrafts() {
  for (const draft of imageDrafts.value) {
    revokeDraftUrl(draft.previewUrl)
  }
  imageDrafts.value = []
}

onBeforeUnmount(() => {
  clearImageDrafts()
})

watch(
  () => props.botId,
  () => {
    clearImageDrafts()
  },
)

async function probeImageDimensions(file: File): Promise<{ width?: number; height?: number }> {
  if (typeof createImageBitmap !== 'function') return {}
  try {
    const bitmap = await createImageBitmap(file)
    const result = { width: bitmap.width, height: bitmap.height }
    bitmap.close()
    return result
  } catch {
    return {}
  }
}

async function uploadDraft(draftId: string) {
  const targetBotId = props.botId
  const target = imageDrafts.value.find((d) => d.id === draftId)
  if (!target || !targetBotId) return
  target.status = 'uploading'
  target.error = undefined

  try {
    const dims = await probeImageDimensions(target.file)
    if (props.botId !== targetBotId) return
    const formData = new FormData()
    formData.append('file', target.file, target.name)
    if (dims.width) formData.append('width', String(dims.width))
    if (dims.height) formData.append('height', String(dims.height))

    const res = await apiFetch(`/api/bots/${encodeURIComponent(targetBotId)}/images`, {
      method: 'POST',
      body: formData,
    })
    const json = (await res.json().catch(() => null)) as {
      image?: ChatImageRefDTO
      error?: { message?: string }
    } | null

    if (props.botId !== targetBotId) return
    const current = imageDrafts.value.find((d) => d.id === draftId)
    if (!current) return

    if (!res.ok || !json?.image) {
      current.status = 'error'
      current.error = json?.error?.message || t('composer.imageUploadFailed')
      pushToast({ message: current.error, tone: 'error' })
      return
    }

    current.status = 'ready'
    current.uploaded = json.image
  } catch {
    if (props.botId !== targetBotId) return
    const current = imageDrafts.value.find((d) => d.id === draftId)
    if (!current) return
    current.status = 'error'
    current.error = t('composer.imageUploadFailed')
    pushToast({ message: current.error, tone: 'error' })
  }
}

function enqueueImageFiles(files: File[]) {
  if (!imagesEnabled.value || props.disabled || files.length === 0) return
  const remaining = MAX_CHAT_IMAGES - imageDrafts.value.length
  if (remaining <= 0) {
    pushToast({ message: t('composer.imageLimitReached'), tone: 'error' })
    return
  }

  let exceededLimit = false
  const accepted: ChatImageDraft[] = []

  for (const file of files) {
    if (accepted.length >= remaining) {
      exceededLimit = true
      break
    }
    if (!ALLOWED_IMAGE_TYPES.has(file.type.toLowerCase())) {
      pushToast({ message: t('composer.imageUnsupported'), tone: 'error' })
      continue
    }
    if (file.size <= 0 || file.size > MAX_CHAT_IMAGE_BYTES) {
      pushToast({ message: t('composer.imageTooLarge'), tone: 'error' })
      continue
    }
    draftSeq += 1
    accepted.push({
      id: `img-draft-${Date.now()}-${draftSeq}`,
      previewUrl: URL.createObjectURL(file),
      name: file.name || `image-${draftSeq}.png`,
      status: 'uploading',
      file,
    })
  }

  if (exceededLimit) {
    pushToast({ message: t('composer.imageLimitReached'), tone: 'error' })
  }
  if (accepted.length === 0) return

  imageDrafts.value = [...imageDrafts.value, ...accepted]
  for (const draft of accepted) {
    void uploadDraft(draft.id)
  }
}

function removeImageDraft(id: string) {
  const target = imageDrafts.value.find((d) => d.id === id)
  if (target) revokeDraftUrl(target.previewUrl)
  imageDrafts.value = imageDrafts.value.filter((d) => d.id !== id)
}

function retryImageDraft(id: string) {
  void uploadDraft(id)
}

function handlePaste(event: ClipboardEvent) {
  if (!imagesEnabled.value || props.disabled) return
  const items = event.clipboardData?.items
  if (!items || items.length === 0) return
  const imageFiles: File[] = []
  for (const item of Array.from(items)) {
    if (item.kind === 'file' && item.type.startsWith('image/')) {
      const file = item.getAsFile()
      if (file) imageFiles.push(file)
    }
  }
  if (imageFiles.length > 0) {
    event.preventDefault()
    enqueueImageFiles(imageFiles)
  }
}

function hasImageFileDrag(event: DragEvent): boolean {
  const items = event.dataTransfer?.items
  if (!items) return false
  return Array.from(items).some((item) => item.kind === 'file' && item.type.startsWith('image/'))
}

function handleDragEnter(event: DragEvent) {
  if (!imagesEnabled.value || props.disabled) return
  if (!hasImageFileDrag(event)) return
  dragCounter += 1
  isDraggingImage.value = true
}

function handleDragOver(event: DragEvent) {
  if (!imagesEnabled.value || props.disabled) return
  if (!hasImageFileDrag(event)) return
  event.preventDefault()
}

function handleDragLeave() {
  if (dragCounter > 0) dragCounter -= 1
  if (dragCounter === 0) isDraggingImage.value = false
}

function handleDrop(event: DragEvent) {
  dragCounter = 0
  isDraggingImage.value = false
  if (!imagesEnabled.value || props.disabled) return
  const files = event.dataTransfer?.files
  if (!files || files.length === 0) return
  const imageFiles = Array.from(files).filter((f) => f.type.startsWith('image/'))
  if (imageFiles.length > 0) {
    event.preventDefault()
    enqueueImageFiles(imageFiles)
  }
}

function submit() {
  if (props.streaming) {
    emit('stop')
    return
  }
  if (!canSubmit.value) return
  const uploadedImages = readyImages.value
  emit('submit', {
    text: wysiwyg.markdownText.value.trim(),
    tokens: [...wysiwyg.tokens.value],
    pastes: [...pastes.value],
    ...(uploadedImages.length > 0 ? { images: [...uploadedImages] } : {}),
  })
  wysiwyg.clear()
  pastes.value = []
  attachments.value = []
  clearImageDrafts()
}

function removePaste(id: string) {
  pastes.value = pastes.value.filter((p) => p.id !== id)
}

function addAttachments(next: ComposerAttachment[]) {
  attachments.value = [...attachments.value, ...next]
}

function removeAttachment(id: string) {
  attachments.value = attachments.value.filter((item) => item.id !== id)
}
</script>

<template>
  <div
    class="composer-inset"
    @paste="handlePaste"
    @dragenter="handleDragEnter"
    @dragover="handleDragOver"
    @dragleave="handleDragLeave"
    @drop="handleDrop"
  >
    <ComposerTriggerPopover
      :visible="wysiwyg.showPopover.value"
      :trigger-kind="wysiwyg.activeTrigger.value?.kind ?? null"
      :options="wysiwyg.visibleOptions.value"
      :highlighted-index="wysiwyg.highlightedIndex.value"
      @select="wysiwyg.selectOption"
    />

    <ComposerContextTray
      :pastes="pastes"
      :attachments="attachments"
      @remove-paste="removePaste"
      @remove-attachment="removeAttachment"
    />

    <div class="composer-shell" :class="{ 'is-dragging-image': isDraggingImage }">
      <ComposerQuoteBar
        v-if="quotedMessage"
        :quoted-message="quotedMessage"
        @clear="emit('clear-quote')"
      />

      <ChatImageDrafts
        v-if="imagesEnabled && imageDrafts.length > 0"
        :drafts="imageDrafts"
        @remove="removeImageDraft"
        @retry="retryImageDraft"
      />

      <div class="composer-wysiwyg" @click.self="wysiwyg.focus()">
        <EditorContent v-if="wysiwyg.editor.value" :editor="wysiwyg.editor.value" />
      </div>

      <ComposerToolbar
        :disabled="disabled"
        :can-submit="canSubmit"
        :streaming="streaming"
        :enable-images="imagesEnabled"
        :image-count="imageDrafts.length"
        :max-images="MAX_CHAT_IMAGES"
        @add-attachments="addAttachments"
        @add-images="enqueueImageFiles"
        @submit="submit"
      >
        <template #toolbar-left>
          <slot name="toolbar-left" />
        </template>
      </ComposerToolbar>
    </div>
  </div>
</template>

<style scoped>
.composer-inset {
  position: relative;
  padding: 12px 16px 16px;
}

.composer-shell {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 12px 12px 10px 16px;
  border-radius: 20px;
  background: var(--agora-surface-subtle);
  box-shadow: var(--astryx-shadow-low);
  transition: box-shadow 140ms cubic-bezier(0.24, 1, 0.4, 1);
}

.composer-shell:focus-within {
  box-shadow: var(--astryx-shadow-med);
}

.composer-shell.is-dragging-image {
  outline: 1.5px dashed var(--agora-border);
  outline-offset: -1.5px;
  background: var(--agora-surface-subtle);
}

.composer-wysiwyg {
  width: 100%;
  min-height: 24px;
  max-height: 220px;
  overflow-y: auto;
  cursor: text;
}

.composer-wysiwyg :deep(.composer-prosemirror) {
  outline: none;
  font-family: var(--agora-font-sans);
  font-size: 14.5px;
  line-height: 1.55;
  color: var(--astryx-color-text-primary);
  overflow-wrap: anywhere;
  text-autospace: normal;
  text-spacing-trim: normal;
}

.composer-wysiwyg :deep(.composer-prosemirror p) {
  margin: 0 0 0.4em;
}

.composer-wysiwyg :deep(.composer-prosemirror p:last-child) {
  margin-bottom: 0;
}

.composer-wysiwyg :deep(.composer-prosemirror p.is-editor-empty:first-child::before) {
  content: attr(data-placeholder);
  float: left;
  height: 0;
  pointer-events: none;
  color: var(--astryx-color-text-secondary);
}

.composer-wysiwyg :deep(.composer-prosemirror h1) {
  margin: 0.7em 0 0.25em;
  font-size: 1.35rem;
  font-weight: 700;
  line-height: 1.28;
}

.composer-wysiwyg :deep(.composer-prosemirror h2) {
  margin: 0.65em 0 0.25em;
  font-size: 1.18rem;
  font-weight: 650;
  line-height: 1.32;
}

.composer-wysiwyg :deep(.composer-prosemirror h3),
.composer-wysiwyg :deep(.composer-prosemirror h4) {
  margin: 0.55em 0 0.2em;
  font-size: 1.04rem;
  font-weight: 600;
  line-height: 1.38;
}

.composer-wysiwyg :deep(.composer-prosemirror :first-child) {
  margin-top: 0;
}

.composer-wysiwyg :deep(.composer-prosemirror strong) {
  font-weight: 700;
}

.composer-wysiwyg :deep(.composer-prosemirror em) {
  font-style: italic;
}

.composer-wysiwyg :deep(.composer-prosemirror ul) {
  margin: 0 0 0.4em;
  padding-left: 1.35em;
  list-style-type: disc;
}

.composer-wysiwyg :deep(.composer-prosemirror ol) {
  margin: 0 0 0.4em;
  padding-left: 1.35em;
  list-style-type: decimal;
}

.composer-wysiwyg :deep(.composer-prosemirror li) {
  margin: 0.12em 0;
  display: list-item;
}

.composer-wysiwyg :deep(.composer-prosemirror li > p) {
  margin: 0;
}

.composer-wysiwyg :deep(.composer-prosemirror blockquote) {
  margin: 0.35em 0;
  padding-left: 0.8em;
  border-left: 2px solid var(--agora-border);
  color: var(--astryx-color-text-secondary);
}

.composer-wysiwyg :deep(.composer-prosemirror code) {
  font-family: var(--agora-font-mono);
  font-size: 0.85em;
  padding: 0.1em 0.35em;
  border-radius: 5px;
  background: var(--agora-neutral);
  text-autospace: no-autospace;
  text-spacing-trim: space-all;
}

.composer-wysiwyg :deep(.composer-prosemirror pre) {
  margin: 0.4em 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
  overflow-x: auto;
  text-autospace: no-autospace;
  text-spacing-trim: space-all;
}

.composer-wysiwyg :deep(.composer-prosemirror pre code) {
  padding: 0;
  background: transparent;
}

.composer-wysiwyg :deep(.composer-prosemirror a) {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 0.25em;
}
</style>
