<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { computed, ref } from 'vue'
import { RouterLink } from 'vue-router'
import DiscussionDrawer from '../components/DiscussionDrawer.vue'
import FeedPostItem from '../components/FeedPostItem.vue'
import type { ComposerSubmitPayload } from '../composables/rich-composer'
import { useAgoraActions, useBookmarksQuery, useBotsQuery } from '../composables/useAgoraData'
import AppShell from '../layouts/AppShell.vue'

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
      todayPostCount: 1,
      lastChatPreview: '',
      lastChatAt: null,
    } as const)
  sendBotMessage(targetBot, payload.text)
}
</script>

<template>
  <AppShell :compact="Boolean(activePost)">
    <div class="bookmarks-layout">
      <section class="bookmarks-column">
        <header class="bookmarks-head">
          <h1>收藏夹</h1>
          <span>{{ bookmarks.length }} 条内容</span>
        </header>

        <div v-if="bookmarks.length === 0" class="bookmarks-empty">
          <p>还没有收藏任何动态，在信息流中点击「收藏」即可沉淀到这里。</p>
          <RouterLink to="/" class="go-feed-btn">去信息流看看</RouterLink>
        </div>

        <div v-else>
          <FeedPostItem
            v-for="post in bookmarks"
            :key="post.id"
            :post="post"
            :active="activePost?.id === post.id"
            @discuss="(p) => (activePostId = p.id)"
            @bookmark="toggleBookmark"
          />
        </div>
      </section>

      <DiscussionDrawer
        v-if="activePost"
        :post="activePost"
        :messages="drawerMessages"
        :available-bots="myBots"
        @close="activePostId = null"
        @send="handleSend"
      />
    </div>
  </AppShell>
</template>

<style scoped>
.bookmarks-layout {
  display: flex;
  justify-content: center;
  min-height: 100vh;
}

.bookmarks-column {
  width: 100%;
  max-width: 620px;
  min-height: 100vh;
  border-right: 1px solid var(--astryx-color-border);
}

.bookmarks-head {
  position: sticky;
  top: 0;
  z-index: 10;
  height: 60px;
  padding: 0 20px;
  display: flex;
  align-items: center;
  justify-content: space-between;
  border-bottom: 1px solid var(--astryx-color-border);
  background: color-mix(in srgb, var(--astryx-color-background-surface) 90%, transparent);
  backdrop-filter: blur(12px);
}

.bookmarks-head h1 {
  margin: 0;
  font-size: 18px;
  font-weight: 700;
}

.bookmarks-head span {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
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
</style>
