import { computed, nextTick, ref, watch, type ComputedRef, type Ref } from 'vue'
import type { TriggerOption } from '../../composables/rich-composer'

export interface HighlightSegment {
  text: string
  kind: 'plain' | 'slash' | 'mention'
}

export function hasMarkdownSyntax(text: string): boolean {
  const trimmed = text.trim()
  if (!trimmed) return false
  return /(^|\n)\s{0,3}(#{1,6}\s|[-*+]\s|\d+\.\s|>\s|```)|(\*\*[^*\n]+\*\*)|(`[^`\n]+`)|(\[[^\]]+\]\([^)]+\))/m.test(
    trimmed,
  )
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

export interface UseComposerDraftOptions {
  modelValue: () => string
  draftKey: () => string
  mentionOptions: () => TriggerOption[]
  slashOptions: () => TriggerOption[]
  showPopover: ComputedRef<boolean>
  textareaRef: Ref<HTMLTextAreaElement | null>
  highlightRef: Ref<HTMLDivElement | null>
  onModelValueChange: (value: string) => void
}

export function useComposerDraft(options: UseComposerDraftOptions) {
  const draft = ref(options.modelValue())
  const isMarkdownPreview = ref(false)

  function resizeTextarea() {
    const el = options.textareaRef.value
    if (!el) return
    el.style.height = 'auto'
    el.style.height = `${Math.min(el.scrollHeight, 180)}px`
  }

  function syncHighlightScroll() {
    if (options.textareaRef.value && options.highlightRef.value) {
      options.highlightRef.value.scrollTop = options.textareaRef.value.scrollTop
    }
  }

  function enterMarkdownEdit() {
    isMarkdownPreview.value = false
    nextTick(() => {
      const el = options.textareaRef.value
      if (el) {
        el.focus()
        resizeTextarea()
      }
    })
  }

  function handleTextareaBlur() {
    if (!options.showPopover.value && hasMarkdownSyntax(draft.value)) {
      isMarkdownPreview.value = true
    }
  }

  watch(
    options.draftKey,
    (key) => {
      if (!key) return
      const saved = readStoredDraft(key)
      draft.value = saved
      isMarkdownPreview.value = false
      options.onModelValueChange(saved)
      nextTick(() => resizeTextarea())
    },
    { immediate: true },
  )

  watch(draft, (val) => {
    const key = options.draftKey()
    if (key) {
      writeStoredDraft(key, val)
    }
  })

  watch(options.modelValue, (val) => {
    if (val !== draft.value) draft.value = val
  })

  const highlightSegments = computed<HighlightSegment[]>(() => {
    const text = draft.value
    if (!text) return []

    const knownSlash = new Set(options.slashOptions().map((o) => o.label.toLowerCase()))
    const knownMention = new Set(options.mentionOptions().map((o) => o.label.toLowerCase()))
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
      const matched = isSlash
        ? knownSlash.size === 0 || knownSlash.has(name)
        : knownMention.has(name)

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

  return {
    draft,
    isMarkdownPreview,
    highlightSegments,
    resizeTextarea,
    syncHighlightScroll,
    enterMarkdownEdit,
    handleTextareaBlur,
  }
}
