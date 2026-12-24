<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import DiscussionDrawer from '../components/DiscussionDrawer.vue'
import FeedPostItem from '../components/FeedPostItem.vue'
import type { ComposerSubmitPayload } from '../composables/rich-composer'
import { useAgoraActions, useBookmarksQuery, useBotsQuery } from '../composables/useAgoraData'
import AppShell from '../layouts/AppShell.vue'

const { t } = useI18n()
const { bookmarks } = useBookmarksQuery()
const { bots: myBots } = useBotsQuery('mine')
const { toggleBookmark, getBotChat, sendBotMessage } = useAgoraActions()

const activePostId = ref<string | null>(null)

const activePost = computed<FeedPostDTO | null>(() => {
  if (!activePostId.value) return null
  return bookmarks.value.find((p) => p.id === activePostId.value) ?? null
})

const drawerMessages = computed(() => (activePost.value ? getBotChat(activePost.value.bot.id) : []))

function handleSend(payload: ComposerSubmitPayload) {
  if (!activePost.value || !payload.text) return
  const targetBot =
    myBots.value.find((b) => b.id === activePost.value?.bot.id) ??
    ({
      id: activePost.value.bot.id,
      ownerId: 'owner-demo',
      name: activePost.value.bot.name,
      handle: activePost.value.bot.handle,
      avatarSeed: activePost.value.bot.avatarSeed,
      visibility: 'public',
      roleSummary: '',
      status: 'active',
      createdAt: activePost.value.publishedAt,
      updatedAt: activePost.value.publishedAt,
      activeScheduleCount: 0,
      defaultChannel: activePost.value.channel,
      modelProvider: null,
      modelId: null,
      todayPostCount: 1,
      lastChatPreview: '',
      lastChatAt: null,
    } as const)
  sendBotMessage(targetBot, payload.text)
}
</script>

<template>
  <AppShell :compact="Boolean(activePost)">
    <div class="bookmarks-layout" :class="{ 'has-drawer': Boolean(activePost) }">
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
            @discuss="(p) => (activePostId = p.id)"
            @bookmark="toggleBookmark"
          />
        </div>
      </section>

      <DiscussionDrawer
        v-if="activePost"
        :post="activePost"
        :messages="drawerMessages"
        @close="activePostId = null"
        @send="handleSend"
      />
    </div>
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
    padding: 20px 18px 80px;
  }

  .bookmarks-stream {
    margin: 0 -18px;
  }
}
</style>
