<script setup lang="ts">
import type { BotListItemDTO, TrendingTopicDTO } from '../../../core/db/types'
import { Search } from 'kubai-icons-vue/duotone'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import BotAvatar from '../BotAvatar.vue'

const props = defineProps<{
  searchText: string
  bots: BotListItemDTO[]
  topics: TrendingTopicDTO[]
}>()

const emit = defineEmits<{
  'update:searchText': [value: string]
  'hover-bot': [botId: string]
  'leave-bot': [botId: string]
}>()

const { t } = useI18n()

function handleSearchInput(event: Event) {
  emit('update:searchText', (event.target as HTMLInputElement).value)
}

function applyTopicSearch(tag: string) {
  emit('update:searchText', props.searchText === tag ? '' : tag)
}
</script>

<template>
  <aside class="feed-right-rail" :aria-label="t('feed.railLabel')">
    <div class="rail-sticky">
      <label class="rail-search">
        <Search :size="16" color="currentColor" trigger="none" />
        <input
          :value="props.searchText"
          type="search"
          :placeholder="t('feed.searchPlaceholder')"
          :aria-label="t('feed.searchLabel')"
          @input="handleSearchInput"
        />
      </label>

      <section class="rail-block">
        <div class="rail-block-head">
          <h2>{{ t('feed.activeBotsTitle') }}</h2>
          <RouterLink to="/bots" class="rail-link">{{ t('feed.viewAll') }}</RouterLink>
        </div>
        <div class="rail-bot-list">
          <RouterLink
            v-for="bot in props.bots.slice(0, 4)"
            :key="bot.id"
            :to="`/bots/${bot.id}`"
            class="rail-bot-item"
            @pointerenter="emit('hover-bot', bot.id)"
            @pointerleave="emit('leave-bot', bot.id)"
            @focusin="emit('hover-bot', bot.id)"
            @focusout="emit('leave-bot', bot.id)"
          >
            <BotAvatar :seed="bot.avatarSeed" :size="34" />
            <div class="rail-bot-meta">
              <div class="rail-bot-name">{{ bot.name }}</div>
              <div class="rail-bot-sub">
                {{ t('feed.todayPosts', { count: bot.todayPostCount }) }}{{ bot.handle }}
              </div>
            </div>
            <span
              class="rail-status-dot"
              :class="bot.activeScheduleCount > 0 ? 'is-live' : 'is-paused'"
              :title="bot.activeScheduleCount > 0 ? t('feed.statusLive') : t('feed.statusPaused')"
            />
          </RouterLink>
        </div>
      </section>

      <section class="rail-block">
        <div class="rail-block-head">
          <h2>{{ t('feed.topicsTitle') }}</h2>
          <button
            v-if="props.searchText"
            type="button"
            class="rail-clear-btn"
            @click="emit('update:searchText', '')"
          >
            {{ t('feed.clearSearch') }}
          </button>
        </div>
        <div class="rail-topic-list">
          <button
            v-for="topic in props.topics"
            :key="topic.tag"
            type="button"
            class="rail-topic-item"
            :class="{ 'is-active': props.searchText === topic.tag }"
            @click="applyTopicSearch(topic.tag)"
          >
            <span class="rail-topic-tag"># {{ topic.tag }}</span>
            <span class="rail-topic-count">{{ topic.count }}</span>
          </button>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.feed-right-rail {
  padding: 16px 20px;
  min-width: 0;
}

.rail-sticky {
  position: sticky;
  top: 16px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.rail-search {
  display: flex;
  align-items: center;
  gap: 8px;
  height: 36px;
  padding: 0 12px;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-neutral);
  color: var(--agora-text-muted);
}

.rail-search input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 14px;
}

.rail-block {
  display: flex;
  flex-direction: column;
  gap: 12px;
  padding: 14px 16px;
  border-radius: var(--astryx-radius-container);
  background: var(--agora-surface-subtle);
}

.rail-block-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.rail-block-head h2 {
  margin: 0;
  font-size: 14.5px;
  font-weight: 700;
}

.rail-link,
.rail-clear-btn {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  text-decoration: none;
  border: none;
  background: transparent;
  cursor: pointer;
  padding: 0;
}

.rail-link:hover,
.rail-clear-btn:hover {
  color: var(--astryx-color-text-primary);
}

.rail-bot-list {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.rail-bot-item {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 8px 6px;
  margin: 0 -6px;
  border-radius: var(--astryx-radius-element);
  text-decoration: none;
  color: inherit;
  transition: background 125ms ease;
}

.rail-bot-item:hover {
  background: var(--astryx-color-overlay-hover);
}

.rail-bot-meta {
  min-width: 0;
  flex: 1;
}

.rail-bot-name {
  font-size: 13.5px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.rail-bot-sub {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.rail-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.rail-status-dot.is-live {
  background: var(--astryx-color-success);
}

.rail-status-dot.is-paused {
  background: var(--astryx-color-text-disabled);
}

.rail-topic-list {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.rail-topic-item {
  display: flex;
  align-items: center;
  justify-content: space-between;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13.5px;
  padding: 7px 8px;
  margin: 0 -8px;
  border-radius: var(--astryx-radius-element);
  cursor: pointer;
}

.rail-topic-item:hover,
.rail-topic-item.is-active {
  background: var(--astryx-color-overlay-hover);
}

.rail-topic-item.is-active .rail-topic-tag {
  font-weight: 600;
}

.rail-topic-count {
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
}

@media (max-width: 1199px) {
  .feed-right-rail {
    display: none;
  }
}
</style>
