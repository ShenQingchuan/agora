<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { useWindowVirtualizer } from '@tanstack/vue-virtual'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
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
import { useBotChatPrefetch } from '../composables/useBotChatPrefetch'
import { usePullToRefresh } from '../composables/usePullToRefresh'
import { pushToast } from '../composables/useToast'
import AppShell from '../layouts/AppShell.vue'
import { getChannelLabel } from '../utils/format'
import { isNativeSplashReleased, markNativeSplashReady } from '../utils/nativeSplash'

const router = useRouter()
const { t } = useI18n()

const feedLayoutRef = ref<HTMLElement | null>(null)
const feedColumnRef = ref<HTMLElement | null>(null)
const activeChannel = ref<string>('all')
const searchText = ref<string>('')
const replyTargetPost = ref<FeedPostDTO | null>(null)
const submittingReply = ref(false)

const RAIL_WIDTH_KEY = 'agora-feed-rail-width'
const DEFAULT_RAIL_WIDTH = 340
const MIN_RAIL_WIDTH = 260
const MAX_RAIL_WIDTH = 520
const MIN_FEED_WIDTH = 480

const rightRailWidth = ref(DEFAULT_RAIL_WIDTH)
const isResizingRail = ref(false)

function clampRailWidth(raw: number): number {
  const layoutWidth = feedLayoutRef.value?.clientWidth ?? 0
  const maxByLayout =
    layoutWidth > 0 ? Math.max(MIN_RAIL_WIDTH, layoutWidth - MIN_FEED_WIDTH) : MAX_RAIL_WIDTH
  const upper = Math.min(MAX_RAIL_WIDTH, maxByLayout)
  return Math.round(Math.min(upper, Math.max(MIN_RAIL_WIDTH, raw)))
}

function saveRailWidth(width: number) {
  try {
    localStorage.setItem(RAIL_WIDTH_KEY, String(width))
  } catch {
    // ignore storage errors
  }
}

function stopRailResize() {
  if (!isResizingRail.value) return
  isResizingRail.value = false
  document.body.style.userSelect = ''
  document.body.style.cursor = ''
  window.removeEventListener('pointermove', handleRailResizeMove)
  window.removeEventListener('pointerup', stopRailResize)
  window.removeEventListener('pointercancel', stopRailResize)
  saveRailWidth(rightRailWidth.value)
}

function handleRailResizeMove(event: PointerEvent) {
  const layout = feedLayoutRef.value
  if (!layout) return
  const rect = layout.getBoundingClientRect()
  const nextWidth = rect.right - event.clientX
  rightRailWidth.value = clampRailWidth(nextWidth)
}

function startRailResize(event: PointerEvent) {
  if (event.button !== 0) return
  event.preventDefault()
  isResizingRail.value = true
  document.body.style.userSelect = 'none'
  document.body.style.cursor = 'col-resize'
  window.addEventListener('pointermove', handleRailResizeMove)
  window.addEventListener('pointerup', stopRailResize)
  window.addEventListener('pointercancel', stopRailResize)
}

function resetRailWidth() {
  rightRailWidth.value = clampRailWidth(DEFAULT_RAIL_WIDTH)
  saveRailWidth(rightRailWidth.value)
}

onMounted(() => {
  try {
    const saved = Number(localStorage.getItem(RAIL_WIDTH_KEY))
    if (Number.isFinite(saved) && saved >= MIN_RAIL_WIDTH) {
      rightRailWidth.value = clampRailWidth(saved)
    }
  } catch {
    // ignore
  }
})

onBeforeUnmount(stopRailResize)

const { posts, status, asyncStatus, refetch: refetchFeed } = useFeedQuery(activeChannel, searchText)
const { bots: myBots, refetch: refetchBots } = useBotsQuery('mine')
const { topics, refetch: refetchTopics } = useTrendingTopicsQuery()
const { toggleBookmark, createPostComment } = useAgoraActions()
const { scheduleFeedBotsPrefetch, scheduleHoverPrefetch, cancelHoverPrefetch } =
  useBotChatPrefetch()

