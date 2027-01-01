<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { BackgroundTaskDTO } from '../../../core/actor/protocol'
import { pushToast } from '../../composables/useToast'
import ChatMarkdownContent from '../ChatMarkdownContent.vue'
import SvgSpinner from '../SvgSpinner.vue'
import BackgroundTaskStatusIcon from './BackgroundTaskStatusIcon.vue'
import { formatTimeStamp } from './botMessageRef'

const props = defineProps<{
  open: boolean
  task: BackgroundTaskDTO | null
  switchableTasks?: BackgroundTaskDTO[]
}>()

const emit = defineEmits<{
  close: []
  select: [taskId: string]
  cancel: [taskId: string]
}>()

const { t } = useI18n()

const nowMs = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null

const isActive = computed(() => {
  const s = props.task?.status
  return s === 'queued' || s === 'running' || s === 'sleeping'
})

function syncTimer() {
  if (props.open && isActive.value && !timer) {
    nowMs.value = Date.now()
    timer = setInterval(() => {
      nowMs.value = Date.now()
    }, 1000)
  } else if ((!props.open || !isActive.value) && timer) {
    clearInterval(timer)
    timer = null
  }
}

function handleKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) {
    emit('close')
  }
}

onMounted(() => {
  syncTimer()
  window.addEventListener('keydown', handleKeydown)
})

watch(() => [props.open, isActive.value] as const, syncTimer)

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
  window.removeEventListener('keydown', handleKeydown)
})

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? t('bgTask.durationMinSec', { m, s }) : t('bgTask.durationMin', { m })
}

const statusLabel = computed(() => {
  switch (props.task?.status) {
    case 'running':
      return t('bgTask.statusRunning')
    case 'queued':
      return t('bgTask.statusQueued')
    case 'sleeping':
      return t('bgTask.statusSleeping')
    case 'completed':
      return t('bgTask.statusCompleted')
    case 'failed':
      return t('bgTask.statusFailed')
    case 'cancelled':
      return t('bgTask.statusCancelled')
    default:
      return ''
  }
})

const metaLine = computed(() => {
  const task = props.task
  if (!task) return ''
  const started = formatTimeStamp(task.startedAt ?? task.createdAt)
  const end = isActive.value ? nowMs.value : (task.endedAt ?? task.updatedAt)
  const dur = formatDuration(end - (task.startedAt ?? task.createdAt))
  const durPart = isActive.value
    ? t('bgTask.elapsed', { duration: dur })
    : t('bgTask.took', { duration: dur })
  return `${statusLabel.value} · ${t('bgTask.startedAt', { time: started })} · ${durPart}`
})

async function handleCopyResult() {
  const text = props.task?.resultText?.trim()
  if (!text) return
  try {
    await navigator.clipboard.writeText(text)
    pushToast({ message: t('bgTask.copiedResult'), tone: 'success' })
  } catch {
    // ignore clipboard errors
  }
}

function handleCancel() {
  if (!props.task) return
  emit('cancel', props.task.id)
}
</script>

