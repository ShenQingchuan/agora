import Placeholder from '@tiptap/extension-placeholder'
import { Markdown } from '@tiptap/markdown'
import StarterKit from '@tiptap/starter-kit'
import { useEditor } from '@tiptap/vue-3'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import {
  createPastedSnippet,
  filterTriggerOptions,
  parseActiveTrigger,
  shouldCollapsePaste,
  type ActiveTrigger,
  type ComposerToken,
  type PastedSnippet,
  type TriggerOption,
} from '../../composables/rich-composer'
import { applyPendingMarkdownAfterIme, MarkdownLiveShortcuts } from './markdownShortcuts'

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

export interface UseWysiwygEditorOptions {
  modelValue: () => string
  draftKey: () => string
  placeholder: () => string
  disabled: () => boolean
  mentionOptions: () => TriggerOption[]
  slashOptions: () => TriggerOption[]
  onModelValueChange: (value: string) => void
  onCollapsedPaste: (snippet: PastedSnippet) => void
  onSubmit: () => void
}

export function useWysiwygEditor(options: UseWysiwygEditorOptions) {
  const markdownText = ref(readStoredDraft(options.draftKey()) || options.modelValue())
  const activeTrigger = ref<ActiveTrigger | null>(null)
  const triggerDocRange = ref<{ from: number; to: number } | null>(null)
  const highlightedIndex = ref(0)
  const tokens = ref<ComposerToken[]>([])

  const allOptions = computed<TriggerOption[]>(() => [
    ...options.mentionOptions(),
    ...options.slashOptions(),
  ])

  const visibleOptions = computed<TriggerOption[]>(() => {
    if (!activeTrigger.value) return []
    return filterTriggerOptions(
      allOptions.value,
      activeTrigger.value.kind,
      activeTrigger.value.query,
    )
  })

  const showPopover = computed(
    () => activeTrigger.value !== null && visibleOptions.value.length > 0,
  )

  function readEditorMarkdown(): string {
    const ed = editor.value
    if (!ed) return ''
    if (ed.isEmpty) return ''
    try {
      return ed.getMarkdown().trimEnd()
    } catch {
      return ed.getText().trimEnd()
    }
  }

  function updateTriggerFromSelection() {
    const ed = editor.value
    if (!ed || !ed.state.selection.empty) {
      activeTrigger.value = null
      triggerDocRange.value = null
      return
    }
    const { $from } = ed.state.selection
    const blockStart = $from.start()
    const textBefore = $from.parent.textBetween(0, $from.parentOffset, '\0', '\0')
    const found = parseActiveTrigger(textBefore, textBefore.length)
    activeTrigger.value = found
    if (found) {
      triggerDocRange.value = {
        from: blockStart + found.start,
        to: blockStart + found.end,
      }
      highlightedIndex.value = 0
    } else {
      triggerDocRange.value = null
    }
  }

  function selectOption(option: TriggerOption) {
    const ed = editor.value
    const range = triggerDocRange.value
    const trigger = activeTrigger.value
    if (!ed || !range || !trigger) return

    const prefix = trigger.kind === 'mention' ? '@' : '/'
    const inserted = `${prefix}${option.label} `
    ed.chain().focus().insertContentAt(range, inserted).run()

    const tokenType: ComposerToken['type'] = trigger.kind === 'mention' ? 'mention' : 'command'
    if (!tokens.value.some((t) => t.type === tokenType && t.id === option.id)) {
      tokens.value = [...tokens.value, { type: tokenType, id: option.id, label: option.label }]
    }
    activeTrigger.value = null
    triggerDocRange.value = null
  }

  const editor = useEditor({
    content: markdownText.value,
    contentType: 'markdown',
    editable: !options.disabled(),
    extensions: [
      StarterKit.configure({
        heading: { levels: [1, 2, 3, 4] },
      }),
      MarkdownLiveShortcuts,
      Markdown.configure({
        markedOptions: { gfm: true, breaks: true },
      }),
      Placeholder.configure({
        placeholder: () => options.placeholder(),
      }),
    ],
    editorProps: {
      attributes: {
        class: 'composer-prosemirror',
      },
      handleDOMEvents: {
        compositionend: () => {
          const ed = editor.value
          if (ed) {
            queueMicrotask(() => applyPendingMarkdownAfterIme(ed))
          }
          return false
        },
      },
      handleKeyDown: (_view, e) => {
        if (e.isComposing || e.keyCode === 229) return false

        if (showPopover.value) {
          if (e.key === 'ArrowDown') {
            e.preventDefault()
            highlightedIndex.value = (highlightedIndex.value + 1) % visibleOptions.value.length
            return true
          }
          if (e.key === 'ArrowUp') {
            e.preventDefault()
            highlightedIndex.value =
              (highlightedIndex.value - 1 + visibleOptions.value.length) %
              visibleOptions.value.length
            return true
          }
          if (e.key === 'Enter' || e.key === 'Tab') {
            const selected = visibleOptions.value[highlightedIndex.value]
            if (selected) {
              e.preventDefault()
              selectOption(selected)
              return true
            }
          }
          if (e.key === 'Escape') {
            e.preventDefault()
            activeTrigger.value = null
            triggerDocRange.value = null
            return true
          }
        }

        if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
          e.preventDefault()
          options.onSubmit()
          return true
        }

        if (e.key === 'Enter' && !e.shiftKey && !e.metaKey && !e.ctrlKey && !e.altKey) {
          const ed = editor.value
          if (
            ed?.isActive('codeBlock') ||
            ed?.isActive('bulletList') ||
            ed?.isActive('orderedList')
          ) {
            return false
          }
          e.preventDefault()
          options.onSubmit()
          return true
        }
        return false
      },
      handlePaste: (_view, e) => {
        const html = e.clipboardData?.getData('text/html')
        const plain = e.clipboardData?.getData('text/plain')
        if (!plain) return false

        if (!html && hasMarkdownSyntax(plain)) {
          const ed = editor.value
          if (!ed?.markdown) return false
          e.preventDefault()
          const parsed = ed.markdown.parse(plain)
          ed.chain().focus().insertContent(parsed).run()
          return true
        }

        if (!html && shouldCollapsePaste(plain)) {
          e.preventDefault()
          options.onCollapsedPaste(createPastedSnippet(plain))
          return true
        }
        return false
      },
    },
    onUpdate: () => {
      const next = readEditorMarkdown()
      markdownText.value = next
      options.onModelValueChange(next)
      const key = options.draftKey()
      if (key) writeStoredDraft(key, next)
      updateTriggerFromSelection()
    },
    onSelectionUpdate: () => {
      updateTriggerFromSelection()
    },
  })

  watch(options.disabled, (disabled) => {
    editor.value?.setEditable(!disabled)
  })

  watch(options.draftKey, (key) => {
    if (!key) return
    const saved = readStoredDraft(key)
    markdownText.value = saved
    options.onModelValueChange(saved)
    const ed = editor.value
    if (ed) {
      ed.commands.setContent(saved, { contentType: 'markdown', emitUpdate: false })
    }
  })

  watch(options.modelValue, (val) => {
    if (val === markdownText.value) return
    markdownText.value = val
    const ed = editor.value
    if (ed) {
      ed.commands.setContent(val, { contentType: 'markdown', emitUpdate: false })
    }
  })

  function clear() {
    markdownText.value = ''
    tokens.value = []
    activeTrigger.value = null
    triggerDocRange.value = null
    editor.value?.commands.clearContent(false)
    const key = options.draftKey()
    if (key) writeStoredDraft(key, '')
    options.onModelValueChange('')
  }

  function focus() {
    editor.value?.commands.focus('end')
  }

  onBeforeUnmount(() => {
    editor.value?.destroy()
  })

  return {
    editor,
    markdownText,
    activeTrigger,
    visibleOptions,
    highlightedIndex,
    showPopover,
    tokens,
    selectOption,
    clear,
    focus,
  }
}
