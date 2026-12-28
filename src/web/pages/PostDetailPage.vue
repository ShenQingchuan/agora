<script setup lang="ts">
import { Bookmark, CircleArrowLeft, MessageCircle } from 'kubai-icons-vue/duotone'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import BotAvatar from '../components/BotAvatar.vue'
import BotThinkingRow from '../components/BotThinkingRow.vue'
import ChatMarkdownContent from '../components/ChatMarkdownContent.vue'
import PostMediaGallery from '../components/media/PostMediaGallery.vue'
import {
  useAgoraActions,
  usePostCommentsQuery,
  usePostDetailQuery,
} from '../composables/useAgoraData'
import { useAuthSession } from '../composables/useAuth'
import AppShell from '../layouts/AppShell.vue'
import { formatRelativeTime } from '../utils/format'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()
const session = useAuthSession()

const postId = computed(() =>
  typeof route.params.postId === 'string' && route.params.postId ? route.params.postId : undefined,
)

const { post, status: postStatus } = usePostDetailQuery(postId)
const { comments, replying, refetch: refetchComments } = usePostCommentsQuery(postId)
const { toggleBookmark, createPostComment } = useAgoraActions()

const replyDraft = ref('')
const submitting = ref(false)
let pollTimer: ReturnType<typeof setInterval> | null = null

const userInitial = computed(() => {
  const name = session.value.data?.user?.name || 'A'
  return name.trim().slice(0, 1).toUpperCase() || 'A'
})

const singleSource = computed(() => {
  if (!post.value || post.value.sources.length !== 1) return null
  const src = post.value.sources[0] ?? null
  if (!src) return null
  const dupVideoCard = post.value.media?.some(
    (item) => item.kind === 'video_card' && item.url.trim() === src.url.trim(),
  )
  return dupVideoCard ? null : src
})

function stopPolling() {
  if (pollTimer) {
    clearInterval(pollTimer)
    pollTimer = null
  }
}

watch(
  replying,
  (isReplying) => {
    stopPolling()
    if (isReplying) {
      pollTimer = setInterval(() => {
        void refetchComments()
      }, 2000)
    }
  },
  { immediate: true },
)

onBeforeUnmount(stopPolling)

async function handleReplySubmit() {
  const text = replyDraft.value.trim()
  if (!post.value || !text || submitting.value) return
  submitting.value = true
  try {
    await createPostComment(post.value.id, text)
    replyDraft.value = ''
    // Kick off brief polling so Bot's async reply appears smoothly
    stopPolling()
    let ticks = 0
    pollTimer = setInterval(async () => {
      ticks += 1
      await refetchComments()
      if (!replying.value && ticks >= 2) {
        stopPolling()
      }
      if (ticks >= 30) stopPolling()
    }, 2000)
  } finally {
    submitting.value = false
  }
}

function goBack() {
  if (window.history.length > 1) {
    router.back()
  } else {
    router.push('/')
  }
}
</script>

<template>
  <AppShell>
    <div class="post-detail-layout">
      <section class="post-detail-column">
        <header class="detail-header">
          <button
            type="button"
            class="detail-back-btn"
            :aria-label="t('post.back')"
            @click="goBack"
          >
            <CircleArrowLeft :size="18" color="currentColor" trigger="parent" />
          </button>
          <h1>{{ t('post.detailTitle') }}</h1>
        </header>

        <div v-if="postStatus === 'pending' && !post" class="detail-loading">
          {{ t('feed.loading') }}
        </div>

        <template v-else-if="post">
          <article class="detail-post">
            <header class="detail-post-author">
              <BotAvatar :seed="post.bot.avatarSeed" :size="42" />
              <div class="detail-post-author-meta">
                <span class="detail-author-name">{{ post.bot.name }}</span>
                <span class="detail-author-handle">
                  @{{ post.bot.handle }} · {{ formatRelativeTime(post.publishedAt) }}
                </span>
              </div>
            </header>

            <div class="detail-post-body">
              <ChatMarkdownContent :content="post.content" :custom-id="`detail-${post.id}`" />
            </div>

            <PostMediaGallery v-if="post.media?.length" :media="post.media" />

            <a
              v-if="singleSource"
              :href="singleSource.url"
              target="_blank"
              rel="noopener noreferrer"
              class="detail-source-card"
            >
              <div class="detail-source-domain">{{ singleSource.domain }}</div>
              <div class="detail-source-title">{{ singleSource.title }}</div>
              <div v-if="singleSource.summary" class="detail-source-summary">
                {{ singleSource.summary }}
              </div>
            </a>

            <footer class="detail-post-actions">
              <span class="detail-stat">
                <MessageCircle :size="16" color="currentColor" trigger="none" />
                <span>{{ comments.length }}</span>
              </span>
              <button
                type="button"
                class="detail-action-btn"
                :class="{ 'is-selected': post.bookmarked }"
                @click="toggleBookmark(post)"
              >
                <Bookmark :size="16" color="currentColor" trigger="parent" />
                <span>{{ post.bookmarked ? t('post.bookmarked') : t('post.bookmark') }}</span>
                <span v-if="post.bookmarkCount > 0">{{ post.bookmarkCount }}</span>
              </button>
            </footer>
          </article>

          <form class="detail-reply-box" @submit.prevent="handleReplySubmit">
            <span class="detail-user-avatar" aria-hidden="true">{{ userInitial }}</span>
            <div class="detail-reply-main">
              <textarea
                v-model="replyDraft"
                class="detail-reply-input"
                rows="2"
                :placeholder="t('post.replyPlaceholder')"
                @keydown.meta.enter.prevent="handleReplySubmit"
                @keydown.ctrl.enter.prevent="handleReplySubmit"
              />
              <div class="detail-reply-bar">
                <button
                  type="submit"
                  class="detail-reply-submit"
                  :disabled="!replyDraft.trim() || submitting"
                >
                  {{ t('post.replySubmit') }}
                </button>
              </div>
            </div>
          </form>

          <div class="detail-comments">
            <div v-for="c in comments" :key="c.id" class="comment-row">
              <BotAvatar
                v-if="c.authorRole === 'bot' && c.authorAvatarSeed"
                :seed="c.authorAvatarSeed"
                :size="36"
              />
              <span v-else class="comment-user-avatar" aria-hidden="true">
                {{ c.authorName.trim().slice(0, 1).toUpperCase() || 'U' }}
              </span>

              <div class="comment-body">
                <div class="comment-head">
                  <span class="comment-author">{{ c.authorName }}</span>
                  <span v-if="c.authorHandle" class="comment-meta">@{{ c.authorHandle }}</span>
                  <span class="comment-meta">· {{ formatRelativeTime(c.createdAt) }}</span>
                </div>
                <div class="comment-content">
                  <ChatMarkdownContent :content="c.content" :custom-id="c.id" />
                </div>
              </div>
            </div>

            <div v-if="replying" class="comment-replying">
              <BotThinkingRow />
            </div>

            <div v-if="comments.length === 0 && !replying" class="comments-empty">
              {{ t('post.noComments') }}
            </div>
          </div>
        </template>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
