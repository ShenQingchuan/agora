<script setup lang="ts">
import { computed, shallowRef, useId, watch } from 'vue'

export interface SuggestOption {
  value: string
  label: string
}

const props = withDefaults(
  defineProps<{
    options: readonly SuggestOption[]
    label: string
    listLabel: string
    placeholder?: string
    masked?: boolean
  }>(),
  {
    placeholder: '',
    masked: false,
  },
)

const model = defineModel<string>({ required: true })

const listId = useId()
const focused = shallowRef(false)
const dismissed = shallowRef(false)
const activeIndex = shallowRef(0)
/** Only commit on Tab after user typed or navigated with arrow keys. */
const engaged = shallowRef(false)

const open = computed(() => focused.value && !dismissed.value && props.options.length > 0)

watch(
  () => props.options,
  () => {
    activeIndex.value = 0
  },
)

function onFocus() {
  focused.value = true
  dismissed.value = false
  engaged.value = false
}

function onInput() {
  dismissed.value = false
  engaged.value = true
}

function choose(option: SuggestOption) {
  model.value = option.value
  dismissed.value = true
}

function onKeydown(event: KeyboardEvent) {
  if (!open.value) {
    if (event.key === 'ArrowDown' && props.options.length > 0) {
      dismissed.value = false
      engaged.value = true
      event.preventDefault()
    }
    return
  }

  const count = props.options.length
  if (event.key === 'ArrowDown') {
    activeIndex.value = (activeIndex.value + 1) % count
    engaged.value = true
    event.preventDefault()
  } else if (event.key === 'ArrowUp') {
    activeIndex.value = (activeIndex.value - 1 + count) % count
    engaged.value = true
    event.preventDefault()
  } else if (event.key === 'Enter' || (event.key === 'Tab' && engaged.value)) {
    const option = props.options[activeIndex.value]
    if (option) {
      choose(option)
      if (event.key === 'Enter') event.preventDefault()
    }
  } else if (event.key === 'Escape') {
    dismissed.value = true
    event.preventDefault()
    event.stopPropagation()
  }
}
</script>

<template>
  <div class="suggest-field">
    <input
      v-model="model"
      :type="props.masked ? 'password' : 'text'"
      class="suggest-input"
      :class="{ 'has-trailing': Boolean($slots.trailing) }"
      role="combobox"
      autocomplete="off"
      spellcheck="false"
      :aria-label="props.label"
      :placeholder="props.placeholder"
      :aria-expanded="open"
      :aria-controls="listId"
      aria-autocomplete="list"
      :aria-activedescendant="open ? `${listId}-${activeIndex}` : undefined"
      @focus="onFocus"
      @blur="focused = false"
      @input="onInput"
      @keydown="onKeydown"
    />

    <div v-if="$slots.trailing" class="suggest-trailing">
      <slot name="trailing" />
    </div>

    <div
      v-show="open"
      :id="listId"
      class="suggest-menu"
      role="listbox"
      :aria-label="props.listLabel"
    >
      <button
        v-for="(option, index) in props.options"
        :id="`${listId}-${index}`"
        :key="option.value"
        type="button"
        role="option"
        tabindex="-1"
        class="suggest-option"
        :class="{ 'is-active': activeIndex === index }"
        :aria-selected="activeIndex === index"
        @mousedown.prevent="choose(option)"
        @mousemove="activeIndex = index"
      >
        <code>{{ option.value }}</code>
        <span>{{ option.label }}</span>
      </button>
    </div>
  </div>
</template>

<style scoped>
.suggest-field {
  position: relative;
  width: 100%;
  min-width: 0;
}

.suggest-input {
  width: 100%;
  min-width: 0;
  height: 34px;
  padding: 0 10px;
  border: 1px solid var(--agora-border);
  border-radius: 7px;
  outline: 0;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font-family: var(--agora-font-mono);
  font-size: 12px;
  transition: border-color 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.suggest-input.has-trailing {
  padding-right: 34px;
}

.suggest-input:focus {
  border-color: var(--astryx-color-accent);
}

.suggest-input:focus-visible {
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: 1px;
}

.suggest-trailing {
  position: absolute;
  top: 50%;
  right: 3px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  transform: translateY(-50%);
}

.suggest-menu {
  position: absolute;
  z-index: 40;
  top: calc(100% + 4px);
  left: 0;
  display: flex;
  flex-direction: column;
  min-width: 100%;
  width: max-content;
  max-width: min(320px, calc(100vw - 32px));
  max-height: 240px;
  overflow-y: auto;
  padding: 4px;
  border: 1px solid var(--agora-border);
  border-radius: 10px;
  background: var(--astryx-popover-background, var(--agora-bg));
  color: var(--astryx-popover-foreground, var(--astryx-color-text-primary));
  box-shadow:
    0 8px 24px light-dark(rgb(0 0 0 / 0.12), rgb(0 0 0 / 0.4)),
    0 1px 3px light-dark(rgb(0 0 0 / 0.06), rgb(0 0 0 / 0.24));
}

.suggest-option {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 14px;
  height: 32px;
  padding: 0 10px;
  border: 0;
  border-radius: 6px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  text-align: left;
  cursor: pointer;
  flex-shrink: 0;
  transition: background 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.suggest-option.is-active,
.suggest-option:hover {
  background: var(--agora-overlay-hover);
}

.suggest-option code {
  font-family: var(--agora-font-mono);
  font-size: 12px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.suggest-option span {
  color: var(--agora-text-muted);
  font-size: 11.5px;
  white-space: nowrap;
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  .suggest-input,
  .suggest-option {
    transition: none;
  }
}
</style>
