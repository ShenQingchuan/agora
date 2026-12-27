<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  pullDistance: number
  threshold: number
  isDragging: boolean
  isRefreshing: boolean
}>()

const { t } = useI18n()

const RADIUS = 9.5
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const progress = computed(() => {
  if (props.isRefreshing) return 1
  if (props.threshold <= 0) return 0
  return Math.min(1, Math.max(0, props.pullDistance / props.threshold))
})

const isReady = computed(() => !props.isRefreshing && progress.value >= 1)
const isVisible = computed(() => props.isRefreshing || props.pullDistance > 2)

const dashOffset = computed(() => {
  if (props.isRefreshing) return CIRCUMFERENCE * 0.28
  const fill = Math.max(0.06, progress.value * 0.86)
  return CIRCUMFERENCE * (1 - fill)
})

const indicatorScale = computed(() => {
  if (props.isRefreshing) return 1
  return 0.68 + progress.value * 0.32
})

const indicatorOpacity = computed(() => {
  if (props.isRefreshing) return 1
  return Math.min(1, progress.value * 1.35)
})
</script>

<template>
  <div
    class="feed-ptr-slot"
    :class="{ 'is-dragging': isDragging }"
    :style="{ height: `${pullDistance}px` }"
    :aria-hidden="!isVisible"
    role="status"
    aria-live="polite"
  >
    <div
      class="feed-ptr-indicator"
      :class="{ 'is-refreshing': isRefreshing, 'is-ready': isReady }"
      :style="{
        opacity: isVisible ? indicatorOpacity : 0,
        transform: `scale(${indicatorScale})`,
      }"
      :aria-label="isRefreshing ? t('feed.refreshing') : t('feed.pullToRefresh')"
    >
      <svg class="feed-ptr-ring" viewBox="0 0 24 24" aria-hidden="true">
        <circle class="feed-ptr-track" cx="12" cy="12" :r="RADIUS" />
        <circle
          class="feed-ptr-arc"
          cx="12"
          cy="12"
          :r="RADIUS"
          :stroke-dasharray="CIRCUMFERENCE"
          :stroke-dashoffset="dashOffset"
        />
      </svg>
      <svg
        v-if="!isRefreshing"
        class="feed-ptr-arrow"
        :class="{ 'is-flipped': isReady }"
        viewBox="0 0 16 16"
        aria-hidden="true"
      >
        <path
          d="M8 3.5v8.5m0 0-3-3m3 3 3-3"
          fill="none"
          stroke="currentColor"
          stroke-width="1.7"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
    </div>
  </div>
</template>

<style scoped>
.feed-ptr-slot {
  width: 100%;
  overflow: hidden;
  display: flex;
  align-items: center;
  justify-content: center;
  transition: height 260ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: height;
}

.feed-ptr-slot.is-dragging {
  transition: none;
}

.feed-ptr-indicator {
  position: relative;
  width: 26px;
  height: 26px;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  color: var(--astryx-color-accent);
  transition:
    opacity 140ms ease,
    transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.feed-ptr-ring {
  width: 26px;
  height: 26px;
  transform: rotate(-90deg);
}

.feed-ptr-indicator.is-refreshing .feed-ptr-ring {
  animation: feed-ptr-spin 720ms linear infinite;
}

.feed-ptr-track {
  fill: none;
  stroke: var(--agora-border);
  stroke-width: 2.25;
}

.feed-ptr-arc {
  fill: none;
  stroke: currentColor;
  stroke-width: 2.25;
  stroke-linecap: round;
  transition: stroke-dashoffset 90ms linear;
}

.feed-ptr-indicator.is-refreshing .feed-ptr-arc {
  transition: stroke-dashoffset 180ms ease;
}

.feed-ptr-arrow {
  position: absolute;
  width: 12px;
  height: 12px;
  color: currentColor;
  transition: transform 180ms cubic-bezier(0.22, 1, 0.36, 1);
}

.feed-ptr-arrow.is-flipped {
  transform: rotate(180deg);
}

@keyframes feed-ptr-spin {
  from {
    transform: rotate(-90deg);
  }
  to {
    transform: rotate(270deg);
  }
}

@media (prefers-reduced-motion: reduce) {
  .feed-ptr-slot,
  .feed-ptr-indicator,
  .feed-ptr-arrow {
    transition: none;
  }
}
</style>
