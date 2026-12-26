<script setup lang="ts">
import type { SelectorOption } from '@astryx-vue/core'
import { Selector } from '@astryx-vue/core'
import type { BotListItemDTO, SupportedModelProvider } from '../../core/db/types'
import { CirclePlus, CircleX, Settings } from 'kubai-icons-vue/duotone'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import AgoraRichComposer, { type ComposerQuotedMessage } from '../components/AgoraRichComposer.vue'
import BotAvatar from '../components/BotAvatar.vue'
import BotThinkingRow from '../components/BotThinkingRow.vue'
import ChatHistorySkeleton from '../components/ChatHistorySkeleton.vue'
import ChatMarkdownContent from '../components/ChatMarkdownContent.vue'
import MessageContextMenu from '../components/MessageContextMenu.vue'
import { extractPostSummary, formatRelativeTime, stripMarkdown } from '../utils/format'
import type { ComposerSubmitPayload, TriggerOption } from '../composables/rich-composer'
import { useAgoraActions, useBotDetailQuery, useBotsQuery } from '../composables/useAgoraData'
import {
  fetchModelsDevCatalog,
  mergeCatalogModels,
  useModelSettingsQuery,
  type CatalogModelItem,
} from '../composables/useModelsDev'
import { pushToast } from '../composables/useToast'
import AppShell from '../layouts/AppShell.vue'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const botSearch = ref('')
const showProfileDrawer = ref(typeof window !== 'undefined' ? window.innerWidth >= 1200 : true)
const chatScrollRef = ref<HTMLElement | null>(null)
const composerRef = ref<InstanceType<typeof AgoraRichComposer> | null>(null)
const quotedMessage = ref<ComposerQuotedMessage | null>(null)

const msgMenu = ref<{
  open: boolean
  x: number
  y: number
  message: { id: string; role: 'user' | 'bot'; content: string } | null
}>({
  open: false,
  x: 0,
  y: 0,
  message: null,
})

let longPressTimer: ReturnType<typeof setTimeout> | null = null
let touchStartX = 0
let touchStartY = 0

function openMsgMenuAt(
  x: number,
  y: number,
  message: { id: string; role: 'user' | 'bot'; content: string },
) {
  msgMenu.value = { open: true, x, y, message }
}

function handleBubbleContextMenu(
  e: MouseEvent,
  message: { id: string; role: 'user' | 'bot'; content: string },
) {
  openMsgMenuAt(e.clientX, e.clientY, message)
}

function handleBubbleTouchStart(
  e: TouchEvent,
  message: { id: string; role: 'user' | 'bot'; content: string },
) {
  const touch = e.touches[0]
  if (!touch) return
  touchStartX = touch.clientX
  touchStartY = touch.clientY
  cancelLongPress()
  longPressTimer = setTimeout(() => {
    openMsgMenuAt(touch.clientX, touch.clientY, message)
  }, 450)
}

function handleBubbleTouchMove(e: TouchEvent) {
  const touch = e.touches[0]
  if (!touch || !longPressTimer) return
  if (Math.hypot(touch.clientX - touchStartX, touch.clientY - touchStartY) > 8) {
    cancelLongPress()
  }
}

function cancelLongPress() {
  if (longPressTimer) {
    clearTimeout(longPressTimer)
    longPressTimer = null
  }
}

async function handleCopyMessage() {
  const raw = msgMenu.value.message?.content
  msgMenu.value.open = false
  if (!raw) return
  const text = msgMenu.value.message?.role === 'user' ? parseUserMessage(raw).body : raw
  try {
    await navigator.clipboard.writeText(text)
    pushToast({ message: t('bots.copied'), tone: 'success' })
  } catch {
    // ignore clipboard errors
  }
}

function handleQuoteMessage() {
  const msg = msgMenu.value.message
  msgMenu.value.open = false
  if (!msg || !activeBot.value) return
  const content = msg.role === 'user' ? parseUserMessage(msg.content).body : msg.content
  quotedMessage.value = {
    id: msg.id,
    role: msg.role,
    author: msg.role === 'user' ? t('bots.me') : activeBot.value.name,
    content,
  }
  nextTick(() => composerRef.value?.focus())
}

