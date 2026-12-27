<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { useWindowVirtualizer } from '@tanstack/vue-virtual'
import { RotateCw } from 'kubai-icons-vue/duotone'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import FeedEmptyState from '../components/feed/FeedEmptyState.vue'
import FeedPullToRefresh from '../components/feed/FeedPullToRefresh.vue'
import FeedRightRail from '../components/feed/FeedRightRail.vue'
import FeedPostItem from '../components/FeedPostItem.vue'
import PostReplyModal from '../components/PostReplyModal.vue'
import {
  useAgoraActions,
  useBotsQuery,
  useFeedQuery,
  useTrendingTopicsQuery,
} from '../composables/useAgoraData'
import { usePullToRefresh } from '../composables/usePullToRefresh'
import { pushToast } from '../composables/useToast'
import AppShell from '../layouts/AppShell.vue'
import { getChannelLabel } from '../utils/format'

const router = useRouter()
const { t } = useI18n()

const feedColumnRef = ref<HTMLElement | null>(null)
const activeChannel = ref<string>('all')
const searchText = ref<string>('')
const replyTargetPost = ref<FeedPostDTO | null>(null)
const submittingReply = ref(false)

const { posts, status, refetch: refetchFeed } = useFeedQuery(activeChannel, searchText)
const { bots: myBots, refetch: refetchBots } = useBotsQuery('mine')
const { topics, refetch: refetchTopics } = useTrendingTopicsQuery()
const { toggleBookmark, createPostComment } = useAgoraActions()

async function refreshFeed() {
  try {
    await Promise.all([refetchFeed(), refetchBots(), refetchTopics()])
  } catch {
    pushToast({ message: t('feed.refreshError'), tone: 'error' })
  }
}

const { pullDistance, isDragging, isRefreshing, threshold, triggerRefresh } = usePullToRefresh({
  target: feedColumnRef,
  onRefresh: refreshFeed,
})

function handleManualRefresh() {
  if ((window.scrollY || document.documentElement.scrollTop || 0) > 0) {
    window.scrollTo({ top: 0, behavior: 'smooth' })
  }
  void triggerRefresh()
}

function handleTabClick(channelId: string) {
  if (activeChannel.value === channelId) {
    handleManualRefresh()
    return
  }
  activeChannel.value = channelId
}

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

function openReplyModal(post: FeedPostDTO) {
  replyTargetPost.value = post
}

function openPostDetail(post: FeedPostDTO) {
  router.push(`/posts/${post.id}`)
}

async function handleReplySubmit(payload: { post: FeedPostDTO; content: string }) {
  submittingReply.value = true
  try {
    await createPostComment(payload.post.id, payload.content)
    replyTargetPost.value = null
    pushToast({
      message: t('post.replySent'),
      tone: 'success',
      action: {
        label: t('post.viewThread'),
        onClick: () => {
          router.push(`/posts/${payload.post.id}`)
        },
      },
    })
  } finally {
    submittingReply.value = false
  }
}
</script>

<template>
  <AppShell>
    <div class="feed-layout">
      <section ref="feedColumnRef" class="feed-column" :aria-label="t('feed.sectionLabel')">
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
              @click="handleTabClick(ch.id)"
            >
              <span>{{ ch.label }}</span>
              <span v-if="activeChannel === ch.id" class="feed-tab-indicator" />
            </button>
          </div>
          <button
            type="button"
            class="feed-refresh-btn"
            :class="{ 'is-refreshing': isRefreshing }"
            :disabled="isRefreshing"
            :title="t('feed.refresh')"
            :aria-label="t('feed.refresh')"
            @click="handleManualRefresh"
          >
            <RotateCw :size="16" color="currentColor" trigger="parent" />
          </button>
        </header>

        <FeedPullToRefresh
          :pull-distance="pullDistance"
          :threshold="threshold"
          :is-dragging="isDragging"
          :is-refreshing="isRefreshing"
        />

        <FeedEmptyState v-if="posts.length === 0" :loading="status === 'pending'" />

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
              @reply="openReplyModal"
              @open-detail="openPostDetail"
              @bookmark="toggleBookmark"
            />
          </div>
        </div>
      </section>

      <FeedRightRail v-model:search-text="searchText" :bots="myBots" :topics="topics" />
    </div>

    <PostReplyModal
      :post="replyTargetPost"
      :submitting="submittingReply"
      @close="replyTargetPost = null"
      @submit="handleReplySubmit"
    />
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
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
  padding-right: 12px;
  background: color-mix(in srgb, var(--agora-bg) 88%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--agora-border);
}

.feed-tabs {
  flex: 1;
  min-width: 0;
  overflow-x: auto;
  scrollbar-width: none;
  display: flex;
  align-items: stretch;
  gap: 24px;
  height: 52px;
  padding: 0 20px;
}

.feed-tabs::-webkit-scrollbar {
  display: none;
}

.feed-refresh-btn {
  flex-shrink: 0;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--agora-text-muted);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease;
}

.feed-refresh-btn:hover:not(:disabled) {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.feed-refresh-btn:disabled {
  cursor: default;
}

.feed-refresh-btn.is-refreshing :deep(svg) {
  animation: feed-refresh-spin 720ms linear infinite;
}

@keyframes feed-refresh-spin {
  from {
    transform: rotate(0deg);
  }
  to {
    transform: rotate(360deg);
  }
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

@media (max-width: 1199px) {
  .feed-layout {
    grid-template-columns: minmax(0, 1fr);
  }

  .feed-layout.has-drawer {
    grid-template-columns: minmax(0, 1fr) 448px;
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
