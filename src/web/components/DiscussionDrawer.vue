<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { CircleX, ExternalLink } from 'kubai-icons-vue/duotone'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import {
  extractPostSummary,
  formatRelativeTime,
  stripMarkdown,
  type BotChatMessage,
} from '../utils/format'
import type { ComposerSubmitPayload, TriggerOption } from '../composables/rich-composer'
import { useBotDetailQuery } from '../composables/useAgoraData'
import AgoraRichComposer, { type ComposerQuotedMessage } from './AgoraRichComposer.vue'
import BotAvatar from './BotAvatar.vue'
import BotThinkingRow from './BotThinkingRow.vue'
import ChatMarkdownContent from './ChatMarkdownContent.vue'
import MessageContextMenu from './MessageContextMenu.vue'
import { pushToast } from '../composables/useToast'

const props = defineProps<{
  post: FeedPostDTO
  messages: BotChatMessage[]
}>()

const emit = defineEmits<{
  close: []
  send: [payload: ComposerSubmitPayload]
}>()

const { t } = useI18n()
const scrollBodyRef = ref<HTMLElement | null>(null)
const composerRef = ref<InstanceType<typeof AgoraRichComposer> | null>(null)
const quoteAttached = ref(true)
const quotedMessage = ref<ComposerQuotedMessage | null>(null)

const msgMenu = ref<{
  open: boolean
  x: number
  y: number
  message: BotChatMessage | null
}>({
  open: false,
  x: 0,
  y: 0,
  message: null,
})

let longPressTimer: ReturnType<typeof setTimeout> | null = null
let touchStartX = 0
let touchStartY = 0

function handleBubbleContextMenu(e: MouseEvent, message: BotChatMessage) {
  msgMenu.value = { open: true, x: e.clientX, y: e.clientY, message }
}

