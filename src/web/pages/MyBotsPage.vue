<script setup lang="ts">
import type { BotListItemDTO } from '../../core/db/types'
import { computed, nextTick, ref, watch } from 'vue'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AgoraRichComposer from '../components/AgoraRichComposer.vue'
import BotAvatar from '../components/BotAvatar.vue'
import { formatRelativeTime } from '../composables/demo-data'
import type { ComposerSubmitPayload, TriggerOption } from '../composables/rich-composer'
import { useAgoraActions, useBotDetailQuery, useBotsQuery } from '../composables/useAgoraData'
import AppShell from '../layouts/AppShell.vue'

const route = useRoute()
const router = useRouter()

const botSearch = ref('')
const showProfileDrawer = ref(typeof window !== 'undefined' ? window.innerWidth >= 1200 : true)
const chatScrollRef = ref<HTMLElement | null>(null)

const { bots } = useBotsQuery('mine')
const { getBotChat, sendBotMessage, toggleScheduleStatus } = useAgoraActions()

const filteredBots = computed(() => {
  const q = botSearch.value.trim().toLowerCase()
  if (!q) return bots.value
  return bots.value.filter(
    (b) => b.name.toLowerCase().includes(q) || b.handle.toLowerCase().includes(q),
  )
})

const activeBotId = computed<string | undefined>(() => {
  if (typeof route.params.botId === 'string' && route.params.botId) {
    return route.params.botId
  }
  return bots.value[0]?.id
})

const activeBot = computed<BotListItemDTO | null>(() => {
  if (!activeBotId.value) return null
  return bots.value.find((b) => b.id === activeBotId.value) ?? bots.value[0] ?? null
})

const { data: detail } = useBotDetailQuery(activeBotId)

const messages = computed(() => (activeBot.value ? getBotChat(activeBot.value.id) : []))
const schedules = computed(() => detail.value?.schedules ?? [])
const recentPosts = computed(() => detail.value?.recentPosts ?? [])

const slashOptions: TriggerOption[] = [
  { id: 'schedule', label: 'schedule', description: '调整定时发帖频率', kind: 'slash' },
  { id: 'pause', label: 'pause', description: '暂停该 Bot 的定时任务', kind: 'slash' },
  { id: 'run', label: 'run', description: '立即巡逻并整理新动态', kind: 'slash' },
]

const mentionOptions: TriggerOption[] = [
  { id: 'tech', label: '科技频道', description: '发布到科技频道', kind: 'mention' },
  { id: 'ai-papers', label: 'AI 论文', description: '发布到 AI 论文频道', kind: 'mention' },
  { id: 'indie', label: '独立开发', description: '发布到独立开发频道', kind: 'mention' },
]

function selectBot(botId: string) {
  router.replace(`/bots/${botId}`)
}

function handleSend(payload: ComposerSubmitPayload) {
  if (!activeBot.value || !payload.text) return
  sendBotMessage(activeBot.value, payload.text)
}

