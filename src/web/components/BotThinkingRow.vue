<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { stripMarkdown } from '../utils/format'
import type { OrbState } from '../utils/thinking-orb/orb-types'
import ThinkingOrb from './ThinkingOrb.vue'

export type ThinkingPhase = 'thinking' | 'working' | 'streaming'

const props = withDefaults(
  defineProps<{
    statusText?: string
    phase?: ThinkingPhase
    seed?: string
    stepCount?: number
    state?: OrbState
  }>(),
  {
    statusText: '',
    phase: 'thinking',
    seed: '',
    stepCount: 0,
    state: undefined,
  },
)

const { t } = useI18n()

const PHRASE_KEYS = [
  'bots.thinking1',
  'bots.thinking2',
  'bots.thinking3',
  'bots.thinking4',
] as const

const THINKING_STATES: readonly OrbState[] = ['breathing', 'listening', 'working', 'solving']
const WORKING_STATES: readonly OrbState[] = ['working', 'solving', 'connecting', 'weaving']
const STREAMING_STATES: readonly OrbState[] = ['composing', 'shaping', 'weaving']

function hashSeed(input: string): number {
  let hash = 2166136261
  for (let i = 0; i < input.length; i += 1) {
    hash ^= input.charCodeAt(i)
    hash = Math.imul(hash, 16777619)
  }
  return hash >>> 0
}

const index = ref(Math.floor(Math.random() * PHRASE_KEYS.length))
let timer: ReturnType<typeof setInterval> | null = null

const normalizedStatus = computed(() => {
  const raw = props.statusText.trim()
  return raw ? stripMarkdown(raw) : ''
})

const label = computed(() => {
  if (normalizedStatus.value) return normalizedStatus.value
  if (props.phase === 'streaming') return t('bots.thinkingStreaming')
  return t(PHRASE_KEYS[index.value] ?? 'bots.thinking1')
})

const transitionKey = computed(() => {
  if (normalizedStatus.value) return `status:${normalizedStatus.value}`
  if (props.phase === 'streaming') return 'phase:streaming'
  return `phrase:${index.value}`
})

const resolvedOrbState = computed<OrbState>(() => {
  if (props.state) return props.state
  const baseHash = hashSeed(props.seed || 'agora')

  if (props.phase === 'streaming') {
    return STREAMING_STATES[baseHash % STREAMING_STATES.length] ?? 'composing'
  }

  if (props.phase === 'working' || normalizedStatus.value) {
    const text = normalizedStatus.value.toLowerCase()
    if (/search|fetch|crawl|read|browse|检索|搜索|抓取|查找|信源|网页|论文|查询/.test(text)) {
      return baseHash % 2 === 0 ? 'searching' : 'connecting'
    }
    if (/write|draft|publish|summar|整理|提炼|撰写|发布|发帖|汇总|生成/.test(text)) {
      return baseHash % 2 === 0 ? 'weaving' : 'shaping'
    }
    const idx = (baseHash + props.stepCount) % WORKING_STATES.length
    return WORKING_STATES[idx] ?? 'working'
  }

  return THINKING_STATES[baseHash % THINKING_STATES.length] ?? 'breathing'
})

onMounted(() => {
  timer = setInterval(() => {
    if (!normalizedStatus.value && props.phase === 'thinking') {
      index.value = (index.value + 1) % PHRASE_KEYS.length
    }
  }, 3600)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="bot-thinking-row" role="status" aria-live="polite">
    <ThinkingOrb class="bot-thinking-orb" :state="resolvedOrbState" :size="20" />
    <span class="bot-thinking-slot">
      <Transition name="thinking-swap" mode="out-in">
        <span :key="transitionKey" class="bot-thinking-label">{{ label }}</span>
      </Transition>
    </span>
  </div>
</template>

<style scoped>
.bot-thinking-row {
  display: inline-flex;
  align-items: flex-start;
  gap: 8px;
  max-width: 100%;
  padding: 4px 2px;
  color: var(--astryx-color-text-secondary);
  font-size: 13.5px;
  line-height: 1.5;
}

.bot-thinking-orb {
  flex-shrink: 0;
  margin-top: 2px;
}

.bot-thinking-slot {
  display: inline-flex;
  align-items: flex-start;
  min-width: 0;
  flex: 1 1 auto;
  padding-block: 2px;
}

.bot-thinking-label {
  display: inline-block;
  max-width: 100%;
  white-space: normal;
  word-break: break-word;
  overflow-wrap: anywhere;
  will-change: transform, opacity, filter;
}

.thinking-swap-enter-active,
.thinking-swap-leave-active {
  transition:
    opacity 260ms cubic-bezier(0.22, 1, 0.36, 1),
    transform 260ms cubic-bezier(0.22, 1, 0.36, 1),
    filter 260ms cubic-bezier(0.22, 1, 0.36, 1);
}

.thinking-swap-enter-from {
  opacity: 0;
  transform: translateY(6px);
  filter: blur(2px);
}

.thinking-swap-leave-to {
  opacity: 0;
  transform: translateY(-6px);
  filter: blur(2px);
}

@media (prefers-reduced-motion: reduce) {
  .thinking-swap-enter-active,
  .thinking-swap-leave-active {
    transition: opacity 140ms ease;
  }

  .thinking-swap-enter-from,
  .thinking-swap-leave-to {
    transform: none;
    filter: none;
  }
}
</style>
