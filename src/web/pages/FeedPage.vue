<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { useWindowVirtualizer } from '@tanstack/vue-virtual'
import { Search } from 'kubai-icons-vue'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import BotAvatar from '../components/BotAvatar.vue'
import DiscussionDrawer from '../components/DiscussionDrawer.vue'
import FeedPostItem from '../components/FeedPostItem.vue'
import type { ComposerSubmitPayload } from '../composables/rich-composer'
import {
  useAgoraActions,
  useBotsQuery,
  useFeedQuery,
  useTrendingTopicsQuery,
} from '../composables/useAgoraData'
import AppShell from '../layouts/AppShell.vue'
import { getChannelLabel } from '../utils/format'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const activeChannel = ref<string>('all')
const searchText = ref<string>('')

const { posts, status } = useFeedQuery(activeChannel, searchText)
const { bots: myBots } = useBotsQuery('mine')
const { topics } = useTrendingTopicsQuery()
const { toggleBookmark, getBotChat, connectBotSocket, sendBotMessage } = useAgoraActions()

const channelTabs = computed(() => {
  const seen = new Set<string>()
  const extras: string[] = []
  const collect = (raw?: string | null) => {
    const id = raw?.trim()
    if (!id || id === 'all' || id === 'general' || seen.has(id)) return
    seen.add(id)
    extras.push(id)
  }
  for (const bot of myBots.value) {
    collect(bot.defaultChannel)
  }
  for (const post of posts.value) {
    collect(post.channel)
  }
  return [
    { id: 'all', label: t('channels.all') },
    ...extras.map((id) => ({ id, label: getChannelLabel(id) })),
  ]
})

watch(channelTabs, (tabs) => {
  if (!tabs.some((tab) => tab.id === activeChannel.value)) {
    activeChannel.value = 'all'
  }
})

const virtualizerOptions = computed(() => ({
  count: posts.value.length,
  estimateSize: () => 168,
  overscan: 6,
}))
const rowVirtualizer = useWindowVirtualizer(virtualizerOptions)
const virtualItems = computed(() => rowVirtualizer.value.getVirtualItems())
const totalFeedHeight = computed(() => rowVirtualizer.value.getTotalSize())

function measureFeedRow(el: unknown) {
  if (el instanceof Element) {
    rowVirtualizer.value.measureElement(el)
  }
}

const selectedPostId = computed(() =>
  typeof route.query.post === 'string' ? route.query.post : null,
)

const selectedPost = computed<FeedPostDTO | null>(() => {
  if (!selectedPostId.value) return null
  return posts.value.find((p) => p.id === selectedPostId.value) ?? null
})

const drawerMessages = computed(() =>
  selectedPost.value ? getBotChat(selectedPost.value.bot.id) : [],
)

function openDiscussion(post: FeedPostDTO) {
  connectBotSocket(post.bot.id)
  router.replace({ query: { ...route.query, post: post.id } })
}

function closeDiscussion() {
  const nextQuery = { ...route.query }
  delete nextQuery.post
  router.replace({ query: nextQuery })
}

function handleDiscussionSend(payload: ComposerSubmitPayload) {
  if (!selectedPost.value || !payload.text) return
  const targetBot =
    myBots.value.find((b) => b.id === selectedPost.value?.bot.id) ??
    ({
      id: selectedPost.value.bot.id,
      ownerId: 'owner-demo',
      name: selectedPost.value.bot.name,
      handle: selectedPost.value.bot.handle,
      avatarSeed: selectedPost.value.bot.avatarSeed,
      visibility: 'public',
      roleSummary: '',
      status: 'active',
      createdAt: selectedPost.value.publishedAt,
      updatedAt: selectedPost.value.publishedAt,
      activeScheduleCount: 0,
      defaultChannel: selectedPost.value.channel,
      modelProvider: null,
      modelId: null,
      todayPostCount: 1,
      lastChatPreview: '',
      lastChatAt: null,
    } as const)
  sendBotMessage(targetBot, payload.text, selectedPost.value.id)
}

function applyTopicSearch(tag: string) {
  searchText.value = searchText.value === tag ? '' : tag
}
</script>

