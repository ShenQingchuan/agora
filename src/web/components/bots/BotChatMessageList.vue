<script setup lang="ts">
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { BotListItemDTO } from '../../../core/db/types'
import { pushToast } from '../../composables/useToast'
import type { BotChatMessage } from '../../utils/format'
import type { ComposerQuotedMessage } from '../AgoraRichComposer.vue'
import BotAvatar from '../BotAvatar.vue'
import BotThinkingRow from '../BotThinkingRow.vue'
import ChatHistorySkeleton from '../ChatHistorySkeleton.vue'
import ChatMarkdownContent from '../ChatMarkdownContent.vue'
import MessageContextMenu from '../MessageContextMenu.vue'
import BotProgressFold from './BotProgressFold.vue'
import { buildChatTimeline, formatTimeStamp, parseUserMessage } from './botMessageRef'

const props = defineProps<{
  bot: BotListItemDTO
  messages: BotChatMessage[]
  loading: boolean
  streaming: boolean
}>()

const emit = defineEmits<{
  quote: [quoted: ComposerQuotedMessage]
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
  () => [props.bot.id, props.loading, props.streaming, props.messages.length],
  () => {
    scrollChatToBottom(true)
  },
  { immediate: true, flush: 'post' },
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

    <div v-else-if="messages.length === 0 && !streaming" class="chat-empty">
      <BotAvatar :seed="bot.avatarSeed" :size="52" />
      <p>{{ t('bots.emptyChat') }}</p>
    </div>

    <template v-else>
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
              @contextmenu.prevent="handleBubbleContextMenu($event, item.message)"
              @touchstart.passive="handleBubbleTouchStart($event, item.message)"
              @touchmove.passive="handleBubbleTouchMove"
              @touchend="cancelLongPress"
              @touchcancel="cancelLongPress"
            >
              <ChatMarkdownContent
                :content="parseUserMessage(item.message.content).body"
                :custom-id="item.message.id"
              />
            </div>
          </div>
        </div>

        <div v-else-if="item.kind === 'murmurs'" class="chat-bubble-row is-bot">
          <BotProgressFold :steps="item.murmurs" />
        </div>

        <div v-else class="chat-bubble-row is-bot">
          <div class="bot-msg-stack">
            <BotProgressFold v-if="item.murmurs.length > 0" :steps="item.murmurs" />
            <div
              class="chat-bubble is-markdown"
              @contextmenu.prevent="handleBubbleContextMenu($event, item.message)"
              @touchstart.passive="handleBubbleTouchStart($event, item.message)"
              @touchmove.passive="handleBubbleTouchMove"
              @touchend="cancelLongPress"
              @touchcancel="cancelLongPress"
            >
              <ChatMarkdownContent
                :content="item.message.content"
                :custom-id="item.message.id"
                :streaming="streaming && item.isLastBot"
              />
            </div>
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

.chat-bubble:has(.code-block-container) {
  width: 100%;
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