<template>
  <Teleport to="body">
    <Transition name="bg-modal-fade">
      <div
        v-if="open && task"
        class="bg-modal-backdrop"
        role="presentation"
        @click.self="emit('close')"
      >
        <div class="bg-modal-dialog" role="dialog" aria-modal="true" :aria-label="task.title">
          <div v-if="switchableTasks && switchableTasks.length > 1" class="bg-modal-switcher">
            <button
              v-for="item in switchableTasks"
              :key="item.id"
              type="button"
              class="switch-pill"
              :class="{ active: item.id === task.id }"
              @click="emit('select', item.id)"
            >
              <SvgSpinner
                :name="item.status === 'running' ? 'ring-resize' : 'pulse-ring'"
                :size="13"
              />
              <span class="switch-pill-label">{{ item.title }}</span>
            </button>
          </div>

          <header class="bg-modal-header">
            <div class="bg-modal-head-main">
              <BackgroundTaskStatusIcon class="bg-modal-icon" :status="task.status" :size="19" />

              <div class="bg-modal-title-wrap">
                <h3 class="bg-modal-title">{{ task.title }}</h3>
                <div class="bg-modal-meta">{{ metaLine }}</div>
              </div>
            </div>

            <button
              type="button"
              class="bg-modal-close"
              :aria-label="t('bgTask.close')"
              @click="emit('close')"
            >
              <svg width="16" height="16" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                <path
                  d="M4 4l8 8M12 4l-8 8"
                  stroke="currentColor"
                  stroke-width="1.6"
                  stroke-linecap="round"
                />
              </svg>
            </button>
          </header>

          <div class="bg-modal-body">
            <section class="bg-modal-section">
              <div class="section-label">{{ t('bgTask.goalLabel') }}</div>
              <p class="goal-box">{{ task.prompt }}</p>
            </section>

            <section v-if="task.progress.length > 0" class="bg-modal-section">
              <div class="section-label">{{ t('bgTask.progressLabel') }}</div>
              <ul class="progress-timeline">
                <li v-for="(step, idx) in task.progress" :key="`${step.at}-${idx}`">
                  <span class="step-time">{{ formatTimeStamp(step.at) }}</span>
                  <span class="step-text">{{ step.text }}</span>
                </li>
              </ul>
            </section>

            <section
              v-if="task.status === 'completed' && (task.resultText || task.publishedPosts.length)"
              class="bg-modal-section"
            >
              <div class="section-label">{{ t('bgTask.resultLabel') }}</div>
              <div v-if="task.resultText" class="result-box">
                <ChatMarkdownContent :content="task.resultText" :custom-id="`bg-${task.id}`" />
              </div>
              <div v-if="task.publishedPosts.length > 0" class="published-posts">
                <RouterLink
                  v-for="post in task.publishedPosts"
                  :key="post.postId"
                  :to="`/posts/${post.postId}`"
                  class="post-link-card"
                  @click="emit('close')"
                >
                  <span class="post-link-copy">
                    <span class="post-link-title">{{ post.title }}</span>
                    <span class="post-link-sub">{{ t('bgTask.openPost') }}</span>
                  </span>
                  <svg width="15" height="15" viewBox="0 0 16 16" fill="none" aria-hidden="true">
                    <path
                      d="M6 3.5L10.5 8 6 12.5"
                      stroke="currentColor"
                      stroke-width="1.5"
                      stroke-linecap="round"
                      stroke-linejoin="round"
                    />
                  </svg>
                </RouterLink>
              </div>
            </section>

            <section v-if="task.status === 'failed' && task.errorMessage" class="bg-modal-section">
              <div class="section-label">{{ t('bgTask.errorLabel') }}</div>
              <div class="error-box">{{ task.errorMessage }}</div>
            </section>
          </div>

          <footer class="bg-modal-footer">
            <button v-if="isActive" type="button" class="modal-btn is-danger" @click="handleCancel">
              {{ t('bgTask.stopTask') }}
            </button>
            <button
              v-else-if="task.status === 'completed' && task.resultText"
              type="button"
              class="modal-btn"
              @click="handleCopyResult"
            >
              {{ t('bgTask.copyResult') }}
            </button>
            <button type="button" class="modal-btn is-primary" @click="emit('close')">
              {{ t('bgTask.close') }}
            </button>
          </footer>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.bg-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: light-dark(rgba(15, 15, 18, 0.42), rgba(0, 0, 0, 0.64));
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.bg-modal-dialog {
  width: 100%;
  max-width: 560px;
  max-height: min(76vh, 640px);
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
  border-radius: 16px;
  box-shadow: light-dark(0 24px 60px rgba(0, 0, 0, 0.16), 0 24px 64px rgba(0, 0, 0, 0.56));
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.bg-modal-switcher {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 12px 18px 0;
  overflow-x: auto;
  flex-shrink: 0;
}

.switch-pill {
  border: 1px solid var(--agora-border);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 4px 10px;
  border-radius: 9999px;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  max-width: 210px;
  cursor: pointer;
  flex-shrink: 0;
}

.switch-pill.active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.switch-pill-label {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bg-modal-header {
  padding: 16px 18px 14px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.bg-modal-head-main {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  min-width: 0;
}

.bg-modal-icon {
  margin-top: 2px;
}

.bg-modal-title-wrap {
  min-width: 0;
}

.bg-modal-title {
  margin: 0;
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--astryx-color-text-primary);
}

.bg-modal-meta {
  margin-top: 3px;
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  font-variant-numeric: tabular-nums;
}

.bg-modal-close {
  width: 30px;
  height: 30px;
  border-radius: 8px;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: grid;
  place-items: center;
  cursor: pointer;
  flex-shrink: 0;
}

.bg-modal-close:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.bg-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 18px 18px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.section-label {
  font-size: 12px;
  font-weight: 600;
  color: var(--agora-text-muted);
  margin-bottom: 7px;
}

.goal-box {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--astryx-color-text-secondary);
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--agora-surface-subtle);
  white-space: pre-wrap;
  word-break: break-word;
}

