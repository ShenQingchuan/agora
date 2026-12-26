<script setup lang="ts">
import { FilePlus, Reply, Send, Stop } from 'kubai-icons-vue/duotone'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import BotAvatar from './BotAvatar.vue'
import ChatMarkdownContent from './ChatMarkdownContent.vue'
import { stripMarkdown } from '../utils/format'
import {
  createPastedSnippet,
  filterTriggerOptions,
  insertTriggerToken,
  isTriggerNavBlocked,
  parseActiveTrigger,
  shouldCollapsePaste,
  shouldSubmitOnKeydown,
  type ActiveTrigger,
  type ComposerSubmitPayload,
  type ComposerToken,
  type PastedSnippet,
  type TriggerOption,
} from '../composables/rich-composer'

export interface ComposerQuotedMessage {
  id: string
  role: 'user' | 'bot'
  author: string
  content: string
}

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

defineExpose({
  focus: () => textareaRef.value?.focus(),
})

const textareaRef = ref<HTMLTextAreaElement | null>(null)
const highlightRef = ref<HTMLDivElement | null>(null)
const fileInputRef = ref<HTMLInputElement | null>(null)
const attachments = ref<Array<{ id: string; name: string; sizeLabel: string }>>([])
const draft = ref(props.modelValue)
const isComposing = ref(false)
const isMarkdownPreview = ref(false)
const activeTrigger = ref<ActiveTrigger | null>(null)
const highlightedIndex = ref(0)
const tokens = ref<ComposerToken[]>([])
const pastes = ref<PastedSnippet[]>([])

function hasMarkdownSyntax(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  return /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)|(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|(\[[^\]]+\]\([^)]+\))/m.test(
    trimmed,
  )
}

function enterMarkdownEdit() {
  isMarkdownPreview.value = false
  nextTick(() => {
    const el = textareaRef.value
    if (el) {
      el.focus()
      resizeTextarea()
    }
  })
}

function handleTextareaBlur() {
  if (!showPopover.value && hasMarkdownSyntax(draft.value)) {
    isMarkdownPreview.value = true
  }
}

function readStoredDraft(key: string): string {
  if (!key || typeof window === 'undefined') return ''
  try {
    return window.localStorage.getItem(key) ?? ''
  } catch {
    return ''
  }
}

function writeStoredDraft(key: string, value: string): void {
  if (!key || typeof window === 'undefined') return
  try {
    if (value) {
      window.localStorage.setItem(key, value)
    } else {
      window.localStorage.removeItem(key)
    }
  } catch {
    // ignore storage quota errors
  }
}

watch(
  () => props.draftKey,
  (key) => {
    if (!key) return
    const saved = readStoredDraft(key)
    draft.value = saved
    isMarkdownPreview.value = false
    emit('update:modelValue', saved)
    nextTick(() => resizeTextarea())
  },
  { immediate: true },
)

watch(draft, (val) => {
  if (props.draftKey) {
    writeStoredDraft(props.draftKey, val)
  }
})

watch(
  () => props.modelValue,
  (val) => {
    if (val !== draft.value) draft.value = val
  },
)

const allOptions = computed<TriggerOption[]>(() => [...props.mentionOptions, ...props.slashOptions])

const visibleOptions = computed<TriggerOption[]>(() => {
  if (!activeTrigger.value) return []
  return filterTriggerOptions(allOptions.value, activeTrigger.value.kind, activeTrigger.value.query)
})

const showPopover = computed(() => activeTrigger.value !== null && visibleOptions.value.length > 0)

interface HighlightSegment {
  text: string
  kind: 'plain' | 'slash' | 'mention'
}

