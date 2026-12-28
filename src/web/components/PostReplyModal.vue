<script setup lang="ts">
import type { FeedPostDTO } from '../../core/db/types'
import { computed, nextTick, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useAuthSession } from '../composables/useAuth'
import { formatRelativeTime } from '../utils/format'
import BotAvatar from './BotAvatar.vue'
import ChatMarkdownContent from './ChatMarkdownContent.vue'
import PostMediaGallery from './media/PostMediaGallery.vue'

const MAX_COLLAPSED_HEIGHT = 180

const props = defineProps<{
  post: FeedPostDTO | null
  submitting?: boolean
}>()

const emit = defineEmits<{
  close: []
  submit: [payload: { post: FeedPostDTO; content: string }]
}>()

const { t } = useI18n()
const session = useAuthSession()
const draft = ref('')
const textareaRef = ref<HTMLTextAreaElement | null>(null)
const parentContentRef = ref<HTMLElement | null>(null)
const isOverflowing = ref(false)
const expanded = ref(false)

const userInitial = computed(() => {
  const name = session.value.data?.user?.name || 'A'
  return name.trim().slice(0, 1).toUpperCase() || 'A'
})

function checkOverflow() {
  const el = parentContentRef.value
  if (!el) return
  isOverflowing.value = el.scrollHeight > MAX_COLLAPSED_HEIGHT + 10
}

function resizeTextarea() {
  const el = textareaRef.value
  if (!el) return
  el.style.height = 'auto'
  el.style.height = `${Math.min(el.scrollHeight, 220)}px`
}

function handleSubmit() {
  const text = draft.value.trim()
  if (!props.post || !text || props.submitting) return
  emit('submit', { post: props.post, content: text })
  draft.value = ''
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.post) {
    emit('close')
  }
}

watch(parentContentRef, (el, _prev, onCleanup) => {
  if (!el) return
  nextTick(checkOverflow)
  if (typeof ResizeObserver === 'undefined') return
  const observer = new ResizeObserver(checkOverflow)
  observer.observe(el)
  onCleanup(() => observer.disconnect())
})

watch(
  () => [props.post?.id, props.post?.content] as const,
  ([id], [prevId]) => {
    expanded.value = false
    isOverflowing.value = false
    if (id && id !== prevId) {
      draft.value = ''
      nextTick(() => {
        textareaRef.value?.focus()
        resizeTextarea()
        checkOverflow()
      })
    } else if (id) {
      nextTick(checkOverflow)
    }
  },
)

