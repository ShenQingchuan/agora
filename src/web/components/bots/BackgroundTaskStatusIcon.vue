<script setup lang="ts">
import type { BackgroundTaskStatus } from '../../../core/actor/protocol'
import SvgSpinner from '../SvgSpinner.vue'

withDefaults(
  defineProps<{
    status: BackgroundTaskStatus
    size?: number
  }>(),
  {
    size: 18,
  },
)
</script>

<template>
  <span class="bg-status-icon" :class="`is-${status}`" aria-hidden="true">
    <SvgSpinner v-if="status === 'running'" name="ring-resize" :size="size" />
    <SvgSpinner
      v-else-if="status === 'queued' || status === 'sleeping'"
      name="pulse-ring"
      :size="size"
    />
    <svg
      v-else-if="status === 'completed'"
      :width="size"
      :height="size"
      viewBox="0 0 20 20"
      fill="none"
    >
      <circle cx="10" cy="10" r="8.25" fill="currentColor" fill-opacity="0.16" />
      <path
        d="M6.5 10.2l2.3 2.3 4.7-5"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
        stroke-linejoin="round"
      />
    </svg>
    <svg
      v-else-if="status === 'failed'"
      :width="size"
      :height="size"
      viewBox="0 0 20 20"
      fill="none"
    >
      <circle cx="10" cy="10" r="8.25" fill="currentColor" fill-opacity="0.16" />
      <path
        d="M10 6.2v4.6M10 13.5h.01"
        stroke="currentColor"
        stroke-width="1.8"
        stroke-linecap="round"
      />
    </svg>
    <svg v-else :width="size" :height="size" viewBox="0 0 20 20" fill="none">
      <circle
        cx="10"
        cy="10"
        r="7.5"
        stroke="currentColor"
        stroke-width="1.5"
        stroke-opacity="0.65"
      />
      <rect x="7.5" y="7.5" width="5" height="5" rx="1" fill="currentColor" fill-opacity="0.8" />
    </svg>
  </span>
</template>

<style scoped>
.bg-status-icon {
  display: inline-grid;
  place-items: center;
  flex-shrink: 0;
  color: var(--astryx-color-text-primary);
}

.bg-status-icon.is-queued,
.bg-status-icon.is-sleeping {
  color: var(--astryx-color-text-secondary);
}

.bg-status-icon.is-completed {
  color: var(--astryx-color-success);
}

.bg-status-icon.is-failed {
  color: var(--astryx-color-text-error);
}

.bg-status-icon.is-cancelled {
  color: var(--agora-text-muted);
}
</style>
