<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import ThinkingOrb from './ThinkingOrb.vue'

const { t } = useI18n()

const PHRASE_KEYS = [
  'bots.thinking1',
  'bots.thinking2',
  'bots.thinking3',
  'bots.thinking4',
] as const

const index = ref(Math.floor(Math.random() * PHRASE_KEYS.length))
let timer: ReturnType<typeof setInterval> | null = null

const label = computed(() => t(PHRASE_KEYS[index.value] ?? 'bots.thinking1'))

onMounted(() => {
  timer = setInterval(() => {
    index.value = (index.value + 1) % PHRASE_KEYS.length
  }, 3600)
})

onBeforeUnmount(() => {
  if (timer) clearInterval(timer)
})
</script>

<template>
  <div class="bot-thinking-row" role="status" aria-live="polite">
    <ThinkingOrb state="working" :size="20" />
    <span class="bot-thinking-slot">
      <Transition name="thinking-swap" mode="out-in">
        <span :key="index" class="bot-thinking-label">{{ label }}</span>
      </Transition>
    </span>
  </div>
</template>

<style scoped>
.bot-thinking-row {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  padding: 4px 2px;
  color: var(--astryx-color-text-secondary);
  font-size: 13.5px;
  line-height: 1.5;
}

.bot-thinking-slot {
  display: inline-flex;
  align-items: center;
  overflow: hidden;
  padding-block: 2px;
}

.bot-thinking-label {
  display: inline-block;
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
