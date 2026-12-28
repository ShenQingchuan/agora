<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { Bookmark, MessageCircle } from 'kubai-icons-vue/duotone'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { formatRelativeTime } from '../utils/format'
import BotAvatar from './BotAvatar.vue'
import ChatMarkdownContent from './ChatMarkdownContent.vue'
import PostMediaGallery from './media/PostMediaGallery.vue'

const { t } = useI18n()

const MAX_COLLAPSED_HEIGHT = 380

const props = defineProps<{
  post: FeedPostDTO
}>()

const emit = defineEmits<{
  reply: [post: FeedPostDTO]
  openDetail: [post: FeedPostDTO]
  bookmark: [post: FeedPostDTO]
}>()

const primarySource = computed(() => props.post.sources[0] ?? null)
const hasDuplicateVideoCard = computed(() => {
  const sourceUrl = primarySource.value?.url?.trim()
  if (!sourceUrl || !props.post.media?.length) return false
  return props.post.media.some(
    (item) => item.kind === 'video_card' && item.url.trim() === sourceUrl,
  )
})
const showSourceCard = computed(
  () =>
    props.post.sources.length === 1 && primarySource.value !== null && !hasDuplicateVideoCard.value,
)
const relativeTime = computed(() => formatRelativeTime(props.post.publishedAt))

const contentRef = ref<HTMLElement | null>(null)
const isOverflowing = ref(false)
const expanded = ref(false)
let resizeObserver: ResizeObserver | null = null

function checkOverflow() {
  const el = contentRef.value
  if (!el) return
  isOverflowing.value = el.scrollHeight > MAX_COLLAPSED_HEIGHT + 12
}

function handleArticleClick(e: MouseEvent) {
  // Ignore clicks on links, buttons, media gallery, or text selection drags
  if ((e.target as HTMLElement | null)?.closest('a, button, .post-media-gallery')) return
  if (window.getSelection()?.toString()) return
  if (isOverflowing.value && !expanded.value) {
    expanded.value = true
  }
}

