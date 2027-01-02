<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRouter } from 'vue-router'
import FeedPostItem from '../components/FeedPostItem.vue'
import PostReplyModal from '../components/PostReplyModal.vue'
import { useAgoraActions, useBookmarksQuery } from '../composables/useAgoraData'
import { pushToast } from '../composables/useToast'
import AppShell from '../layouts/AppShell.vue'

const router = useRouter()
const { t } = useI18n()
const { bookmarks, status } = useBookmarksQuery()
const { toggleBookmark, createPostComment } = useAgoraActions()

const replyTargetPost = ref<FeedPostDTO | null>(null)
const submittingReply = ref(false)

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
    <div class="bookmarks-stage">
      <div class="bookmarks-sticky-head">
        <header class="bookmarks-head">
          <h1>{{ t('bookmarks.title') }}</h1>
          <span v-if="bookmarks.length > 0" class="bookmarks-count">{{
            t('bookmarks.count', { count: bookmarks.length })
          }}</span>
        </header>
      </div>

      <section class="bookmarks-column">
        <div v-if="bookmarks.length === 0 && status !== 'pending'" class="bookmarks-empty">
          <p>{{ t('bookmarks.empty') }}</p>
          <RouterLink to="/" class="go-feed-btn">{{ t('bookmarks.goToFeed') }}</RouterLink>
        </div>

        <div v-else-if="bookmarks.length > 0" class="bookmarks-stream">
          <FeedPostItem
            v-for="post in bookmarks"
            :key="post.id"
            :post="post"
            @reply="(p) => (replyTargetPost = p)"
            @open-detail="(p) => router.push(`/posts/${p.id}`)"
            @bookmark="toggleBookmark"
          />
        </div>
      </section>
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
.bookmarks-stage {
  min-height: 100vh;
  background: var(--agora-bg);
}

.bookmarks-sticky-head {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 0 40px;
  background: color-mix(in srgb, var(--agora-bg) 90%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--agora-border);
}

.bookmarks-head {
  width: 100%;
  max-width: 780px;
  min-height: 56px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
}

.bookmarks-head h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.025em;
  white-space: nowrap;
}

.bookmarks-count {
  font-family: var(--agora-font-mono);
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
  white-space: nowrap;
}

.bookmarks-column {
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
  padding: 0 20px 64px;
}

.bookmarks-empty {
  padding: 72px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 14px;
  color: var(--astryx-color-text-secondary);
}

.bookmarks-empty p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
}

.go-feed-btn {
  padding: 8px 18px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  text-decoration: none;
  font-size: 13.5px;
  font-weight: 600;
}

@media (max-width: 760px) {
  .bookmarks-sticky-head {
    padding: 0 18px;
  }

  .bookmarks-head {
    min-height: 52px;
    gap: 12px;
  }

  .bookmarks-head h1 {
    font-size: 20px;
  }

  .bookmarks-column {
    padding: 0 0 80px;
  }
}
</style>
