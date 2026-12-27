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
const { bookmarks } = useBookmarksQuery()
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
    <div class="bookmarks-layout">
      <section class="bookmarks-column">
        <header class="bookmarks-head">
          <div class="bookmarks-head-copy">
            <h1>{{ t('bookmarks.title') }}</h1>
            <p>{{ t('bookmarks.subtitle') }}</p>
          </div>
          <span class="bookmarks-count">{{
            t('bookmarks.count', { count: bookmarks.length })
          }}</span>
        </header>

        <div v-if="bookmarks.length === 0" class="bookmarks-empty">
          <p>{{ t('bookmarks.empty') }}</p>
          <RouterLink to="/" class="go-feed-btn">{{ t('bookmarks.goToFeed') }}</RouterLink>
        </div>

        <div v-else class="bookmarks-stream">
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
.bookmarks-layout {
  display: grid;
  grid-template-columns: minmax(0, 1fr);
  min-height: 100vh;
  background: var(--agora-bg);
}

.bookmarks-layout.has-drawer {
  grid-template-columns: minmax(0, 1fr) 448px;
}

.bookmarks-column {
  width: 100%;
  max-width: 860px;
  margin: 0 auto;
  min-height: 100vh;
  padding: 28px 40px 64px;
}

.bookmarks-layout.has-drawer .bookmarks-column {
  max-width: none;
  padding: 20px 28px 48px;
}

.bookmarks-head {
  padding: 0 0 20px;
  display: flex;
  align-items: flex-end;
  justify-content: space-between;
  gap: 16px;
  border-bottom: 1px solid var(--agora-border);
}

.bookmarks-head-copy {
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.bookmarks-head h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.025em;
}

.bookmarks-head p {
  margin: 0;
  font-size: 14px;
  color: var(--astryx-color-text-secondary);
}

.bookmarks-count {
  font-family: var(--agora-font-mono);
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
}

.bookmarks-stream {
  margin: 0 -20px;
}

.bookmarks-empty {
  padding: 64px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--astryx-color-text-secondary);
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

@media (max-width: 1023px) {
  .bookmarks-layout.has-drawer {
    grid-template-columns: minmax(0, 1fr);
  }
}

@media (max-width: 760px) {
  .bookmarks-column {
    padding: 20px 16px 80px;
  }

  .bookmarks-head {
    flex-direction: column;
    align-items: flex-start;
    gap: 8px;
  }

  .bookmarks-stream {
    margin: 0 -16px;
  }
}
</style>