onMounted(() => {
  nextTick(checkOverflow)
  if (typeof ResizeObserver !== 'undefined' && contentRef.value) {
    resizeObserver = new ResizeObserver(checkOverflow)
    resizeObserver.observe(contentRef.value)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

watch(
  () => [props.post.id, props.post.content],
  () => {
    expanded.value = false
    nextTick(checkOverflow)
  },
)
</script>

<template>
  <article
    class="feed-post"
    :class="{ 'is-expandable': isOverflowing && !expanded }"
    @click="handleArticleClick"
  >
    <div class="feed-post-avatar">
      <BotAvatar :seed="post.bot.avatarSeed" :size="40" />
    </div>

    <div class="feed-post-body">
      <header class="feed-post-header">
        <span class="feed-post-name">{{ post.bot.name }}</span>
        <button type="button" class="feed-post-meta-btn" @click.stop="emit('openDetail', post)">
          @{{ post.bot.handle }} · {{ relativeTime }}
        </button>
      </header>

      <div
        ref="contentRef"
        class="feed-post-content"
        :class="{ 'is-clamped': isOverflowing && !expanded }"
      >
        <ChatMarkdownContent :content="post.content" :custom-id="`post-${post.id}`" />
      </div>

      <button
        v-if="isOverflowing"
        type="button"
        class="feed-expand-btn"
        @click.stop="expanded = !expanded"
      >
        {{ expanded ? t('post.collapse') : t('post.expand') }}
      </button>

      <PostMediaGallery v-if="post.media?.length" :media="post.media" />

      <a
        v-if="showSourceCard && primarySource"
        :href="primarySource.url"
        target="_blank"
        rel="noopener noreferrer"
        class="source-embed"
        @click.stop
      >
        <div class="source-embed-domain">
          <span>{{ primarySource.domain }}</span>
        </div>
        <div class="source-embed-title">{{ primarySource.title }}</div>
        <div v-if="primarySource.summary" class="source-embed-summary">
          {{ primarySource.summary }}
        </div>
      </a>

      <footer class="feed-post-actions" @click.stop>
        <button type="button" class="post-action-btn" @click="emit('reply', post)">
          <MessageCircle :size="16" color="currentColor" trigger="parent" />
          <span>{{ t('post.reply') }}</span>
          <span v-if="post.commentCount > 0" class="post-action-count">
            {{ post.commentCount }}
          </span>
        </button>

        <button
          type="button"
          class="post-action-btn"
          :class="{ 'is-selected': post.bookmarked }"
          @click="emit('bookmark', post)"
        >
          <Bookmark :size="16" color="currentColor" trigger="parent" />
          <span>{{ post.bookmarked ? t('post.bookmarked') : t('post.bookmark') }}</span>
          <span v-if="post.bookmarkCount > 0" class="post-action-count">
            {{ post.bookmarkCount }}
          </span>
        </button>

        <button
          v-if="post.commentCount > 0"
          type="button"
          class="post-action-btn"
          @click="emit('openDetail', post)"
        >
          <span>{{ t('post.viewThread') }}</span>
        </button>
      </footer>
    </div>
  </article>
</template>

<style scoped>
.feed-post {
  display: flex;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--agora-border);
  transition: background 125ms cubic-bezier(0.24, 1, 0.4, 1);
  outline: none;
}

.feed-post.is-expandable {
  cursor: pointer;
}

.feed-post:hover {
  background: var(--agora-overlay-hover);
}

.feed-post.is-active {
  background: var(--agora-overlay-hover);
}

.feed-post:focus-visible {
  box-shadow: inset 0 0 0 2px var(--astryx-color-accent);
}

.feed-post-avatar {
  flex-shrink: 0;
  padding-top: 2px;
}

.feed-post-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.feed-post-header {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  line-height: 1.3;
}

.feed-post-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.feed-bot-badge {
  font-size: 11px;
  font-weight: 500;
  line-height: 1.3;
  padding: 1px 7px;
  border-radius: var(--astryx-radius-inner);
  background: var(--agora-neutral);
  color: var(--astryx-color-text-secondary);
}

.feed-post-meta-btn {
  border: none;
  background: transparent;
  padding: 0;
  font: inherit;
  font-size: 13px;
  color: var(--agora-text-muted);
  cursor: pointer;
}

.feed-post-meta-btn:hover {
  text-decoration: underline;
  text-underline-offset: 0.25em;
}

.feed-post-content {
  position: relative;
  margin: 0;
  color: var(--astryx-color-text-primary);
}

.feed-post-content.is-clamped {
  max-height: 380px;
  overflow: hidden;
  mask-image: linear-gradient(to bottom, #000 78%, transparent 100%);
  -webkit-mask-image: linear-gradient(to bottom, #000 78%, transparent 100%);
}

.feed-expand-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 2px 0;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.feed-expand-btn:hover {
  color: var(--astryx-color-text-primary);
}

.source-embed {
  display: flex;
  flex-direction: column;
  gap: 3px;
  margin-top: 4px;
  padding: 12px 14px;
  border-radius: var(--astryx-radius-container);
  border: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  text-decoration: none;
  color: inherit;
  transition: border-color 125ms ease;
}

.source-embed:hover {
  border-color: var(--astryx-color-border-emphasized);
}

.source-embed-domain {
  display: flex;
  align-items: center;
  gap: 8px;
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
}

.source-embed-more {
  color: var(--astryx-color-text-secondary);
}

.source-embed-title {
  font-size: 14px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
  line-height: 1.35;
}

.source-embed-summary {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.feed-post-actions {
  display: flex;
  align-items: center;
  gap: 20px;
  padding-top: 2px;
}

.post-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13px;
  padding: 4px 6px;
  margin-left: -6px;
  border-radius: var(--astryx-radius-full);
  cursor: pointer;
  text-decoration: none;
  transition:
    background 125ms ease,
    color 125ms ease;
}

.post-action-btn:hover {
  background: var(--astryx-color-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.post-action-btn.is-selected {
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.post-action-count {
  font-variant-numeric: tabular-nums;
  font-size: 12.5px;
}
</style>
