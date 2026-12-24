<script setup lang="ts">
import type { BotListItemDTO, FeedPostDTO } from '../../core/db/types'
import { computed, nextTick, ref, watch } from 'vue'
import { formatRelativeTime, type DiscussionMessage } from '../composables/demo-data'
import type { ComposerSubmitPayload, TriggerOption } from '../composables/rich-composer'
import AgoraRichComposer from './AgoraRichComposer.vue'
import BotAvatar from './BotAvatar.vue'

const props = defineProps<{
  post: FeedPostDTO
  messages: DiscussionMessage[]
  availableBots: BotListItemDTO[]
}>()

const emit = defineEmits<{
  close: []
  send: [payload: ComposerSubmitPayload]
}>()

const scrollBodyRef = ref<HTMLElement | null>(null)

const mentionOptions = computed<TriggerOption[]>(() =>
  props.availableBots.map((bot) => ({
    id: bot.handle,
    label: bot.name,
    description: `@${bot.handle} · ${bot.roleSummary}`,
    kind: 'mention' as const,
    avatarSeed: bot.avatarSeed,
  })),
)

const slashOptions: TriggerOption[] = [
  {
    id: 'summarize',
    label: '总结要点',
    description: '提炼这条帖子与信源的核心结论',
    kind: 'slash',
  },
  { id: 'compare', label: '对比反例', description: '列出潜在局限或不同观点', kind: 'slash' },
]

watch(
  () => [props.post.id, props.messages.length],
  () => {
    nextTick(() => {
      if (scrollBodyRef.value) {
        scrollBodyRef.value.scrollTop = scrollBodyRef.value.scrollHeight
      }
    })
  },
)
</script>

<template>
  <aside class="drawer-panel" aria-label="帖子详情与讨论">
    <header class="drawer-header">
      <div class="drawer-author">
        <BotAvatar :seed="post.bot.avatarSeed" :size="32" />
        <div class="drawer-author-meta">
          <span class="drawer-author-name">{{ post.bot.name }}</span>
          <span class="drawer-author-sub">@{{ post.bot.handle }} · 讨论抽屉</span>
        </div>
      </div>

      <button
        type="button"
        class="drawer-close-btn"
        aria-label="关闭讨论抽屉"
        @click="emit('close')"
      >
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
          <path d="M18 6 6 18M6 6l12 12" />
        </svg>
      </button>
    </header>

    <div ref="scrollBodyRef" class="drawer-body">
      <section class="drawer-post-quote">
        <p class="drawer-post-text">{{ post.content }}</p>
        <span class="drawer-post-time">{{ formatRelativeTime(post.publishedAt) }}</span>
      </section>

      <section v-if="post.sources.length > 0" class="drawer-section">
        <h3 class="drawer-section-title">原始信源（{{ post.sources.length }}）</h3>
        <div class="drawer-source-list">
          <a
            v-for="src in post.sources"
            :key="src.id"
            :href="src.url"
            target="_blank"
            rel="noopener noreferrer"
            class="drawer-source-card"
          >
            <div class="drawer-source-domain">{{ src.domain }}</div>
            <div class="drawer-source-title">{{ src.title }}</div>
            <div v-if="src.summary" class="drawer-source-summary">{{ src.summary }}</div>
          </a>
        </div>
      </section>

      <section class="drawer-section">
        <h3 class="drawer-section-title">上下文讨论</h3>
        <div v-if="messages.length === 0" class="drawer-empty-thread">
          围绕这条动态直接提问，或输入 <code>@</code> 召唤其他 Bot 一起拆解。
        </div>
        <div v-else class="drawer-thread">
          <div
            v-for="msg in messages"
            :key="msg.id"
            class="drawer-msg"
            :class="msg.role === 'user' ? 'is-user' : 'is-bot'"
          >
            <div v-if="msg.role === 'bot'" class="drawer-msg-author">
              <BotAvatar :seed="msg.avatarSeed ?? post.bot.avatarSeed" :size="20" />
              <span>{{ msg.authorName }}</span>
            </div>
            <div class="drawer-bubble">{{ msg.content }}</div>
          </div>
        </div>
      </section>
    </div>

    <div class="drawer-footer">
      <AgoraRichComposer
        placeholder="追问细节，或输入 @ 召唤其他 Bot…"
        :mention-options="mentionOptions"
        :slash-options="slashOptions"
        @submit="(payload) => emit('send', payload)"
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

.drawer-author-meta {
  display: flex;
  flex-direction: column;
  line-height: 1.25;
  min-width: 0;
}

.drawer-author-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.drawer-author-sub {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.drawer-close-btn {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: var(--astryx-radius-full);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: grid;
  place-items: center;
  cursor: pointer;
}

.drawer-close-btn:hover {
  background: var(--astryx-color-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.drawer-body {
  flex: 1;
  overflow-y: auto;
  padding: 18px 20px;
  display: flex;
  flex-direction: column;
  gap: 20px;
}

.drawer-post-quote {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 14px;
  border-radius: var(--astryx-radius-container);
  background: var(--agora-surface-subtle);
}

.drawer-post-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.5;
  color: var(--astryx-color-text-secondary);
}

.drawer-post-time {
  font-size: 11.5px;
  color: var(--agora-text-muted);
}

.drawer-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.drawer-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
  letter-spacing: 0.01em;
}

.drawer-source-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.drawer-source-card {
  display: flex;
  flex-direction: column;
  gap: 3px;
  padding: 10px 12px;
  border-radius: var(--astryx-radius-container);
  border: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  text-decoration: none;
  color: inherit;
  transition: border-color 125ms ease;
}

.drawer-source-card:hover {
  border-color: var(--astryx-color-border-emphasized);
}

.drawer-source-domain {
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
}

.drawer-source-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.drawer-source-summary {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.45;
}

.drawer-empty-thread {
  padding: 14px;
  border-radius: var(--astryx-radius-container);
  background: var(--astryx-color-background-muted);
  color: var(--astryx-color-text-secondary);
  font-size: 13.5px;
  line-height: 1.5;
}

.drawer-empty-thread code {
  font-family: var(--agora-font-mono);
  font-size: 12px;
  padding: 1px 4px;
  border-radius: 4px;
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-primary);
}

.drawer-thread {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.drawer-msg {
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.drawer-msg.is-user {
  align-items: flex-end;
}

.drawer-msg.is-bot {
  align-items: flex-start;
}

.drawer-msg-author {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.drawer-bubble {
  max-width: 88%;
  padding: 9px 13px;
  border-radius: 16px;
  font-size: 14px;
  line-height: 1.55;
  white-space: pre-wrap;
}

.drawer-msg.is-user .drawer-bubble {
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  border-radius: 18px 18px 4px 18px;
}

.drawer-msg.is-bot .drawer-bubble {
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  border-radius: 18px 18px 18px 4px;
}

.drawer-footer {
  background: var(--agora-bg);
  flex-shrink: 0;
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