.progress-timeline {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 9px;
}

.progress-timeline li {
  display: flex;
  align-items: baseline;
  gap: 10px;
  font-size: 13.5px;
  line-height: 1.5;
}

.step-time {
  font-size: 11.5px;
  color: var(--agora-text-muted);
  font-variant-numeric: tabular-nums;
  flex-shrink: 0;
}

.step-text {
  color: var(--astryx-color-text-primary);
  word-break: break-word;
}

.result-box {
  padding: 12px 14px;
  border-radius: 12px;
  background: var(--agora-surface-subtle);
  font-size: 13.5px;
  line-height: 1.55;
}

.published-posts {
  margin-top: 10px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.post-link-card {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 10px 12px;
  border-radius: 11px;
  border: 1px solid var(--agora-border);
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  text-decoration: none;
  transition: background-color 140ms ease;
}

.post-link-card:hover {
  background: var(--agora-overlay-hover);
}

.post-link-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.post-link-title {
  font-size: 13px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.post-link-sub {
  font-size: 12px;
  color: var(--agora-text-muted);
}

.error-box {
  font-size: 13.5px;
  line-height: 1.55;
  color: var(--astryx-color-text-error);
  background: color-mix(in srgb, var(--astryx-color-text-error) 10%, transparent);
  padding: 10px 12px;
  border-radius: 10px;
  word-break: break-word;
}

.bg-modal-footer {
  padding: 12px 18px;
  border-top: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 8px;
  flex-shrink: 0;
}

.modal-btn {
  height: 34px;
  padding: 0 14px;
  border-radius: 9px;
  border: 1px solid var(--agora-border);
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  transition: background-color 140ms ease;
}

.modal-btn:hover {
  background: var(--agora-neutral);
}

.modal-btn.is-danger {
  border-color: transparent;
  background: color-mix(in srgb, var(--astryx-color-text-error) 12%, transparent);
  color: var(--astryx-color-text-error);
}

.modal-btn.is-danger:hover {
  background: color-mix(in srgb, var(--astryx-color-text-error) 20%, transparent);
}

.modal-btn.is-primary {
  border-color: transparent;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.modal-btn.is-primary:hover {
  opacity: 0.9;
}

.bg-modal-fade-enter-active,
.bg-modal-fade-leave-active {
  transition: opacity 160ms ease;
}

.bg-modal-fade-enter-from,
.bg-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 767px) {
  .bg-modal-backdrop {
    padding: 14px;
  }

  .bg-modal-dialog {
    max-height: 82dvh;
  }
}
</style>
