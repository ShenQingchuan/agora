<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const { t } = useI18n()

const historyPlaceholders = [
  { width: 'wide', tall: true },
  { width: 'mid', grouped: true },
  { width: 'short', mine: true },
  { width: 'wide', tall: true },
  { width: 'mid', mine: true },
  { width: 'mid' },
  { width: 'wide', tall: true },
  { width: 'short', mine: true },
] as const
</script>

<template>
  <div class="history-loading" aria-busy="true">
    <span class="sr-only">{{ t('feed.loading') }}</span>
    <span class="history-time" aria-hidden="true" />
    <span
      v-for="(item, index) in historyPlaceholders"
      :key="index"
      class="history-placeholder"
      :class="[
        `is-${item.width}`,
        {
          'is-mine': 'mine' in item && item.mine,
          'is-tall': 'tall' in item && item.tall,
          'is-grouped': 'grouped' in item && item.grouped,
        },
      ]"
      aria-hidden="true"
    />
  </div>
</template>

<style scoped>
.history-loading {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding: 18px 24px 24px;
}

.sr-only {
  position: absolute;
  width: 1px;
  height: 1px;
  overflow: hidden;
  clip: rect(0, 0, 0, 0);
}

.history-time {
  width: 72px;
  height: 10px;
  margin: 2px auto 4px;
  border-radius: 9999px;
  background: var(--agora-neutral);
}

.history-placeholder {
  height: 36px;
  border-radius: 18px;
  background: var(--agora-surface-subtle);
  animation: agora-skeleton-pulse 1.6s ease-in-out infinite;
}

.history-placeholder.is-wide {
  width: min(72%, 460px);
}

.history-placeholder.is-mid {
  width: min(46%, 280px);
}

.history-placeholder.is-short {
  width: min(28%, 160px);
}

.history-placeholder.is-tall {
  height: 72px;
}

.history-placeholder.is-grouped {
  margin-top: -6px;
}

.history-placeholder.is-mine {
  align-self: flex-end;
  background: var(--agora-neutral);
}

@keyframes agora-skeleton-pulse {
  0%,
  100% {
    opacity: 0.55;
  }
  50% {
    opacity: 0.95;
  }
}

@media (prefers-reduced-motion: reduce) {
  .history-placeholder {
    animation: none;
  }
}
</style>
