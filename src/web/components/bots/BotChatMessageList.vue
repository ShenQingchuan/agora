<script setup lang="ts">
import { MoreHorizontal } from 'kubai-icons-vue/duotone'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { BackgroundTaskDTO } from '../../../core/actor/protocol'
import type { BotListItemDTO } from '../../../core/db/types'
import type { BotHistoryMeta } from '../../composables/useBotSocket'
import { pushToast } from '../../composables/useToast'
import type { BotChatMessage } from '../../utils/format'
import type { ComposerQuotedMessage } from '../AgoraRichComposer.vue'
import BotAvatar from '../BotAvatar.vue'
import BotThinkingRow from '../BotThinkingRow.vue'
import MessageImageGallery from '../chat/MessageImageGallery.vue'
import ChatHistorySkeleton from '../ChatHistorySkeleton.vue'
import ChatMarkdownContent from '../ChatMarkdownContent.vue'
import MessageContextMenu from '../MessageContextMenu.vue'
import BackgroundTaskRow from './BackgroundTaskRow.vue'
import { buildChatTimeline, formatTimeStamp, parseUserMessage } from './botMessageRef'

const props = defineProps<{
  bot: BotListItemDTO
  messages: BotChatMessage[]
  tasksById?: Record<string, BackgroundTaskDTO>
  loading: boolean
  streaming: boolean
  historyMeta?: BotHistoryMeta
}>()

const emit = defineEmits<{
  quote: [quoted: ComposerQuotedMessage]
  'load-more': []
  'open-task': [taskId: string]
}>()

const { t } = useI18n()
const chatScrollRef = ref<HTMLElement | null>(null)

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
  if (!msg) return
  const content = msg.role === 'user' ? parseUserMessage(msg.content).body : msg.content
  emit('quote', {
    id: msg.id,
    role: msg.role,
    author: msg.role === 'user' ? t('bots.me') : props.bot.name,
    content,
  })
}

const timelineData = computed(() => buildChatTimeline(props.messages, props.streaming))
const showFoldedPill = computed(
  () => Boolean(props.historyMeta?.hasMore) && (props.historyMeta?.foldedOlderCount ?? 0) > 0,
)
const showEarlierPill = computed(
  () => Boolean(props.historyMeta?.hasMore) && (props.historyMeta?.foldedOlderCount ?? 0) === 0,
)
const foldedCountLabel = computed(() => {
  const count = props.historyMeta?.foldedOlderCount ?? 0
  return props.historyMeta?.foldedOlderHasMore ? `${count}+` : String(count)
})

let pendingScrollAnchor: { scrollHeight: number; scrollTop: number } | null = null

function handleLoadMoreClick() {
  if (props.historyMeta?.loadingMore) return
  const el = chatScrollRef.value
  if (el) {
    pendingScrollAnchor = {
      scrollHeight: el.scrollHeight,
      scrollTop: el.scrollTop,
    }
  }
  emit('load-more')
}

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
  () => [props.bot.id, props.loading] as const,
  () => {
    pendingScrollAnchor = null
    scrollChatToBottom(true)
  },
  { immediate: true, flush: 'post' },
)

watch(
  () =>
    [props.messages.length, props.messages[0]?.id ?? '', props.messages.at(-1)?.id ?? ''] as const,
  ([newLen, newFirst, newLast], oldVal) => {
    const [oldLen = 0, oldFirst = '', oldLast = ''] = oldVal ?? []
    const isPrepend =
      pendingScrollAnchor !== null &&
      newLen > oldLen &&
      newFirst !== oldFirst &&
      (oldLen === 0 || newLast === oldLast)

    if (isPrepend && pendingScrollAnchor) {
      const anchor = pendingScrollAnchor
      pendingScrollAnchor = null
      nextTick(() => {
        const el = chatScrollRef.value
        if (!el) return
        el.scrollTop = anchor.scrollTop + (el.scrollHeight - anchor.scrollHeight)
      })
      return
    }

    pendingScrollAnchor = null
    scrollChatToBottom(true)
  },
  { flush: 'post' },
)

watch(
  () => props.streaming,
  (isStreaming) => {
    if (isStreaming) {
      scrollChatToBottom(true)
    }
  },
  { flush: 'post' },
)

watch(
  () => props.messages.at(-1)?.content.length ?? 0,
  () => {
    if (props.streaming) {
      scrollChatToBottom(false)
    }
  },
  { flush: 'post' },
)
</script>