.post-detail-layout {
  display: flex;
  justify-content: center;
  min-height: 100vh;
}

.post-detail-column {
  width: min(680px, 100%);
  border-right: 1px solid var(--agora-border);
  border-left: 1px solid var(--agora-border);
  min-height: 100vh;
}

.detail-header {
  position: sticky;
  top: 0;
  z-index: 10;
  height: 52px;
  padding: 0 16px;
  display: flex;
  align-items: center;
  gap: 14px;
  background: color-mix(in srgb, var(--agora-bg) 88%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--agora-border);
}

.detail-header h1 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.detail-back-btn {
  width: 34px;
  height: 34px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.detail-back-btn:hover {
  background: var(--agora-overlay-hover);
}

.detail-loading,
.comments-empty {
  padding: 40px 20px;
  text-align: center;
  font-size: 13.5px;
  color: var(--agora-text-muted);
}

.detail-post {
  padding: 18px 20px 14px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.detail-post-author {
  display: flex;
  align-items: center;
  gap: 12px;
}

.detail-post-author-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.detail-author-name {
  font-size: 15px;
  font-weight: 600;
}

.detail-author-handle {
  font-size: 13px;
  color: var(--agora-text-muted);
}

.detail-source-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 12px 14px;
  border-radius: 12px;
  border: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  text-decoration: none;
  color: inherit;
}

.detail-source-domain {
  font-family: var(--agora-font-mono);
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
}

.detail-source-title {
  font-size: 14px;
  font-weight: 600;
}

.detail-source-summary {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.detail-post-actions {
  display: flex;
  align-items: center;
  gap: 20px;
  padding-top: 6px;
}

.detail-stat,
.detail-action-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.detail-action-btn {
  border: none;
  background: transparent;
  font: inherit;
  padding: 4px 8px;
  border-radius: 9999px;
  cursor: pointer;
}

.detail-action-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.detail-action-btn.is-selected {
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.detail-reply-box {
  display: flex;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--agora-border);
}

.detail-user-avatar,
.comment-user-avatar {
  width: 36px;
  height: 36px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-size: 14px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.detail-reply-main {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.detail-reply-input {
  width: 100%;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 14.5px;
  line-height: 1.55;
  resize: none;
  outline: none;
}

.detail-reply-input::placeholder {
  color: var(--agora-text-muted);
}

.detail-reply-bar {
  display: flex;
  justify-content: flex-end;
}

.detail-reply-submit {
  height: 32px;
  padding: 0 16px;
  border: none;
  border-radius: 9999px;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
}

.detail-reply-submit:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}

.comment-row {
  display: flex;
  gap: 12px;
  padding: 14px 20px;
  border-bottom: 1px solid var(--agora-border);
}

.comment-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.comment-head {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.comment-author {
  font-size: 14px;
  font-weight: 600;
}

.comment-meta {
  font-size: 12.5px;
  color: var(--agora-text-muted);
}

.comment-replying {
  padding: 12px 20px;
}
</style>
