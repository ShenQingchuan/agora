<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BackgroundTaskDTO } from '../../../core/actor/protocol'
import BackgroundTaskStatusIcon from './BackgroundTaskStatusIcon.vue'

const props = defineProps<{
  task?: BackgroundTaskDTO
  fallbackTitle?: string
}>()

const emit = defineEmits<{
  open: []
}>()

const { t } = useI18n()

const nowMs = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null

const isActive = computed(() => {
  const s = props.task?.status
  return s === 'queued' || s === 'running' || s === 'sleeping'
})

function syncTimer() {
  if (isActive.value && !timer) {
    nowMs.value = Date.now()
    timer = setInterval(() => {
      nowMs.value = Date.now()
    }, 1000)
  } else if (!isActive.value && timer) {
    clearInterval(timer)
    timer = null
  }
}

onMounted(syncTimer)
watch(isActive, syncTimer)
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const title = computed(() => props.task?.title || props.fallbackTitle || t('bgTask.untitled'))
const status = computed(() => props.task?.status ?? 'completed')

function formatDuration(ms: number): string {
  const sec = Math.max(0, Math.floor(ms / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? t('bgTask.durationMinSec', { m, s }) : t('bgTask.durationMin', { m })
}

const durationText = computed(() => {
  const task = props.task
  if (!task) return ''
  const start = task.startedAt ?? task.createdAt
  const end = isActive.value ? nowMs.value : (task.endedAt ?? task.updatedAt)
  return formatDuration(end - start)
})

const subtitle = computed(() => {
  const task = props.task
  if (!task) return t('bgTask.statusCompleted')
  if (isActive.value) {
    const latest = task.progress.at(-1)?.text
    if (latest) return latest
    if (task.status === 'sleeping') return t('bgTask.statusSleeping')
    if (task.status === 'queued') return t('bgTask.statusQueued')
    return t('bgTask.statusRunning')
  }
  if (task.status === 'completed') {
    if (task.publishedPosts.length > 0) {
      return t('bgTask.completedWithPosts', { count: task.publishedPosts.length })
    }
    return t('bgTask.statusCompleted')
  }
  if (task.status === 'failed') {
    const err = task.errorMessage?.trim()
    return err ? `${t('bgTask.statusFailed')} · ${err}` : t('bgTask.statusFailed')
  }
  return t('bgTask.statusCancelled')
})
</script>

<template>
  <button type="button" class="bg-task-card" @click="emit('open')">
    <BackgroundTaskStatusIcon class="bg-task-icon" :status="status" :size="18" />

    <span class="bg-task-body">
      <span class="bg-task-title">{{ title }}</span>
      <span class="bg-task-meta">
        <span class="bg-task-progress">{{ subtitle }}</span>
        <span v-if="durationText && status !== 'failed'" class="bg-task-duration">
          · {{ durationText }}
        </span>
      </span>
    </span>

    <span class="bg-task-chevron" aria-hidden="true">
      <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
        <path
          d="M6 3.5L10.5 8 6 12.5"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </span>
  </button>
</template>

<style scoped>
.bg-task-card {
  width: min(100%, 420px);
  display: flex;
  align-items: center;
  gap: 11px;
  padding: 10px 13px;
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  border: 1px solid var(--agora-border);
  color: var(--astryx-color-text-primary);
  text-align: left;
  font: inherit;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    border-color 140ms ease;
}

.bg-task-card:hover {
  background: var(--agora-neutral);
}

.bg-task-card:focus-visible {
  outline: 2px solid var(--astryx-color-text-primary);
  outline-offset: 2px;
}

.bg-task-icon {
  width: 20px;
  height: 20px;
}

.bg-task-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bg-task-title {
  font-size: 13.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
  line-height: 1.35;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bg-task-meta {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.35;
  display: flex;
  align-items: center;
  gap: 5px;
  min-width: 0;
}

.bg-task-progress {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
  min-width: 0;
}

.bg-task-duration {
  color: var(--agora-text-muted);
  flex-shrink: 0;
  font-variant-numeric: tabular-nums;
}

.bg-task-chevron {
  color: var(--agora-text-muted);
  flex-shrink: 0;
  display: grid;
  place-items: center;
  transition:
    transform 140ms ease,
    color 140ms ease;
}

.bg-task-card:hover .bg-task-chevron {
  color: var(--astryx-color-text-primary);
  transform: translateX(1.5px);
}

@media (max-width: 767px) {
  .bg-task-card {
    width: 100%;
    max-width: 92%;
  }
}
</style>