const { bots } = useBotsQuery('mine')
const { settings: modelSettings } = useModelSettingsQuery()
const liveCatalog = ref<CatalogModelItem[]>([])

onMounted(() => {
  void fetchModelsDevCatalog(false).then((entries) => {
    liveCatalog.value = entries
  })
})

const {
  getBotChat,
  isBotStreaming,
  isBotHistoryLoading,
  connectBotSocket,
  stopBotGeneration,
  sendBotMessage,
  toggleScheduleStatus,
  updateBotModel,
} = useAgoraActions()

const modelOptions = computed<SelectorOption[]>(() => {
  const s = modelSettings.value
  const list: SelectorOption[] = []
  if (!s) return list
  const seen = new Set<string>()
  const pushOption = (provider: SupportedModelProvider, modelId: string, name: string) => {
    const key = `${provider}::${modelId}`
    if (seen.has(key)) return
    seen.add(key)
    list.push({ value: key, label: name })
  }
  for (const saved of s.savedModels) {
    pushOption(saved.provider, saved.modelId, saved.name)
  }
  const activeProviders = new Set(s.providers.map((p) => p.provider))
  const catalog = mergeCatalogModels(liveCatalog.value, s.fallbackCatalog)
  for (const item of catalog) {
    if (activeProviders.has(item.provider)) {
      pushOption(item.provider, item.id, item.name)
    }
  }
  return list
})

const selectedBotModelValue = computed(() => {
  const bot = activeBot.value
  if (bot?.modelProvider && bot?.modelId) {
    return `${bot.modelProvider}::${bot.modelId}`
  }
  const s = modelSettings.value
  if (s?.defaultProvider && s?.defaultModelId) {
    return `${s.defaultProvider}::${s.defaultModelId}`
  }
  return 'opencode-go::muse-ember-1.1'
})

async function handleBotModelChange(nextValue: string | number | null | undefined) {
  const bot = activeBot.value
  if (!bot) return
  const raw = typeof nextValue === 'string' ? nextValue : ''
  const [provider, modelId] = raw.split('::')
  if (!provider || !modelId) return
  await updateBotModel(bot.id, provider as SupportedModelProvider, modelId)
  pushToast({ message: t('bots.modelUpdated'), tone: 'success' })
}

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

const slashOptions = computed<TriggerOption[]>(() => [
  { id: 'compact', label: 'compact', description: t('composer.slashCompactDesc'), kind: 'slash' },
])

const postMentionOptions = computed<TriggerOption[]>(() =>
  recentPosts.value.slice(0, 12).map((p) => ({
    id: p.id,
    label: extractPostSummary(p.content, 36),
    description: formatRelativeTime(p.publishedAt),
    kind: 'mention',
  })),
)

function selectBot(botId: string) {
  quotedMessage.value = null
  router.replace(`/bots/${botId}`)
}

interface ParsedUserMessage {
  refLabel?: string
  refSummary?: string
  refPostId?: string
  body: string
}

const USER_REF_RE = /^<!--\s*agora:ref\s+(\{[^\n]+\})\s*-->\n?/

function parseUserMessage(raw: string): ParsedUserMessage {
  const match = USER_REF_RE.exec(raw)
  if (!match) return { body: raw }
  try {
    const meta = JSON.parse(match[1]!) as {
      label?: string
      summary?: string
      postId?: string
    }
    return {
      refLabel: meta.label,
      refSummary: meta.summary,
      refPostId: meta.postId,
      body: raw.slice(match[0].length),
    }
  } catch {
    return { body: raw }
  }
}

