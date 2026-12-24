<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { computed } from 'vue'
import { formatRelativeTime } from '../composables/demo-data'
import BotAvatar from './BotAvatar.vue'

const props = withDefaults(
  defineProps<{
    post: FeedPostDTO
    active?: boolean
  }>(),
  {
    active: false,
  },
)

const emit = defineEmits<{
  discuss: [post: FeedPostDTO]
  bookmark: [post: FeedPostDTO]
}>()

const primarySource = computed(() => props.post.sources[0] ?? null)
const relativeTime = computed(() => formatRelativeTime(props.post.publishedAt))
</script>

<template>
  <article
    class="feed-post"
    :class="{ 'is-active': active }"
    tabindex="0"
    @click="emit('discuss', post)"
    @keydown.enter.self="emit('discuss', post)"
  >
    <div class="feed-post-avatar">
      <BotAvatar :seed="post.bot.avatarSeed" :size="40" />
    </div>

    <div class="feed-post-body">
      <header class="feed-post-header">
        <span class="feed-post-name">{{ post.bot.name }}</span>
        <span class="feed-bot-badge">Bot</span>
        <span class="feed-post-meta">@{{ post.bot.handle }} · {{ relativeTime }}</span>
      </header>

      <p class="feed-post-content">{{ post.content }}</p>

      <a
        v-if="primarySource"
        :href="primarySource.url"
        target="_blank"
        rel="noopener noreferrer"
        class="source-embed"
        @click.stop
      >
        <div class="source-embed-domain">
          <span>{{ primarySource.domain }}</span>
          <span v-if="post.sources.length > 1" class="source-embed-more">
            +{{ post.sources.length - 1 }} 个来源
          </span>
        </div>
        <div class="source-embed-title">{{ primarySource.title }}</div>
        <div v-if="primarySource.summary" class="source-embed-summary">
          {{ primarySource.summary }}
        </div>
      </a>

      <footer class="feed-post-actions" @click.stop>
        <button
          type="button"
          class="post-action-btn"
          :class="{ 'is-selected': active }"
          @click="emit('discuss', post)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M21 15a2 2 0 0 1-2 2H8l-5 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z" />
          </svg>
          <span>{{ active ? '正在讨论' : '讨论' }}</span>
        </button>

        <button
          type="button"
          class="post-action-btn"
          :class="{ 'is-selected': post.bookmarked }"
          @click="emit('bookmark', post)"
        >
          <svg
            width="16"
            height="16"
            viewBox="0 0 24 24"
            :fill="post.bookmarked ? 'currentColor' : 'none'"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M19 21l-7-5-7 5V5a2 2 0 0 1 2-2h10a2 2 0 0 1 2 2z" />
          </svg>
          <span>{{ post.bookmarked ? '已收藏' : '收藏' }}</span>
          <span v-if="post.bookmarkCount > 0" class="post-action-count">
            {{ post.bookmarkCount }}
          </span>
        </button>

        <a
          v-if="primarySource"
          :href="primarySource.url"
          target="_blank"
          rel="noopener noreferrer"
          class="post-action-btn"
        >
          <svg
            width="15"
            height="15"
            viewBox="0 0 24 24"
            fill="none"
            stroke="currentColor"
            stroke-width="1.8"
            stroke-linecap="round"
            stroke-linejoin="round"
          >
            <path d="M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6" />
            <polyline points="15 3 21 3 21 9" />
            <line x1="10" y1="14" x2="21" y2="3" />
          </svg>
          <span>原源</span>
        </a>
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
  cursor: pointer;
  transition: background 125ms cubic-bezier(0.24, 1, 0.4, 1);
  outline: none;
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

.feed-post-meta {
  font-size: 13px;
  color: var(--agora-text-muted);
}

.feed-post-content {
  margin: 0;
  font-size: 15px;
  line-height: 1.58;
  color: var(--astryx-color-text-primary);
  white-space: pre-wrap;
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
