<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { BackgroundTaskDTO } from '../../../core/actor/protocol'
import SvgSpinner from '../SvgSpinner.vue'

const props = defineProps<{
  tasks: BackgroundTaskDTO[]
}>()

const emit = defineEmits<{
  open: [taskId: string]
}>()

const { t } = useI18n()

const nowMs = ref(Date.now())
let timer: ReturnType<typeof setInterval> | null = null

const hasTasks = computed(() => props.tasks.length > 0)
const primaryTask = computed(() => props.tasks[0])

function syncTimer() {
  if (hasTasks.value && !timer) {
    nowMs.value = Date.now()
    timer = setInterval(() => {
      nowMs.value = Date.now()
    }, 1000)
  } else if (!hasTasks.value && timer) {
    clearInterval(timer)
    timer = null
  }
}

onMounted(syncTimer)
watch(hasTasks, syncTimer)
onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})

const elapsedLabel = computed(() => {
  const task = primaryTask.value
  if (!task) return ''
  const sec = Math.max(0, Math.floor((nowMs.value - (task.startedAt ?? task.createdAt)) / 1000))
  if (sec < 60) return `${sec}s`
  const m = Math.floor(sec / 60)
  const s = sec % 60
  return s > 0 ? t('bgTask.durationMinSec', { m, s }) : t('bgTask.durationMin', { m })
})

const headline = computed(() => {
  if (props.tasks.length <= 1) {
    return primaryTask.value?.title ?? ''
  }
  return t('bgTask.runningCount', { count: props.tasks.length })
})
</script>

<template>
  <button
    v-if="primaryTask"
    type="button"
    class="bg-running-strip"
    @click="emit('open', primaryTask.id)"
  >
    <span class="strip-left">
      <SvgSpinner
        :name="primaryTask.status === 'running' ? 'ring-resize' : 'pulse-ring'"
        :size="15"
      />
      <span class="strip-title">{{ headline }}</span>
      <span v-if="tasks.length === 1 && elapsedLabel" class="strip-sub">· {{ elapsedLabel }}</span>
    </span>
    <span class="strip-action">
      {{ t('bgTask.inspect') }}
      <svg width="14" height="14" viewBox="0 0 16 16" fill="none" aria-hidden="true">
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
.bg-running-strip {
  height: 36px;
  width: 100%;
  padding: 0 20px;
  border: none;
  border-bottom: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  flex-shrink: 0;
  font: inherit;
  text-align: left;
  cursor: pointer;
  transition: background-color 140ms ease;
}

.bg-running-strip:hover {
  background: var(--agora-neutral);
}

.strip-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
  font-size: 12.5px;
  font-weight: 500;
}

.strip-title {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.strip-sub {
  color: var(--agora-text-muted);
  font-weight: 400;
  white-space: nowrap;
  font-variant-numeric: tabular-nums;
}

.strip-action {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  gap: 2px;
  flex-shrink: 0;
}

@media (max-width: 767px) {
  .bg-running-strip {
    padding: 0 12px;
  }
}
</style>