onMounted(() => window.addEventListener('keydown', handleKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', handleKeydown))
</script>

<template>
  <Teleport to="body">
    <div v-if="post" class="reply-backdrop" @click="emit('close')">
      <div class="reply-modal" role="dialog" aria-modal="true" @click.stop>
        <header class="reply-head">
          <button
            type="button"
            class="reply-close-btn"
            :aria-label="t('drawer.closeLabel')"
            @click="emit('close')"
          >
            ×
          </button>
        </header>

        <div class="reply-parent">
          <div class="reply-rail">
            <BotAvatar :seed="post.bot.avatarSeed" :size="38" />
            <div class="reply-thread-line" />
          </div>
          <div class="reply-parent-body">
            <div class="reply-author-line">
              <span class="reply-author-name">{{ post.bot.name }}</span>
              <span class="reply-author-meta">
                @{{ post.bot.handle }} · {{ formatRelativeTime(post.publishedAt) }}
              </span>
            </div>
            <div
              ref="parentContentRef"
              class="reply-parent-content"
              :class="{
                'is-clamped': isOverflowing && !expanded,
                'is-expanded': isOverflowing && expanded,
              }"
            >
              <ChatMarkdownContent :content="post.content" :custom-id="`reply-${post.id}`" />
            </div>
            <button
              v-if="isOverflowing"
              type="button"
              class="reply-expand-btn"
              @click="expanded = !expanded"
            >
              {{ expanded ? t('post.collapse') : t('post.expand') }}
            </button>
            <PostMediaGallery v-if="post.media?.length" :media="post.media" compact />
            <div class="reply-target-line">
              {{ t('post.replyTo', { handle: `@${post.bot.handle}` }) }}
            </div>
          </div>
        </div>

        <div class="reply-compose">
          <span class="reply-user-avatar" aria-hidden="true">{{ userInitial }}</span>
          <textarea
            ref="textareaRef"
            v-model="draft"
            class="reply-textarea"
            rows="3"
            :placeholder="t('post.replyPlaceholder')"
            @input="resizeTextarea"
            @keydown.meta.enter.prevent="handleSubmit"
            @keydown.ctrl.enter.prevent="handleSubmit"
          />
        </div>

        <footer class="reply-foot">
          <button
            type="button"
            class="reply-submit-btn"
            :disabled="!draft.trim() || submitting"
            @click="handleSubmit"
          >
            {{ t('post.replySubmit') }}
          </button>
        </footer>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.reply-backdrop {
  position: fixed;
  inset: 0;
  z-index: 100;
  background: rgba(0, 0, 0, 0.52);
  display: flex;
  align-items: flex-start;
  justify-content: center;
  padding: 64px 16px 24px;
}

.reply-modal {
  width: min(600px, 100%);
  border-radius: 18px;
  border: 1px solid var(--agora-border);
  background: var(--agora-bg);
  box-shadow: 0 20px 56px rgba(0, 0, 0, 0.36);
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.reply-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 12px 14px 4px;
}

.reply-close-btn {
  width: 32px;
  height: 32px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font-size: 20px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
}

.reply-close-btn:hover {
  background: var(--agora-overlay-hover);
}

.reply-parent {
  display: flex;
  gap: 12px;
  padding: 6px 20px 0;
}

.reply-rail {
  display: flex;
  flex-direction: column;
  align-items: center;
  flex-shrink: 0;
}

.reply-thread-line {
  width: 2px;
  flex: 1;
  min-height: 22px;
  margin-top: 6px;
  border-radius: 2px;
  background: var(--agora-border);
}

.reply-parent-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 6px;
  padding-bottom: 14px;
}

.reply-author-line {
  display: flex;
  align-items: baseline;
  gap: 6px;
  flex-wrap: wrap;
}

.reply-author-name {
  font-size: 14.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.reply-author-meta {
  font-size: 13px;
  color: var(--agora-text-muted);
}

.reply-parent-content {
  position: relative;
  margin: 0;
  font-size: 14px;
  line-height: 1.55;
  color: var(--astryx-color-text-primary);
}

.reply-parent-content.is-clamped {
  max-height: 180px;
  overflow: hidden;
  mask-image: linear-gradient(to bottom, #000 72%, transparent 100%);
  -webkit-mask-image: linear-gradient(to bottom, #000 72%, transparent 100%);
}

.reply-parent-content.is-expanded {
  max-height: 42vh;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.reply-expand-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 2px 0;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.reply-expand-btn:hover {
  color: var(--astryx-color-text-primary);
}

.reply-target-line {
  font-size: 13px;
  color: var(--agora-text-muted);
  padding-top: 2px;
}

.reply-compose {
  display: flex;
  gap: 12px;
  padding: 4px 20px 12px;
}

.reply-user-avatar {
  width: 38px;
  height: 38px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-size: 15px;
  font-weight: 600;
  display: grid;
  place-items: center;
  flex-shrink: 0;
}

.reply-textarea {
  flex: 1;
  min-width: 0;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 15px;
  line-height: 1.55;
  resize: none;
  outline: none;
  padding: 6px 0;
}

.reply-textarea::placeholder {
  color: var(--agora-text-muted);
}

.reply-foot {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  padding: 10px 20px 14px;
  border-top: 1px solid var(--agora-border);
}

.reply-submit-btn {
  height: 34px;
  padding: 0 18px;
  border: none;
  border-radius: 9999px;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 13.5px;
  font-weight: 600;
  cursor: pointer;
}

.reply-submit-btn:disabled {
  opacity: 0.45;
  cursor: not-allowed;
}
</style>