const highlightSegments = computed<HighlightSegment[]>(() => {
  const text = draft.value
  if (!text) return []

  const knownSlash = new Set(props.slashOptions.map((o) => o.label.toLowerCase()))
  const knownMention = new Set(props.mentionOptions.map((o) => o.label.toLowerCase()))
  const regex = /(^|\s)([/@][a-zA-Z0-9_-]+)/g
  const segments: HighlightSegment[] = []
  let lastIndex = 0
  let match: RegExpExecArray | null = regex.exec(text)

  while (match !== null) {
    const prefix = match[1] ?? ''
    const tokenText = match[2] ?? ''
    const tokenStart = match.index + prefix.length
    const isSlash = tokenText.startsWith('/')
    const name = tokenText.slice(1).toLowerCase()
    const matched = isSlash ? knownSlash.size === 0 || knownSlash.has(name) : knownMention.has(name)

    if (matched) {
      if (tokenStart > lastIndex) {
        segments.push({ text: text.slice(lastIndex, tokenStart), kind: 'plain' })
      }
      segments.push({ text: tokenText, kind: isSlash ? 'slash' : 'mention' })
      lastIndex = tokenStart + tokenText.length
    }
    match = regex.exec(text)
  }

  if (lastIndex < text.length) {
    segments.push({ text: text.slice(lastIndex), kind: 'plain' })
  }
  return segments
})

function syncHighlightScroll() {
  if (textareaRef.value && highlightRef.value) {
    highlightRef.value.scrollTop = textareaRef.value.scrollTop
  }
}

const canSubmit = computed(() => {
  if (props.disabled) return false
  return draft.value.trim().length > 0 || pastes.value.length > 0
})

