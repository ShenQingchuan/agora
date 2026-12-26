<script setup lang="ts">
import { EditorContent } from '@tiptap/vue-3'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ComposerContextTray, { type ComposerAttachment } from './composer/ComposerContextTray.vue'
import ComposerQuoteBar, { type ComposerQuotedMessage } from './composer/ComposerQuoteBar.vue'
import ComposerToolbar from './composer/ComposerToolbar.vue'
import ComposerTriggerPopover from './composer/ComposerTriggerPopover.vue'
import { useWysiwygEditor } from './composer/useWysiwygEditor'
import type {
  ComposerSubmitPayload,
  PastedSnippet,
  TriggerOption,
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

const attachments = ref<ComposerAttachment[]>([])
const pastes = ref<PastedSnippet[]>([])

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

const canSubmit = computed(() => {
  if (props.disabled) return false
  return wysiwyg.markdownText.value.trim().length > 0 || pastes.value.length > 0
})

function submit() {
  if (props.streaming) {
    emit('stop')
    return
  }
  if (!canSubmit.value) return
  emit('submit', {
    text: wysiwyg.markdownText.value.trim(),
    tokens: [...wysiwyg.tokens.value],
    pastes: [...pastes.value],
  })
  wysiwyg.clear()
  pastes.value = []
  attachments.value = []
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

    <div class="composer-shell">
      <ComposerQuoteBar
        v-if="quotedMessage"
        :quoted-message="quotedMessage"
        @clear="emit('clear-quote')"
      />

      <div class="composer-wysiwyg" @click.self="wysiwyg.focus()">
        <EditorContent v-if="wysiwyg.editor.value" :editor="wysiwyg.editor.value" />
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