function handleSend(payload: ComposerSubmitPayload) {
  if (!activeBot.value || !payload.text) return
  let outgoing = payload.text
  const mentionedPost = payload.tokens.find((tok) => tok.type === 'mention')
  if (quotedMessage.value) {
    const snippet = stripMarkdown(quotedMessage.value.content).slice(0, 60)
    const label = t('bots.quoting', { author: quotedMessage.value.author })
    const meta = JSON.stringify({ label, summary: snippet })
    outgoing = `<!-- agora:ref ${meta} -->\n${payload.text}`
    quotedMessage.value = null
  } else if (mentionedPost) {
    const post = recentPosts.value.find((p) => p.id === mentionedPost.id)
    const summary = post ? extractPostSummary(post.content, 48) : mentionedPost.label
    const meta = JSON.stringify({ label: `@${summary}`, postId: mentionedPost.id })
    outgoing = `<!-- agora:ref ${meta} -->\n${payload.text}`
  }
  sendBotMessage(activeBot.value, outgoing)
}

function formatTimeStamp(ts: number): string {
  const date = new Date(ts)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

const showTrailingThinking = computed(() => {
  if (!activeBot.value || !isBotStreaming(activeBot.value.id)) return false
  const last = messages.value.at(-1)
  return !last || last.role === 'user' || Boolean(last.content.trim())
})

function scrollChatToBottom(force = false) {
  const applyScroll = () => {
    const el = chatScrollRef.value
    if (!el) return
    if (!force) {
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight
      if (distanceFromBottom > 160) return
    }
    el.scrollTop = el.scrollHeight
  }
  nextTick(() => {
    applyScroll()
    if (typeof requestAnimationFrame !== 'undefined') {
      requestAnimationFrame(() => {
        applyScroll()
      })
    }
  })
}

watch(
  () => activeBotId.value,
  (id) => {
    if (id) connectBotSocket(id)
    scrollChatToBottom(true)
  },
  { immediate: true },
)

watch(
  () => [
    activeBotId.value,
    activeBotId.value ? isBotHistoryLoading(activeBotId.value) : false,
    activeBotId.value ? isBotStreaming(activeBotId.value) : false,
    messages.value.length,
  ],
  () => {
    scrollChatToBottom(true)
  },
  { immediate: true, flush: 'post' },
)

watch(
  () => messages.value.at(-1)?.content.length ?? 0,
  () => {
    if (activeBotId.value && isBotStreaming(activeBotId.value)) {
      scrollChatToBottom(false)
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <AppShell :collapsed="true" :flush-main="true">
    <div class="bots-workspace">
      <!-- 264px Bot list -->
      <aside class="bot-list-pane" :aria-label="t('bots.listLabel')">
        <header class="bot-list-head">
          <h1>{{ t('bots.title') }}</h1>
          <RouterLink
            to="/bots/new"
            class="bot-add-btn"
            :title="t('bots.createLabel')"
            :aria-label="t('bots.createLabel')"
          >
            <CirclePlus :size="18" color="currentColor" trigger="parent" />
          </RouterLink>
        </header>

        <div class="bot-search-wrap">
          <input v-model="botSearch" type="search" :placeholder="t('bots.searchPlaceholder')" />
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
      <section v-if="activeBot" class="bot-chat-pane" :aria-label="t('bots.chatLabel')">
        <header class="chat-header">
          <div class="chat-header-bot">
            <BotAvatar :seed="activeBot.avatarSeed" :size="34" />
            <div>
              <div class="chat-header-name">{{ activeBot.name }}</div>
              <div class="chat-header-sub">
                @{{ activeBot.handle }} ·
                {{
                  activeBot.visibility === 'public'
                    ? t('bots.visibilityPublic')
                    : t('bots.visibilityPrivate')
                }}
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
            <Settings :size="17" color="currentColor" trigger="parent" />
            <span>{{ t('bots.settings') }}</span>
          </button>
        </header>

        <div ref="chatScrollRef" class="chat-messages">
          <ChatHistorySkeleton v-if="isBotHistoryLoading(activeBot.id)" />

          <div
            v-else-if="messages.length === 0 && !isBotStreaming(activeBot.id)"
            class="chat-empty"
          >
            <BotAvatar :seed="activeBot.avatarSeed" :size="52" />
            <p>{{ t('bots.emptyChat') }}</p>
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
                <div v-if="msg.role === 'user'" class="user-msg-stack">
                  <component
                    :is="parseUserMessage(msg.content).refPostId ? RouterLink : 'div'"
                    v-if="parseUserMessage(msg.content).refLabel"
                    :to="
                      parseUserMessage(msg.content).refPostId
                        ? `/posts/${parseUserMessage(msg.content).refPostId}`
                        : undefined
                    "
                    class="user-ref-chip"
                  >
                    <span class="user-ref-label">{{ parseUserMessage(msg.content).refLabel }}</span>
                    <span v-if="parseUserMessage(msg.content).refSummary" class="user-ref-summary">
                      {{ parseUserMessage(msg.content).refSummary }}
                    </span>
                  </component>
                  <div
                    class="chat-bubble is-markdown"
                    @contextmenu.prevent="handleBubbleContextMenu($event, msg)"
                    @touchstart.passive="handleBubbleTouchStart($event, msg)"
                    @touchmove.passive="handleBubbleTouchMove"
                    @touchend="cancelLongPress"
                    @touchcancel="cancelLongPress"
                  >
                    <ChatMarkdownContent
                      :content="parseUserMessage(msg.content).body"
                      :custom-id="msg.id"
                    />
                  </div>
                </div>
                <BotThinkingRow v-else-if="!msg.content.trim() && isBotStreaming(activeBot.id)" />
                <div
                  v-else-if="msg.content.trim()"
                  class="chat-bubble is-markdown"
                  @contextmenu.prevent="handleBubbleContextMenu($event, msg)"
                  @touchstart.passive="handleBubbleTouchStart($event, msg)"
                  @touchmove.passive="handleBubbleTouchMove"
                  @touchend="cancelLongPress"
                  @touchcancel="cancelLongPress"
                >
                  <ChatMarkdownContent
                    :content="msg.content"
                    :custom-id="msg.id"
                    :streaming="isBotStreaming(activeBot.id) && idx === messages.length - 1"
                  />
                </div>
              </div>
            </div>

            <div v-if="showTrailingThinking" class="chat-bubble-row is-bot">
              <BotThinkingRow />
            </div>
          </template>
        </div>

        <MessageContextMenu
          :open="msgMenu.open"
          :x="msgMenu.x"
          :y="msgMenu.y"
          @copy="handleCopyMessage"
          @quote="handleQuoteMessage"
          @close="msgMenu.open = false"
        />

        <div class="chat-composer-wrap">
          <AgoraRichComposer
            ref="composerRef"
            :draft-key="activeBot ? `agora:draft:bot:${activeBot.id}` : ''"
            :placeholder="t('bots.composerPlaceholder')"
            :mention-options="postMentionOptions"
            :slash-options="slashOptions"
            :quoted-message="quotedMessage"
            :streaming="activeBot ? isBotStreaming(activeBot.id) : false"
            @clear-quote="quotedMessage = null"
            @submit="handleSend"
            @stop="activeBot && stopBotGeneration(activeBot.id)"
          >
            <template #toolbar-left>
              <div class="composer-model-picker">
                <Selector
                  :model-value="selectedBotModelValue"
                  :options="modelOptions"
                  size="sm"
                  variant="ghost"
                  searchable
                  presentation="adaptive"
                  :search-placeholder="t('settings.searchModelsPlaceholder')"
                  @update:model-value="handleBotModelChange"
                />
              </div>
            </template>
          </AgoraRichComposer>
        </div>
      </section>

      <section v-else class="bot-chat-empty-pane">
        <h2>{{ t('bots.noBotsTitle') }}</h2>
        <p>{{ t('bots.noBotsDesc') }}</p>
        <RouterLink to="/bots/new" class="create-cta">{{ t('bots.createLabel') }}</RouterLink>
      </section>

      <!-- 312px Right push-in settings & schedules drawer -->
      <aside
        v-if="activeBot"
        class="bot-profile-pane"
        :class="{ 'is-open': showProfileDrawer }"
        :aria-label="t('bots.profileLabel')"
      >
        <div class="bot-profile-inner">
          <div class="profile-hero">
            <button
              type="button"
              class="profile-close-btn"
              :aria-label="t('bots.closeProfile')"
              @click="showProfileDrawer = false"
            >
              <CircleX :size="18" color="currentColor" trigger="parent" />
            </button>
            <BotAvatar :seed="activeBot.avatarSeed" :size="64" />
            <h2>{{ activeBot.name }}</h2>
            <span class="profile-handle">@{{ activeBot.handle }}</span>
            <span class="profile-visibility">
              {{
                activeBot.visibility === 'public'
                  ? t('bots.visibilityPublicFull')
                  : t('bots.visibilityPrivate')
              }}
            </span>
            <p class="profile-summary">{{ activeBot.roleSummary }}</p>
          </div>

          <section class="profile-section">
            <h3 class="profile-section-title">{{ t('bots.schedulesTitle') }}</h3>

            <div v-if="schedules.length === 0" class="schedule-empty">
              {{ t('bots.schedulesEmpty') }}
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
                    {{ sch.status === 'active' ? t('bots.pause') : t('bots.resume') }}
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
                  <span>
                    {{ sch.status === 'active' ? t('bots.statusActive') : t('bots.statusPaused') }}
                  </span>
                </div>
                <p v-if="sch.lastSummary" class="schedule-summary">{{ sch.lastSummary }}</p>
              </div>
            </div>
          </section>

          <section class="profile-section">
            <h3 class="profile-section-title">{{ t('bots.recentPostsTitle') }}</h3>
            <div v-if="recentPosts.length === 0" class="schedule-empty">
              {{ t('bots.recentPostsEmpty') }}
            </div>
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
  width: 32px;
  height: 32px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  display: grid;
  place-items: center;
  text-decoration: none;
  transition: background-color 140ms ease;
}

.bot-add-btn:hover {
  background: var(--agora-overlay-hover);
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

.user-msg-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-end;
  gap: 4px;
  max-width: 90%;
}

.user-msg-stack .chat-bubble {
  max-width: 100%;
}

.user-ref-chip {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: min(100%, 360px);
  padding: 3px 10px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-secondary);
  font-size: 12px;
  line-height: 1.4;
  text-decoration: none;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.user-ref-label {
  font-weight: 500;
  flex-shrink: 0;
}

.user-ref-summary {
  overflow: hidden;
  text-overflow: ellipsis;
  color: var(--agora-text-muted);
}

.chat-bubble-row.is-bot {
  justify-content: flex-start;
}

.chat-bubble {
  width: max-content;
  max-width: 90%;
  padding: 11px 16px;
  border-radius: 16px;
  font-size: 14.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: normal;
}

.chat-bubble:has(h1, h2, h3, h4, h5, h6, ul, ol, pre, blockquote) {
  padding: 14px 18px;
}

.chat-bubble:has(.code-block-container) {
  width: 100%;
}

.chat-bubble-row.is-user .chat-bubble {
  background: light-dark(hsl(24 20% 91%), hsl(24 9% 21%));
  color: light-dark(hsl(0 0% 9%), hsl(0 0% 93%));
}

.chat-loading-orb {
  display: inline-flex;
  align-items: center;
  min-height: 22px;
}

.chat-bubble-row.is-bot .chat-bubble {
  background: light-dark(hsl(0 0% 93%), hsl(0 0% 18%));
  color: light-dark(hsl(0 0% 9%), hsl(0 0% 93%));
}

.chat-composer-wrap {
  flex-shrink: 0;
}

.composer-model-picker {
  max-width: 240px;
}

.bot-chat-empty-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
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
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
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

.profile-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.profile-link-btn {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
  padding: 0;
}

.profile-link-btn:hover {
  color: var(--astryx-color-text-primary);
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
