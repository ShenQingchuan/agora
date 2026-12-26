<script setup lang="ts">
import { computed, nextTick, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ChatMarkdownContent from './ChatMarkdownContent.vue'
import ComposerContextTray, { type ComposerAttachment } from './composer/ComposerContextTray.vue'
import ComposerQuoteBar, { type ComposerQuotedMessage } from './composer/ComposerQuoteBar.vue'
import ComposerToolbar from './composer/ComposerToolbar.vue'
import ComposerTriggerPopover from './composer/ComposerTriggerPopover.vue'
import { hasMarkdownSyntax, useComposerDraft } from './composer/useComposerDraft'
import { useComposerTriggers } from './composer/useComposerTriggers'
import {
  createPastedSnippet,
  shouldCollapsePaste,
  type ComposerSubmitPayload,
  type PastedSnippet,
  type TriggerOption,
} from '../composables/rich-composer'

export type { ComposerQuotedMessage }

const props = withDefaults(
  defineProps<{
    modelValue?: string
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

const emit = defineEmits<{
  'update:modelValue': [value: string]
  submit: [payload: ComposerSubmitPayload]
  stop: []
  'clear-quote': []
}>()

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const highlightRef = ref<HTMLDivElement | null>(null)
const attachments = ref<ComposerAttachment[]>([])
const pastes = ref<PastedSnippet[]>([])

defineExpose({
  focus: () => textareaRef.value?.focus(),
})

const showPopoverRef = computed(() => triggers.showPopover.value)

const {
  draft,
  isMarkdownPreview,
  highlightSegments,
  resizeTextarea,
  syncHighlightScroll,
  enterMarkdownEdit,
  handleTextareaBlur,
} = useComposerDraft({
  modelValue: () => props.modelValue,
  draftKey: () => props.draftKey,
  mentionOptions: () => props.mentionOptions,
  slashOptions: () => props.slashOptions,
  showPopover: showPopoverRef,
  textareaRef,
  highlightRef,
  onModelValueChange: (val) => emit('update:modelValue', val),
})

const triggers = useComposerTriggers({
  draft,
  textareaRef,
  mentionOptions: () => props.mentionOptions,
  slashOptions: () => props.slashOptions,
  onModelValueChange: (val) => emit('update:modelValue', val),
  onResize: resizeTextarea,
  onSubmit: submit,
})

const canSubmit = computed(() => {
  if (props.disabled) return false
  return draft.value.trim().length > 0 || pastes.value.length > 0
})

function handleInput(e: Event) {
  const target = e.target as HTMLTextAreaElement
  draft.value = target.value
  emit('update:modelValue', draft.value)
  resizeTextarea()
  triggers.updateTriggerFromCaret()
}

function handlePaste(e: ClipboardEvent) {
  const pasted = e.clipboardData?.getData('text/plain')
  if (!pasted) return
  if (hasMarkdownSyntax(pasted)) {
    e.preventDefault()
    const el = textareaRef.value
    const start = el?.selectionStart ?? draft.value.length
    const end = el?.selectionEnd ?? draft.value.length
    draft.value = `${draft.value.slice(0, start)}${pasted}${draft.value.slice(end)}`
    emit('update:modelValue', draft.value)
    isMarkdownPreview.value = true
    nextTick(() => resizeTextarea())
    return
  }
  if (!shouldCollapsePaste(pasted)) return
  e.preventDefault()
  pastes.value = [...pastes.value, createPastedSnippet(pasted)]
}

function submit() {
  if (props.streaming) {
    emit('stop')
    return
  }
  if (!canSubmit.value) return
  emit('submit', {
    text: draft.value.trim(),
    tokens: [...triggers.tokens.value],
    pastes: [...pastes.value],
  })
  draft.value = ''
  isMarkdownPreview.value = false
  pastes.value = []
  attachments.value = []
  triggers.resetTriggers()
  emit('update:modelValue', '')
  nextTick(() => resizeTextarea())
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
  <div class="composer-inset">
    <ComposerTriggerPopover
      :visible="triggers.showPopover.value"
      :trigger-kind="triggers.activeTrigger.value?.kind ?? null"
      :options="triggers.visibleOptions.value"
      :highlighted-index="triggers.highlightedIndex.value"
      @select="triggers.selectOption"
    />

    <ComposerContextTray
      :pastes="pastes"
      :attachments="attachments"
      @remove-paste="removePaste"
      @remove-attachment="removeAttachment"
    />

    <div class="composer-shell">
      <ComposerQuoteBar
        v-if="quotedMessage"
        :quoted-message="quotedMessage"
        @clear="emit('clear-quote')"
      />

      <div
        v-if="isMarkdownPreview && draft.trim()"
        class="composer-markdown-preview"
        role="button"
        tabindex="0"
        @click="enterMarkdownEdit"
        @keydown.enter.prevent="submit"
      >
        <ChatMarkdownContent :content="draft" />
      </div>

      <div v-else class="composer-editor-wrap">
        <div ref="highlightRef" class="composer-highlight-layer" aria-hidden="true">
          <template v-for="(seg, idx) in highlightSegments" :key="idx">
            <mark v-if="seg.kind !== 'plain'" class="inline-cmd-chip">{{ seg.text }}</mark>
            <span v-else>{{ seg.text }}</span>
          </template>
          <span v-if="draft.endsWith('\n')">&#8203;</span>
        </div>
        <textarea
          ref="textareaRef"
          :value="draft"
          :placeholder="resolvedPlaceholder"
          :disabled="disabled"
          rows="1"
          class="composer-textarea"
          @input="handleInput"
          @blur="handleTextareaBlur"
          @scroll="syncHighlightScroll"
          @click="triggers.updateTriggerFromCaret"
          @keyup="triggers.updateTriggerFromCaret"
          @keydown="triggers.handleKeydown"
          @paste="handlePaste"
          @compositionstart="triggers.handleCompositionStart"
          @compositionend="triggers.handleCompositionEnd"
        />
      </div>

      <ComposerToolbar
        :disabled="disabled"
        :can-submit="canSubmit"
        :streaming="streaming"
        @add-attachments="addAttachments"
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

.composer-markdown-preview {
  max-height: 220px;
  overflow-y: auto;
  padding: 2px 4px 2px 0;
  cursor: text;
  border-radius: 8px;
}

.composer-markdown-preview:focus-visible {
  outline: none;
}

.composer-editor-wrap {
  position: relative;
  width: 100%;
}

.composer-highlight-layer {
  position: absolute;
  inset: 0;
  pointer-events: none;
  overflow: hidden;
  white-space: pre-wrap;
  word-wrap: break-word;
  overflow-wrap: break-word;
  font-family: var(--agora-font-sans);
  font-size: 14.5px;
  line-height: 1.55;
  color: var(--astryx-color-text-primary);
  padding: 0;
}

.inline-cmd-chip {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  border-radius: 6px;
  box-shadow: 0 0 0 2px var(--agora-neutral);
  font-weight: 500;
}

.composer-textarea {
  position: relative;
  display: block;
  width: 100%;
  border: none;
  outline: none;
  resize: none;
  background: transparent;
  color: transparent;
  caret-color: var(--astryx-color-text-primary);
  font-family: var(--agora-font-sans);
  font-size: 14.5px;
  line-height: 1.55;
  min-height: 24px;
  max-height: 180px;
  padding: 0;
}

.composer-textarea::selection {
  background: rgba(120, 140, 255, 0.28);
}

.composer-textarea::placeholder {
  color: var(--astryx-color-text-secondary);
}
</style>
