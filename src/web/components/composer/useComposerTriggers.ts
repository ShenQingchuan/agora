import { computed, nextTick, ref, type Ref } from 'vue'
import {
  filterTriggerOptions,
  insertTriggerToken,
  isTriggerNavBlocked,
  parseActiveTrigger,
  shouldSubmitOnKeydown,
  type ActiveTrigger,
  type ComposerToken,
  type TriggerOption,
} from '../../composables/rich-composer'

export interface UseComposerTriggersOptions {
  draft: Ref<string>
  textareaRef: Ref<HTMLTextAreaElement | null>
  mentionOptions: () => TriggerOption[]
  slashOptions: () => TriggerOption[]
  onModelValueChange: (value: string) => void
  onResize: () => void
  onSubmit: () => void
}

export function useComposerTriggers(options: UseComposerTriggersOptions) {
  const isComposing = ref(false)
  const activeTrigger = ref<ActiveTrigger | null>(null)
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

  function updateTriggerFromCaret() {
    if (isComposing.value) return
    const el = options.textareaRef.value
    if (!el) {
      activeTrigger.value = null
      return
    }
    activeTrigger.value = parseActiveTrigger(
      options.draft.value,
      el.selectionStart ?? options.draft.value.length,
    )
    highlightedIndex.value = 0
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
    const result = insertTriggerToken(options.draft.value, activeTrigger.value, option)
    options.draft.value = result.nextText
    options.onModelValueChange(options.draft.value)

    if (!tokens.value.some((tok) => tok.type === result.token.type && tok.id === result.token.id)) {
      tokens.value = [...tokens.value, result.token]
    }
    activeTrigger.value = null

    nextTick(() => {
      const el = options.textareaRef.value
      if (el) {
        el.focus()
        el.setSelectionRange(result.nextCaret, result.nextCaret)
        options.onResize()
      }
    })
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
      options.onSubmit()
    }
  }

  function resetTriggers() {
    tokens.value = []
    activeTrigger.value = null
  }

  return {
    activeTrigger,
    highlightedIndex,
    tokens,
    visibleOptions,
    showPopover,
    updateTriggerFromCaret,
    handleCompositionStart,
    handleCompositionEnd,
    selectOption,
    handleKeydown,
    resetTriggers,
  }
}