function handleBubbleTouchStart(e: TouchEvent, message: BotChatMessage) {
  const touch = e.touches[0]
  if (!touch) return
  touchStartX = touch.clientX
  touchStartY = touch.clientY
  cancelLongPress()
  longPressTimer = setTimeout(() => {
    msgMenu.value = { open: true, x: touch.clientX, y: touch.clientY, message }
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
  const text = msgMenu.value.message?.content
  msgMenu.value.open = false
  if (!text) return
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
  if (!msg) return
  quotedMessage.value = {
    id: msg.id,
    role: msg.role,
    author: msg.role === 'user' ? t('bots.me') : props.post.bot.name,
    content: msg.content,
  }
  nextTick(() => composerRef.value?.focus())
}

function handleComposerSubmit(payload: ComposerSubmitPayload) {
  if (!payload.text) return
  let outgoing = payload.text
  if (quotedMessage.value) {
    const snippet = stripMarkdown(quotedMessage.value.content).slice(0, 140)
    const label = t('bots.quoting', { author: quotedMessage.value.author })
    quotedMessage.value = null
    outgoing = `> **${label}**：${snippet}\n\n${outgoing}`
  } else if (quoteAttached.value) {
    const label = t('drawer.quoteLabel', { time: formatRelativeTime(props.post.publishedAt) })
    const snippet = extractPostSummary(props.post.content, 90)
    quoteAttached.value = false
    outgoing = `> **${label}**：${snippet}\n\n${outgoing}`
  }
  emit('send', { ...payload, text: outgoing })
}

const primarySource = computed(() => props.post.sources[0] ?? null)
const postSummary = computed(() => extractPostSummary(props.post.content, 96))

const { data: botDetail } = useBotDetailQuery(computed(() => props.post.bot.id))

const mentionOptions = computed<TriggerOption[]>(() =>
  (botDetail.value?.recentPosts ?? []).slice(0, 12).map((p) => ({
    id: p.id,
    label: extractPostSummary(p.content, 36),
    description: formatRelativeTime(p.publishedAt),
    kind: 'mention',
  })),
)

const slashOptions = computed<TriggerOption[]>(() => [
  {
    id: 'compact',
    label: 'compact',
    description: t('composer.slashCompactDesc'),
    kind: 'slash',
  },
])

function formatTimeStamp(ts: number): string {
  const date = new Date(ts)
  return `${String(date.getHours()).padStart(2, '0')}:${String(date.getMinutes()).padStart(2, '0')}`
}

watch(
  () => props.post.id,
  () => {
    quoteAttached.value = true
  },
)

watch(
  () => [props.post.id, props.messages.length],
  () => {
    nextTick(() => {
      if (scrollBodyRef.value) {
        scrollBodyRef.value.scrollTop = scrollBodyRef.value.scrollHeight
      }
    })
  },
  { immediate: true },
)
</script>

<template>
  <aside class="drawer-panel" :aria-label="t('drawer.ariaLabel')">
    <header class="drawer-header">
      <div class="drawer-author">
        <BotAvatar :seed="post.bot.avatarSeed" :size="28" />
        <span class="drawer-author-name">{{ post.bot.name }}</span>
        <span class="drawer-author-handle">@{{ post.bot.handle }}</span>
      </div>

      <button
        type="button"
        class="drawer-close-btn"
        :aria-label="t('drawer.closeLabel')"
        @click="emit('close')"
      >
        <CircleX :size="18" color="currentColor" trigger="parent" />
      </button>
    </header>

    <div ref="scrollBodyRef" class="drawer-body">
      <div v-if="messages.length === 0" class="drawer-empty">
        <BotAvatar :seed="post.bot.avatarSeed" :size="48" />
        <p>{{ t('drawer.emptyPrompt', { name: post.bot.name }) }}</p>
      </div>

      <template v-else>
        <div v-for="(msg, idx) in messages" :key="msg.id" class="drawer-entry">
          <div
            v-if="idx === 0 || msg.createdAt - (messages[idx - 1]?.createdAt ?? 0) > 15 * 60_000"
            class="drawer-time-sep"
          >
            {{ formatTimeStamp(msg.createdAt) }}
          </div>

          <div class="drawer-msg" :class="msg.role === 'user' ? 'is-user' : 'is-bot'">
            <div
              v-if="msg.role === 'user'"
              class="drawer-bubble is-markdown"
              @contextmenu.prevent="handleBubbleContextMenu($event, msg)"
              @touchstart.passive="handleBubbleTouchStart($event, msg)"
              @touchmove.passive="handleBubbleTouchMove"
              @touchend="cancelLongPress"
              @touchcancel="cancelLongPress"
            >
              <ChatMarkdownContent :content="msg.content" :custom-id="msg.id" />
            </div>
            <BotThinkingRow v-else-if="!msg.content.trim()" />
            <div
              v-else
              class="drawer-bubble is-markdown"
              @contextmenu.prevent="handleBubbleContextMenu($event, msg)"
              @touchstart.passive="handleBubbleTouchStart($event, msg)"
              @touchmove.passive="handleBubbleTouchMove"
              @touchend="cancelLongPress"
              @touchcancel="cancelLongPress"
            >
              <ChatMarkdownContent :content="msg.content" :custom-id="msg.id" />
            </div>
          </div>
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

    <div class="drawer-footer">
      <div v-if="quoteAttached" class="drawer-quote-dock">
        <div class="drawer-quote-card">
          <div class="drawer-quote-head">
            <span class="drawer-quote-label">
              {{ t('drawer.quoteLabel', { time: formatRelativeTime(post.publishedAt) }) }}
            </span>
            <div class="drawer-quote-actions">
              <a
                v-if="primarySource"
                :href="primarySource.url"
                target="_blank"
                rel="noopener noreferrer"
                class="drawer-quote-link"
                :title="primarySource.title"
              >
                <ExternalLink :size="13" color="currentColor" trigger="parent" />
                <span>{{ primarySource.domain }}</span>
              </a>
              <button
                type="button"
                class="drawer-quote-dismiss"
                :aria-label="t('drawer.dismissQuote')"
                @click="quoteAttached = false"
              >
                ×
              </button>
            </div>
          </div>
          <p class="drawer-quote-text">{{ postSummary }}</p>
        </div>
      </div>

      <AgoraRichComposer
        ref="composerRef"
        :draft-key="`agora:draft:post:${post.id}`"
        :placeholder="t('drawer.placeholder', { name: post.bot.name })"
        :mention-options="mentionOptions"
        :slash-options="slashOptions"
        :quoted-message="quotedMessage"
        @clear-quote="quotedMessage = null"
        @submit="handleComposerSubmit"
      />
    </div>
  </aside>
</template>

<style scoped>
.drawer-panel {
  width: 448px;
  height: 100vh;
  position: sticky;
  top: 0;
  border-left: 1px solid var(--agora-border);
  background: var(--agora-bg);
  display: flex;
  flex-direction: column;
  flex-shrink: 0;
}

.drawer-header {
  height: 52px;
  padding: 0 20px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.drawer-author {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
}

.drawer-author-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.drawer-author-handle {
  font-family: var(--agora-font-mono);
  font-size: 12.5px;
  font-weight: 400;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
}

.drawer-close-btn {
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: var(--astryx-radius-full);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.drawer-close-btn:hover {
  background: var(--astryx-color-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 16px 20px 12px;
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.drawer-empty {
  margin: auto;
  max-width: 280px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 12px;
  color: var(--astryx-color-text-secondary);
  font-size: 13.5px;
  line-height: 1.5;
}

.drawer-empty p {
  margin: 0;
}

.drawer-entry {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.drawer-time-sep {
  align-self: center;
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--agora-text-muted);
  margin: 4px 0 2px;
}

.drawer-msg {
  display: flex;
}

.drawer-msg.is-user {
  justify-content: flex-end;
}

.drawer-msg.is-bot {
  justify-content: flex-start;
}

.drawer-bubble {
  width: max-content;
  max-width: 90%;
  padding: 11px 16px;
  border-radius: 16px;
  font-size: 14.5px;
  line-height: 1.65;
  overflow-wrap: anywhere;
  white-space: normal;
}

.drawer-bubble:has(h1, h2, h3, h4, h5, h6, ul, ol, pre, blockquote) {
  padding: 14px 18px;
}

.drawer-msg.is-user .drawer-bubble {
  background: light-dark(hsl(24 20% 91%), hsl(24 9% 21%));
  color: light-dark(hsl(0 0% 9%), hsl(0 0% 93%));
}

.drawer-msg.is-bot .drawer-bubble {
  background: light-dark(hsl(0 0% 93%), hsl(0 0% 18%));
  color: light-dark(hsl(0 0% 9%), hsl(0 0% 93%));
}

.drawer-footer {
  background: var(--agora-bg);
  flex-shrink: 0;
}

.drawer-quote-dock {
  padding: 8px 16px 0;
}

.drawer-quote-card {
  padding: 10px 12px;
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 5px;
}

.drawer-quote-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.drawer-quote-label {
  font-size: 11.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.drawer-quote-actions {
  display: inline-flex;
  align-items: center;
  gap: 8px;
}

.drawer-quote-link {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
  text-decoration: none;
}

.drawer-quote-link:hover {
  color: var(--astryx-color-text-primary);
}

.drawer-quote-dismiss {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  cursor: pointer;
  padding: 0 2px;
  font-size: 15px;
  line-height: 1;
}

.drawer-quote-dismiss:hover {
  color: var(--astryx-color-text-primary);
}

.drawer-quote-text {
  margin: 0;
  font-size: 12.5px;
  line-height: 1.45;
  color: var(--astryx-color-text-secondary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

@media (max-width: 1023px) {
  .drawer-panel {
    position: fixed;
    top: 0;
    right: 0;
    bottom: 0;
    z-index: 50;
    box-shadow: var(--astryx-shadow-high);
    width: min(448px, calc(100vw - 68px));
  }
}

@media (max-width: 767px) {
  .drawer-panel {
    top: auto;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    height: 82vh;
    border-left: none;
    border-top: 1px solid var(--astryx-color-border);
    border-top-left-radius: 20px;
    border-top-right-radius: 20px;
  }
}
</style>