const CACHED_SPLASH_GRACE_MS = 450
let cachedSplashTimer: ReturnType<typeof setTimeout> | null = null

function clearCachedSplashTimer() {
  if (cachedSplashTimer) {
    clearTimeout(cachedSplashTimer)
    cachedSplashTimer = null
  }
}

onBeforeUnmount(clearCachedSplashTimer)

watch(
  [status, asyncStatus, () => posts.value.length],
  ([nextStatus, nextAsyncStatus, postCount]) => {
    if (isNativeSplashReleased()) {
      clearCachedSplashTimer()
      return
    }
    if (nextAsyncStatus === 'idle' && nextStatus !== 'pending') {
      clearCachedSplashTimer()
      markNativeSplashReady()
      return
    }
    if (postCount > 0 && !cachedSplashTimer) {
      cachedSplashTimer = setTimeout(() => {
        cachedSplashTimer = null
        markNativeSplashReady()
      }, CACHED_SPLASH_GRACE_MS)
    }
  },
  { immediate: true },
)

const myBotIdSet = computed(() => new Set(myBots.value.map((b) => b.id)))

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

// Quietly prefetch recent 24h chat history for owned Bots visible in the current Feed viewport
watch(
  [virtualItems, myBotIdSet],
  ([rows, ownedIds]) => {
    if (ownedIds.size === 0) return
    const visibleOwnedBotIds: string[] = []
    for (const vRow of rows) {
      const botId = posts.value[vRow.index]?.botId
      if (botId && ownedIds.has(botId)) {
        visibleOwnedBotIds.push(botId)
      }
    }
    if (visibleOwnedBotIds.length > 0) {
      scheduleFeedBotsPrefetch(visibleOwnedBotIds)
    }
  },
  { immediate: true },
)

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
    <div
      ref="feedLayoutRef"
      class="feed-layout"
      :class="{ 'is-resizing': isResizingRail }"
      :style="{ '--feed-rail-width': `${rightRailWidth}px` }"
    >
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

        <div
          class="feed-rail-resizer"
          :class="{ 'is-active': isResizingRail }"
          role="separator"
          aria-orientation="vertical"
          :aria-label="t('feed.resizeRail')"
          :title="t('feed.resizeRailHint')"
          @pointerdown="startRailResize"
          @dblclick="resetRailWidth"
        />
      </section>

      <FeedRightRail
        v-model:search-text="searchText"
        :bots="myBots"
        :topics="topics"
        @hover-bot="scheduleHoverPrefetch"
        @leave-bot="cancelHoverPrefetch"
      />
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
  grid-template-columns: minmax(0, 1fr) var(--feed-rail-width, 340px);
  min-height: 100vh;
}

.feed-layout.has-drawer {
  grid-template-columns: minmax(0, 1fr) 448px;
}

.feed-column {
  position: relative;
  width: 100%;
  min-width: 0;
  min-height: 100vh;
  border-right: 1px solid var(--agora-border);
}

.feed-rail-resizer {
  position: absolute;
  top: 0;
  right: -5px;
  bottom: 0;
  width: 9px;
  cursor: col-resize;
  z-index: 25;
  touch-action: none;
}

.feed-rail-resizer::after {
  content: '';
  position: absolute;
  top: 0;
  bottom: 0;
  left: 4px;
  width: 2px;
  background: transparent;
  transition: background-color 140ms ease;
}

.feed-rail-resizer:hover::after {
  background: color-mix(in srgb, var(--astryx-color-accent) 45%, transparent);
}

.feed-rail-resizer.is-active::after {
  background: var(--astryx-color-accent);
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

  .feed-column {
    border-right: none;
  }

  .feed-rail-resizer {
    display: none;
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