function resizeTextarea() {
  const el = textareaRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 180)}px`
}

function updateTriggerFromCaret() {
  if (isComposing.value) return
  const el = textareaRef.value
  if (!el) {
    activeTrigger.value = null
    return
  }
  const trigger = parseActiveTrigger(draft.value, el.selectionStart ?? draft.value.length)
  activeTrigger.value = trigger
  highlightedIndex.value = 0
}

function handleInput(e: Event) {
  const target = e.target as HTMLTextAreaElement
  draft.value = target.value
  emit('update:modelValue', draft.value)
  resizeTextarea()
  updateTriggerFromCaret()
}

function handleCompositionStart() {
  isComposing.value = true
}

function handleCompositionEnd() {
  isComposing.value = false
  updateTriggerFromCaret()
}

function selectOption(option: TriggerOption) {
  if (!activeTrigger.value) return
  const result = insertTriggerToken(draft.value, activeTrigger.value, option)
  draft.value = result.nextText
  emit('update:modelValue', draft.value)

  if (!tokens.value.some((t) => t.type === result.token.type && t.id === result.token.id)) {
    tokens.value = [...tokens.value, result.token]
  }
  activeTrigger.value = null

  nextTick(() => {
    const el = textareaRef.value
    if (el) {
      el.focus()
      el.setSelectionRange(result.nextCaret, result.nextCaret)
      resizeTextarea()
    }
  })
}

function removeToken(index: number) {
  tokens.value = tokens.value.filter((_, i) => i !== index)
}

function removePaste(id: string) {
  pastes.value = pastes.value.filter((p) => p.id !== id)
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
    tokens: [...tokens.value],
    pastes: [...pastes.value],
  })
  draft.value = ''
  isMarkdownPreview.value = false
  tokens.value = []
  pastes.value = []
  attachments.value = []
  activeTrigger.value = null
  emit('update:modelValue', '')
  nextTick(() => resizeTextarea())
}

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
  attachments.value = [...attachments.value, ...next]
  input.value = ''
}

function removeAttachment(id: string) {
  attachments.value = attachments.value.filter((item) => item.id !== id)
}

function getMentionAvatar(id: string): string | undefined {
  return props.mentionOptions.find((opt) => opt.id === id)?.avatarSeed
}

function handleKeydown(e: KeyboardEvent) {
  if (isTriggerNavBlocked(isComposing.value, e)) return

  if (showPopover.value) {
    if (e.key === 'ArrowDown') {
      e.preventDefault()
      highlightedIndex.value = (highlightedIndex.value + 1) % visibleOptions.value.length
      return
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault()
      highlightedIndex.value =
        (highlightedIndex.value - 1 + visibleOptions.value.length) % visibleOptions.value.length
      return
    }
    if (e.key === 'Enter' || e.key === 'Tab') {
      const selected = visibleOptions.value[highlightedIndex.value]
      if (selected) {
        e.preventDefault()
        selectOption(selected)
        return
      }
    }
    if (e.key === 'Escape') {
      e.preventDefault()
      activeTrigger.value = null
      return
    }
  }

  if (shouldSubmitOnKeydown(e, isComposing.value)) {
    e.preventDefault()
    submit()
  }
}
</script>

<template>
  <div class="composer-inset">
    <div
      v-if="showPopover"
      class="composer-popover"
      role="listbox"
      :aria-label="t('composer.triggerMenu')"
    >
      <div class="composer-popover-title">
        {{
          activeTrigger?.kind === 'mention' ? t('composer.mentionTitle') : t('composer.slashTitle')
        }}
      </div>
      <button
        v-for="(opt, idx) in visibleOptions"
        :key="`${opt.kind}-${opt.id}`"
        type="button"
        class="composer-popover-item"
        :class="{ 'is-highlighted': idx === highlightedIndex }"
        role="option"
        :aria-selected="idx === highlightedIndex"
        @mousedown.prevent="selectOption(opt)"
      >
        <BotAvatar v-if="opt.avatarSeed" :seed="opt.avatarSeed" :size="22" />
        <span class="composer-popover-meta">
          <span class="composer-popover-label" :class="{ 'is-slash': opt.kind === 'slash' }">
            {{ opt.avatarSeed ? opt.label : `${opt.kind === 'mention' ? '@' : '/'}${opt.label}` }}
          </span>
          <span v-if="opt.description" class="composer-popover-desc">{{ opt.description }}</span>
        </span>
      </button>
    </div>

    <div v-if="pastes.length > 0 || attachments.length > 0" class="composer-context-tray">
      <div v-for="snippet in pastes" :key="snippet.id" class="composer-context-card is-paste">
        <span class="composer-context-label">
          {{ t('composer.pastedSnippet', { count: snippet.charCount }) }}
        </span>
        <button
          type="button"
          class="composer-chip-close"
          :aria-label="t('composer.removePaste')"
          @click="removePaste(snippet.id)"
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
          @click="removeAttachment(file.id)"
        >
          ×
        </button>
      </div>
    </div>

    <div class="composer-shell">
      <div v-if="quotedMessage" class="composer-quote-bar">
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
          @click="emit('clear-quote')"
        >
          ×
        </button>
      </div>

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
          @click="updateTriggerFromCaret"
          @keyup="updateTriggerFromCaret"
          @keydown="handleKeydown"
          @paste="handlePaste"
          @compositionstart="handleCompositionStart"
          @compositionend="handleCompositionEnd"
        />
      </div>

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
          @click="submit"
        >
          <Stop v-if="streaming" :size="14" color="currentColor" trigger="parent" />
          <Send v-else :size="16" color="currentColor" trigger="parent" />
        </button>
      </div>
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

.composer-context-badge {
  width: 20px;
  height: 20px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-secondary);
  font-family: var(--agora-font-mono);
  font-size: 11px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex-shrink: 0;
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

.composer-popover {
  position: absolute;
  left: 16px;
  right: 16px;
  bottom: calc(100% - 8px);
  z-index: 30;
  border-radius: var(--astryx-radius-container);
  background: var(--astryx-color-background-popover);
  border: 1px solid var(--astryx-color-border);
  box-shadow: var(--astryx-shadow-med);
  padding: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.composer-popover-title {
  padding: 4px 10px;
  font-size: 11px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
}

.composer-popover-item {
  width: 100%;
  display: flex;
  align-items: center;
  gap: 10px;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-primary);
  padding: 8px 10px;
  border-radius: var(--astryx-radius-element);
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.composer-popover-item.is-highlighted,
.composer-popover-item:hover {
  background: var(--astryx-color-overlay-hover);
}

.composer-popover-meta {
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.composer-popover-label {
  font-size: 13.5px;
  font-weight: 600;
}

.composer-popover-label.is-slash {
  font-family: var(--agora-font-mono);
  font-size: 13px;
}

.composer-popover-desc {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