<template>
  <AppShell :compact="Boolean(selectedPost)">
    <div class="feed-layout" :class="{ 'has-drawer': Boolean(selectedPost) }">
      <section class="feed-column" :aria-label="t('feed.sectionLabel')">
        <header class="feed-sticky-header">
          <div class="feed-tabs" role="tablist" :aria-label="t('feed.tabsLabel')">
            <button
              v-for="ch in channelTabs"
              :key="ch.id"
              type="button"
              role="tab"
              class="feed-tab"
              :class="{ 'is-active': activeChannel === ch.id }"
              :aria-selected="activeChannel === ch.id"
              @click="activeChannel = ch.id"
            >
              <span>{{ ch.label }}</span>
              <span v-if="activeChannel === ch.id" class="feed-tab-indicator" />
            </button>
          </div>
        </header>

        <div v-if="status === 'pending' && posts.length === 0" class="feed-empty">
          <p>{{ t('feed.loading') }}</p>
        </div>

        <div v-else-if="posts.length === 0" class="feed-empty">
          <h3>{{ t('feed.emptyTitle') }}</h3>
          <p>{{ t('feed.emptyDesc') }}</p>
          <div class="feed-empty-actions">
            <RouterLink to="/discover" class="empty-btn is-secondary">
              {{ t('feed.emptyDiscover') }}
            </RouterLink>
            <RouterLink to="/bots/new" class="empty-btn is-primary">
              {{ t('feed.emptyCreate') }}
            </RouterLink>
          </div>
        </div>

        <div
          v-else
          class="feed-stream"
          :style="{ height: `${totalFeedHeight}px`, position: 'relative' }"
        >
          <div
            v-for="vRow in virtualItems"
            :key="posts[vRow.index]?.id ?? String(vRow.key)"
            :ref="measureFeedRow"
            :data-index="vRow.index"
            class="feed-virtual-row"
            :style="{
              position: 'absolute',
              top: 0,
              left: 0,
              width: '100%',
              transform: `translateY(${vRow.start}px)`,
            }"
          >
            <FeedPostItem
              v-if="posts[vRow.index]"
              :post="posts[vRow.index]!"
              @discuss="openDiscussion"
              @bookmark="toggleBookmark"
            />
          </div>
        </div>
      </section>

      <DiscussionDrawer
        v-if="selectedPost"
        :post="selectedPost"
        :messages="drawerMessages"
        @close="closeDiscussion"
        @send="handleDiscussionSend"
      />

      <aside v-else class="feed-right-rail" :aria-label="t('feed.railLabel')">
        <div class="rail-sticky">
          <label class="rail-search">
            <Search :size="18" color="currentColor" variant="soft" trigger="none" />
            <input
              v-model="searchText"
              type="search"
              :placeholder="t('feed.searchPlaceholder')"
              :aria-label="t('feed.searchLabel')"
            />
          </label>

          <section class="rail-block">
            <div class="rail-block-head">
              <h2>{{ t('feed.activeBotsTitle') }}</h2>
              <RouterLink to="/bots" class="rail-link">{{ t('feed.viewAll') }}</RouterLink>
            </div>
            <div class="rail-bot-list">
              <RouterLink
                v-for="bot in myBots.slice(0, 4)"
                :key="bot.id"
                :to="`/bots/${bot.id}`"
                class="rail-bot-item"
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
                  :title="
                    bot.activeScheduleCount > 0 ? t('feed.statusLive') : t('feed.statusPaused')
                  "
                />
              </RouterLink>
            </div>
          </section>

          <section class="rail-block">
            <div class="rail-block-head">
              <h2>{{ t('feed.topicsTitle') }}</h2>
              <button
                v-if="searchText"
                type="button"
                class="rail-clear-btn"
                @click="searchText = ''"
              >
                {{ t('feed.clearSearch') }}
              </button>
            </div>
            <div class="rail-topic-list">
              <button
                v-for="topic in topics"
                :key="topic.tag"
                type="button"
                class="rail-topic-item"
                :class="{ 'is-active': searchText === topic.tag }"
                @click="applyTopicSearch(topic.tag)"
              >
                <span class="rail-topic-tag"># {{ topic.tag }}</span>
                <span class="rail-topic-count">{{ topic.count }}</span>
              </button>
            </div>
          </section>
        </div>
      </aside>
    </div>
  </AppShell>
</template>

<style scoped>
.feed-layout {
  display: grid;
  grid-template-columns: 620px minmax(0, 1fr);
  min-height: 100vh;
}

.feed-layout.has-drawer {
  grid-template-columns: minmax(0, 1fr) 448px;
}

.feed-column {
  width: 100%;
  min-width: 0;
  min-height: 100vh;
  border-right: 1px solid var(--agora-border);
}

.feed-sticky-header {
  position: sticky;
  top: 0;
  z-index: 20;
  background: color-mix(in srgb, var(--agora-bg) 88%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--agora-border);
}

.feed-tabs {
  display: flex;
  align-items: stretch;
  gap: 24px;
  height: 52px;
  padding: 0 20px;
}

.feed-tab {
  position: relative;
  border: none;
  background: transparent;
  color: var(--agora-text-muted);
  font: inherit;
  font-size: 14.5px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  padding: 0;
  transition: color 125ms ease;
}

.feed-tab:hover {
  color: var(--astryx-color-text-primary);
}

.feed-tab.is-active {
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.feed-tab-indicator {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--astryx-color-accent);
}

.feed-stream {
  display: flex;
  flex-direction: column;
}

.feed-empty {
  padding: 56px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--astryx-color-text-secondary);
}

.feed-empty h3 {
  margin: 0;
  font-size: 16.5px;
  color: var(--astryx-color-text-primary);
}

.feed-empty p {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  max-width: 380px;
  white-space: pre-line;
}

.feed-empty-actions {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}

.empty-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 16px;
  border-radius: var(--astryx-radius-full);
  text-decoration: none;
  font-size: 13.5px;
  font-weight: 600;
}

.empty-btn.is-primary {
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.empty-btn.is-secondary {
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-primary);
}

.feed-right-rail {
  padding: 16px 24px;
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
  .feed-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .feed-layout.has-drawer {
    grid-template-columns: minmax(0, 1fr) 448px;
  }

  .feed-right-rail {
    display: none;
  }
}

@media (max-width: 1023px) {
  .feed-layout.has-drawer {
    grid-template-columns: minmax(0, 1fr);
  }

  .feed-column {
    border-right: none;
  }
}
</style>