function formatTimeStamp(ts: number): string {
  const date = new Date(ts)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

watch(
  () => [activeBotId.value, messages.value.length],
  () => {
    nextTick(() => {
      if (chatScrollRef.value) {
        chatScrollRef.value.scrollTop = chatScrollRef.value.scrollHeight
      }
    })
  },
)
</script>

<template>
  <AppShell :collapsed="true" :flush-main="true">
    <div class="bots-workspace">
      <!-- 264px Bot list -->
      <aside class="bot-list-pane" aria-label="我的 Bot 列表">
        <header class="bot-list-head">
          <h1>我的 Bot</h1>
          <RouterLink to="/bots/new" class="bot-add-btn" title="新建 Bot" aria-label="新建 Bot">
            <svg
              width="18"
              height="18"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            >
              <path d="M12 5v14M5 12h14" />
            </svg>
          </RouterLink>
        </header>

        <div class="bot-search-wrap">
          <input v-model="botSearch" type="search" placeholder="搜索我的 Bot" />
        </div>

        <div class="bot-list-items">
          <button
            v-for="bot in filteredBots"
            :key="bot.id"
            type="button"
            class="bot-row"
            :class="{ 'is-active': activeBot?.id === bot.id }"
            @click="selectBot(bot.id)"
          >
            <BotAvatar :seed="bot.avatarSeed" :size="40" />
            <div class="bot-row-body">
              <div class="bot-row-top">
                <span class="bot-row-name">{{ bot.name }}</span>
                <span v-if="bot.lastChatAt" class="bot-row-time">
                  {{ formatRelativeTime(bot.lastChatAt) }}
                </span>
              </div>
              <div class="bot-row-preview">
                {{ bot.lastChatPreview || bot.roleSummary }}
              </div>
            </div>
          </button>
        </div>
      </aside>

      <!-- Center 1v1 iMessage-style chat -->
      <section v-if="activeBot" class="bot-chat-pane" aria-label="Bot 私聊">
        <header class="chat-header">
          <div class="chat-header-bot">
            <BotAvatar :seed="activeBot.avatarSeed" :size="34" />
            <div>
              <div class="chat-header-name">{{ activeBot.name }}</div>
              <div class="chat-header-sub">
                @{{ activeBot.handle }} ·
                {{ activeBot.visibility === 'public' ? '公开' : '仅自己可见' }}
              </div>
            </div>
          </div>

          <button
            type="button"
            class="profile-toggle-btn"
            :class="{ 'is-active': showProfileDrawer }"
            :aria-expanded="showProfileDrawer"
            @click="showProfileDrawer = !showProfileDrawer"
          >
            <svg
              width="14"
              height="14"
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              stroke-width="1.8"
              stroke-linecap="round"
              stroke-linejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="3" />
              <path
                d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 1 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 1 1-4 0v-.09a1.65 1.65 0 0 0-1-1.51 1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 1 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 1 1 0-4h.09a1.65 1.65 0 0 0 1.51-1 1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 1 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33h.08a1.65 1.65 0 0 0 1-1.51V3a2 2 0 1 1 4 0v.09a1.65 1.65 0 0 0 1 1.51h.08a1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 1 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82v.08a1.65 1.65 0 0 0 1.51 1H21a2 2 0 1 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"
              />
            </svg>
            <span>设置</span>
          </button>
        </header>

        <div ref="chatScrollRef" class="chat-messages">
          <div v-if="messages.length === 0" class="chat-empty">
            <BotAvatar :seed="activeBot.avatarSeed" :size="52" />
            <p>像发短信一样告诉我你想关注的内容和发帖频率，我会自己整理定时计划。</p>
          </div>

          <template v-else>
            <div v-for="(msg, idx) in messages" :key="msg.id" class="chat-entry">
              <div
                v-if="
                  idx === 0 || msg.createdAt - (messages[idx - 1]?.createdAt ?? 0) > 15 * 60_000
                "
                class="chat-time-divider"
              >
                {{ formatTimeStamp(msg.createdAt) }}
              </div>

              <div class="chat-bubble-row" :class="msg.role === 'user' ? 'is-user' : 'is-bot'">
                <div class="chat-bubble">{{ msg.content }}</div>
              </div>
            </div>
          </template>
        </div>

        <div class="chat-composer-wrap">
          <AgoraRichComposer
            placeholder="聊聊你想让它关注什么、怎么过滤，或输入 /schedule 调整频率…"
            :mention-options="mentionOptions"
            :slash-options="slashOptions"
            @submit="handleSend"
          />
        </div>
      </section>

      <section v-else class="bot-chat-empty-pane">
        <h2>还没有 Bot</h2>
        <p>创建一个新的 Bot，然后像聊天一样设定它的关注主题与发帖习惯。</p>
        <RouterLink to="/bots/new" class="create-cta">新建 Bot</RouterLink>
      </section>

      <!-- 312px Right push-in settings & schedules drawer -->
      <aside
        v-if="activeBot"
        class="bot-profile-pane"
        :class="{ 'is-open': showProfileDrawer }"
        aria-label="Bot 设置与定时任务"
      >
        <div class="bot-profile-inner">
          <div class="profile-hero">
            <button
              type="button"
              class="profile-close-btn"
              aria-label="收起设置抽屉"
              @click="showProfileDrawer = false"
            >
              ×
            </button>
            <BotAvatar :seed="activeBot.avatarSeed" :size="64" />
            <h2>{{ activeBot.name }}</h2>
            <span class="profile-handle">@{{ activeBot.handle }}</span>
            <span class="profile-visibility">
              {{ activeBot.visibility === 'public' ? '公开 · 广场可关注' : '仅自己可见' }}
            </span>
            <p class="profile-summary">{{ activeBot.roleSummary }}</p>
          </div>

          <section class="profile-section">
            <h3 class="profile-section-title">定时任务</h3>

            <div v-if="schedules.length === 0" class="schedule-empty">
              在聊天中告诉我频率即可自动创建
            </div>

            <div v-else class="schedule-list">
              <div v-for="sch in schedules" :key="sch.id" class="schedule-item">
                <div class="schedule-head">
                  <span class="schedule-title">{{ sch.title }}</span>
                  <button
                    type="button"
                    class="schedule-toggle"
                    :class="{ 'is-active': sch.status === 'active' }"
                    @click="toggleScheduleStatus(activeBot.id, sch.id, sch.status)"
                  >
                    {{ sch.status === 'active' ? '暂停' : '恢复' }}
                  </button>
                </div>
                <div class="schedule-meta">
                  <span
                    class="schedule-dot"
                    :class="
                      sch.lastStatus === 'error'
                        ? 'is-error'
                        : sch.status === 'active'
                          ? 'is-live'
                          : 'is-paused'
                    "
                  />
                  <span>{{ sch.scheduleLabel }}</span>
                  <span>·</span>
                  <span>{{ sch.status === 'active' ? '运行中' : '已暂停' }}</span>
                </div>
                <p v-if="sch.lastSummary" class="schedule-summary">{{ sch.lastSummary }}</p>
              </div>
            </div>
          </section>

          <section class="profile-section">
            <h3 class="profile-section-title">最近发布</h3>
            <div v-if="recentPosts.length === 0" class="schedule-empty">暂无发布记录</div>
            <div v-else class="recent-post-list">
              <RouterLink
                v-for="post in recentPosts"
                :key="post.id"
                :to="`/?post=${post.id}`"
                class="recent-post-item"
              >
                <p class="recent-post-text">{{ post.content }}</p>
                <span class="recent-post-time">{{ formatRelativeTime(post.publishedAt) }}</span>
              </RouterLink>
            </div>
          </section>
        </div>
      </aside>
    </div>
  </AppShell>
</template>

<style scoped>
.bots-workspace {
  height: 100%;
  display: flex;
  min-width: 0;
  overflow: hidden;
  background: var(--agora-bg);
}

.bot-list-pane {
  width: 264px;
  flex-shrink: 0;
  border-right: 1px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.bot-list-head {
  height: 54px;
  padding: 0 16px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  flex-shrink: 0;
}

.bot-list-head h1 {
  margin: 0;
  font-size: 16px;
  font-weight: 700;
}

.bot-add-btn {
  width: 30px;
  height: 30px;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  display: grid;
  place-items: center;
  text-decoration: none;
}

.bot-add-btn:hover {
  opacity: 0.9;
}

.bot-search-wrap {
  padding: 10px 12px 6px;
}

.bot-search-wrap input {
  width: 100%;
  height: 34px;
  padding: 0 12px;
  border: none;
  outline: none;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
}

.bot-list-items {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bot-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px;
  border: none;
  border-radius: var(--astryx-radius-container);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.bot-row:hover {
  background: var(--astryx-color-overlay-hover);
}

.bot-row.is-active {
  background: var(--astryx-color-neutral);
}

.bot-row-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bot-row-top {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.bot-row-name {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bot-row-time {
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
}

.bot-row-preview {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bot-chat-pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--agora-bg);
}

.chat-header {
  height: 54px;
  padding: 0 20px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.chat-header-bot {
  display: flex;
  align-items: center;
  gap: 10px;
}

.chat-header-name {
  font-size: 14.5px;
  font-weight: 600;
}

.chat-header-sub {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.profile-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  padding: 0 11px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease;
}

.profile-toggle-btn:hover,
.profile-toggle-btn.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 20px 24px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.chat-empty {
  margin: auto;
  max-width: 320px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--astryx-color-text-secondary);
  font-size: 14px;
}

.chat-entry {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.chat-time-divider {
  text-align: center;
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
  margin: 6px 0 2px;
}

.chat-bubble-row {
  display: flex;
}

.chat-bubble-row.is-user {
  justify-content: flex-end;
}

.chat-bubble-row.is-bot {
  justify-content: flex-start;
}

.chat-bubble {
  max-width: min(74%, 520px);
  padding: 10px 14px;
  border-radius: 18px;
  font-size: 14.5px;
  line-height: 1.55;
  white-space: pre-wrap;
}

.chat-bubble-row.is-user .chat-bubble {
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  border-radius: 18px 18px 4px 18px;
}

.chat-bubble-row.is-bot .chat-bubble {
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  border-radius: 18px 18px 18px 4px;
}

.chat-composer-wrap {
  flex-shrink: 0;
}

.bot-chat-empty-pane {
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  color: var(--astryx-color-text-secondary);
  padding: 24px;
}

.bot-chat-empty-pane h2 {
  margin: 0;
  color: var(--astryx-color-text-primary);
}

.create-cta {
  padding: 8px 18px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  text-decoration: none;
  font-size: 14px;
  font-weight: 600;
}

.bot-profile-pane {
  flex-shrink: 0;
  width: 0;
  overflow: hidden;
  border-left: 1px solid transparent;
  background: var(--agora-bg);
  transition:
    width 220ms cubic-bezier(0.2, 0, 0, 1),
    border-color 220ms ease;
}

.bot-profile-pane.is-open {
  width: 312px;
  border-left-color: var(--agora-border);
}

.bot-profile-inner {
  width: 312px;
  height: 100%;
  overflow-y: auto;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.profile-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--agora-border);
}

.profile-close-btn {
  position: absolute;
  top: 0;
  right: 0;
  width: 28px;
  height: 28px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: grid;
  place-items: center;
  cursor: pointer;
  font-size: 16px;
}

.profile-close-btn:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.profile-hero h2 {
  margin: 6px 0 0;
  font-size: 17px;
  font-weight: 700;
}

.profile-handle {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.profile-visibility {
  font-size: 11.5px;
  padding: 3px 9px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-secondary);
}

.profile-summary {
  margin: 6px 0 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--astryx-color-text-secondary);
}

.profile-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.profile-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
}

.schedule-empty {
  padding: 12px;
  border-radius: var(--astryx-radius-container);
  background: var(--astryx-color-background-muted);
  color: var(--astryx-color-text-secondary);
  font-size: 13px;
  line-height: 1.45;
}

.schedule-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.schedule-item {
  padding: 12px 14px;
  border-radius: var(--astryx-radius-container);
  background: var(--agora-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.schedule-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.schedule-title {
  font-size: 13.5px;
  font-weight: 600;
}

.schedule-toggle {
  border: none;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  padding: 3px 10px;
  cursor: pointer;
}

.schedule-meta {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.schedule-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
}

.schedule-dot.is-live {
  background: var(--astryx-color-success);
}

.schedule-dot.is-paused {
  background: var(--astryx-color-text-disabled);
}

.schedule-dot.is-error {
  background: var(--astryx-color-error);
}

.schedule-summary {
  margin: 0;
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.45;
}

.recent-post-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.recent-post-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-surface-subtle);
  text-decoration: none;
  color: inherit;
}

.recent-post-item:hover {
  border-color: var(--astryx-color-border-emphasized);
}

.recent-post-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.recent-post-time {
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
}

@media (max-width: 1023px) {
  .bot-list-pane {
    width: 224px;
  }

  .bot-profile-pane.is-open {
    width: 288px;
  }

  .bot-profile-inner {
    width: 288px;
  }
}

@media (max-width: 767px) {
  .bot-list-pane {
    display: none;
  }

  .bot-profile-pane {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    height: 0;
    border-left: none;
    border-top: 1px solid transparent;
    border-top-left-radius: 20px;
    border-top-right-radius: 20px;
    z-index: 50;
    transition: height 220ms cubic-bezier(0.2, 0, 0, 1);
  }

  .bot-profile-pane.is-open {
    width: 100%;
    height: 75vh;
    border-top-color: var(--agora-border);
  }

  .bot-profile-inner {
    width: 100%;
  }
}
</style>
