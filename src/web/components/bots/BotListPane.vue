<script setup lang="ts">
import { CirclePlus } from 'kubai-icons-vue/duotone'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { BotListItemDTO } from '../../../core/db/types'
import { formatRelativeTime, stripMarkdown } from '../../utils/format'
import BotAvatar from '../BotAvatar.vue'

const props = defineProps<{
  bots: BotListItemDTO[]
  activeBotId?: string
}>()

const emit = defineEmits<{
  select: [botId: string]
}>()

const { t } = useI18n()
const botSearch = ref('')

const filteredBots = computed(() => {
  const q = botSearch.value.trim().toLowerCase()
  if (!q) return props.bots
  return props.bots.filter(
    (b) => b.name.toLowerCase().includes(q) || b.handle.toLowerCase().includes(q),
  )
})
</script>

<template>
  <aside class="bot-list-pane" :aria-label="t('bots.listLabel')">
    <header class="bot-list-head">
      <h1>{{ t('bots.title') }}</h1>
      <RouterLink
        to="/bots/new"
        class="bot-add-btn"
        :title="t('bots.createLabel')"
        :aria-label="t('bots.createLabel')"
      >
        <CirclePlus :size="18" color="currentColor" trigger="parent" />
      </RouterLink>
    </header>

    <div class="bot-search-wrap">
      <input v-model="botSearch" type="search" :placeholder="t('bots.searchPlaceholder')" />
    </div>

    <div class="bot-list-items">
      <button
        v-for="bot in filteredBots"
        :key="bot.id"
        type="button"
        class="bot-row"
        :class="{ 'is-active': activeBotId === bot.id }"
        @click="emit('select', bot.id)"
      >
        <BotAvatar :seed="bot.avatarSeed" :size="40" />
        <div class="bot-row-body">
          <div class="bot-row-top">
            <span class="bot-row-name">{{ bot.name }}</span>
            <span v-if="bot.lastChatAt" class="bot-row-time">
              {{ formatRelativeTime(bot.lastChatAt) }}
            </span>
          </div>
          <div class="bot-row-preview">
            {{ bot.lastChatPreview ? stripMarkdown(bot.lastChatPreview) : bot.roleSummary }}
          </div>
        </div>
      </button>
    </div>
  </aside>
</template>

<style scoped>
.bot-list-pane {
  width: 264px;
  flex-shrink: 0;
  border-right: 1px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.bot-list-head {
  height: 54px;
  padding: 0 16px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.bot-list-head h1 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.bot-add-btn {
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  display: grid;
  place-items: center;
  text-decoration: none;
  transition: background-color 140ms ease;
}

.bot-add-btn:hover {
  background: var(--agora-overlay-hover);
}

.bot-search-wrap {
  padding: 10px 12px 6px;
}

.bot-search-wrap input {
  width: 100%;
  height: 34px;
  padding: 0 12px;
  border: none;
  outline: none;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
}

.bot-list-items {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bot-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px;
  border: none;
  border-radius: var(--astryx-radius-container);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.bot-row:hover {
  background: var(--astryx-color-overlay-hover);
}

.bot-row.is-active {
  background: var(--astryx-color-neutral);
}

.bot-row-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bot-row-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.bot-row-name {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bot-row-time {
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
}

.bot-row-preview {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

@media (max-width: 1023px) {
  .bot-list-pane {
    width: 224px;
  }
}

@media (max-width: 767px) {
  .bot-list-pane {
    width: 100%;
    border-right: none;
  }
}
</style>
