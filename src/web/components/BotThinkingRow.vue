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
    <span class="bot-thinking-label">{{ label }}</span>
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
  line-height: 1.4;
}

.bot-thinking-label {
  animation: thinking-fade 3.6s ease-in-out infinite;
}

@keyframes thinking-fade {
  0%,
  100% {
    opacity: 0.65;
  }
  50% {
    opacity: 1;
  }
}

@media (prefers-reduced-motion: reduce) {
  .bot-thinking-label {
    animation: none;
  }
}
</style>