<template>
  <div ref="chatScrollRef" class="chat-messages">
    <ChatHistorySkeleton v-if="loading" />

    <div
      v-else-if="messages.length === 0 && !streaming && !historyMeta?.hasMore"
      class="chat-empty"
    >
      <BotAvatar :seed="bot.avatarSeed" :size="52" />
      <p>{{ t('bots.emptyChat') }}</p>
    </div>

    <template v-else>
      <div v-if="showFoldedPill || showEarlierPill" class="chat-history-gate">
        <button
          type="button"
          class="chat-history-pill"
          :disabled="historyMeta?.loadingMore"
          @click="handleLoadMoreClick"
        >
          <svg
            v-if="showFoldedPill"
            class="chat-history-icon"
            viewBox="0 0 16 16"
            fill="none"
            aria-hidden="true"
          >
            <path
              d="M4.5 7.5 8 4l3.5 3.5M4.5 11.5 8 8l3.5 3.5"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
          <MoreHorizontal
            v-else
            class="chat-history-icon"
            :size="15"
            color="currentColor"
            trigger="none"
          />
          <span>
            {{
              historyMeta?.loadingMore
                ? t('bots.loadingEarlier')
                : showFoldedPill
                  ? t('bots.foldedOlder', { count: foldedCountLabel })
                  : t('bots.earlierMessages')
            }}
          </span>
        </button>
      </div>

      <div v-for="(item, idx) in timelineData.items" :key="item.key" class="chat-entry">
        <div
          v-if="
            idx === 0 ||
            item.createdAt - (timelineData.items[idx - 1]?.createdAt ?? 0) > 15 * 60_000
          "
          class="chat-time-divider"
        >
          {{ formatTimeStamp(item.createdAt) }}
        </div>

        <div v-if="item.kind === 'user'" class="chat-bubble-row is-user">
          <div class="user-msg-stack">
            <component
              :is="parseUserMessage(item.message.content).refPostId ? RouterLink : 'div'"
              v-if="parseUserMessage(item.message.content).refLabel"
              :to="
                parseUserMessage(item.message.content).refPostId
                  ? `/posts/${parseUserMessage(item.message.content).refPostId}`
                  : undefined
              "
              class="user-ref-chip"
            >
              <span class="user-ref-label">
                {{ parseUserMessage(item.message.content).refLabel }}
              </span>
              <span
                v-if="parseUserMessage(item.message.content).refSummary"
                class="user-ref-summary"
              >
                {{ parseUserMessage(item.message.content).refSummary }}
              </span>
            </component>
            <div
              class="chat-bubble is-markdown"
              :class="{
                'is-image-only':
                  !parseUserMessage(item.message.content).body.trim() &&
                  item.message.images?.length,
              }"
              @contextmenu.prevent="handleBubbleContextMenu($event, item.message)"
              @touchstart.passive="handleBubbleTouchStart($event, item.message)"
              @touchmove.passive="handleBubbleTouchMove"
              @touchend="cancelLongPress"
              @touchcancel="cancelLongPress"
            >
              <MessageImageGallery
                v-if="item.message.images && item.message.images.length > 0"
                :images="item.message.images"
                :has-text="Boolean(parseUserMessage(item.message.content).body.trim())"
              />
              <ChatMarkdownContent
                v-if="parseUserMessage(item.message.content).body.trim()"
                :content="parseUserMessage(item.message.content).body"
                :custom-id="item.message.id"
              />
            </div>
          </div>
        </div>

        <div v-else-if="item.kind === 'task'" class="chat-bubble-row is-bot">
          <BackgroundTaskRow
            :task="tasksById?.[item.taskId]"
            :fallback-title="item.message.content"
            @open="emit('open-task', item.taskId)"
          />
        </div>

        <div v-else class="chat-bubble-row is-bot">
          <div
            class="chat-bubble is-markdown"
            :class="{
              'is-image-only': !item.message.content.trim() && item.message.images?.length,
            }"
            @contextmenu.prevent="handleBubbleContextMenu($event, item.message)"
            @touchstart.passive="handleBubbleTouchStart($event, item.message)"
            @touchmove.passive="handleBubbleTouchMove"
            @touchend="cancelLongPress"
            @touchcancel="cancelLongPress"
          >
            <MessageImageGallery
              v-if="item.message.images && item.message.images.length > 0"
              :images="item.message.images"
              :has-text="Boolean(item.message.content.trim())"
            />
            <ChatMarkdownContent
              v-if="item.message.content.trim()"
              :content="item.message.content"
              :custom-id="item.message.id"
              :streaming="streaming && item.isLastBot"
            />
          </div>
        </div>
      </div>

      <div v-if="timelineData.showThinking" class="chat-bubble-row is-bot">
        <BotThinkingRow
          :seed="bot.avatarSeed"
          :phase="timelineData.thinkingPhase"
          :status-text="timelineData.activeMurmurText"
          :step-count="timelineData.liveStepCount"
        />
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
</template>

<style scoped>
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

.chat-history-gate {
  display: flex;
  justify-content: center;
  padding: 2px 0 6px;
}

.chat-history-pill {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  height: 34px;
  padding: 0 14px;
  border: 1px solid transparent;
  border-radius: 10px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease;
}

.chat-history-pill:hover:not(:disabled) {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.chat-history-pill:disabled {
  opacity: 0.65;
  cursor: default;
}

.chat-history-icon {
  width: 15px;
  height: 15px;
  flex-shrink: 0;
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

.bot-msg-stack {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 90%;
}

.bot-msg-stack .chat-bubble {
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

.chat-bubble:has(.code-block-container, .agora-block) {
  width: 100%;
}

.chat-bubble.is-image-only {
  padding: 6px;
}

.chat-bubble-row.is-user .chat-bubble {
  background: light-dark(hsl(24 20% 91%), hsl(24 9% 21%));
  color: light-dark(hsl(0 0% 9%), hsl(0 0% 93%));
}

.chat-bubble-row.is-bot .chat-bubble {
  background: light-dark(hsl(0 0% 93%), hsl(0 0% 18%));
  color: light-dark(hsl(0 0% 9%), hsl(0 0% 93%));
}
</style>
