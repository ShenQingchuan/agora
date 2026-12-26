<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import BotAvatar from '../BotAvatar.vue'
import type { TriggerKind, TriggerOption } from '../../composables/rich-composer'

defineProps<{
  visible: boolean
  triggerKind: TriggerKind | null
  options: TriggerOption[]
  highlightedIndex: number
}>()

const emit = defineEmits<{
  select: [option: TriggerOption]
}>()

const { t } = useI18n()
</script>

<template>
  <div
    v-if="visible"
    class="composer-popover"
    role="listbox"
    :aria-label="t('composer.triggerMenu')"
  >
    <div class="composer-popover-title">
      {{ triggerKind === 'mention' ? t('composer.mentionTitle') : t('composer.slashTitle') }}
    </div>
    <button
      v-for="(opt, idx) in options"
      :key="`${opt.kind}-${opt.id}`"
      type="button"
      class="composer-popover-item"
      :class="{ 'is-highlighted': idx === highlightedIndex }"
      role="option"
      :aria-selected="idx === highlightedIndex"
      @mousedown.prevent="emit('select', opt)"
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
</template>

<style scoped>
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
