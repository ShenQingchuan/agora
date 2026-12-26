<script setup lang="ts">
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { stripMarkdown, type BotChatMessage } from '../../utils/format'

defineProps<{
  steps: BotChatMessage[]
}>()

const { t } = useI18n()
const expanded = ref(false)
</script>

<template>
  <div class="progress-fold">
    <button
      type="button"
      class="progress-fold-toggle"
      :aria-expanded="expanded"
      @click="expanded = !expanded"
    >
      <svg
        class="progress-fold-chevron"
        :class="{ 'is-open': expanded }"
        viewBox="0 0 12 12"
        width="12"
        height="12"
        aria-hidden="true"
      >
        <path
          d="M4.25 2.5L7.75 6L4.25 9.5"
          fill="none"
          stroke="currentColor"
          stroke-width="1.5"
          stroke-linecap="round"
          stroke-linejoin="round"
        />
      </svg>
      <span>{{ t('bots.progressSteps', { count: steps.length }) }}</span>
    </button>

    <ol v-if="expanded" class="progress-fold-timeline">
      <li v-for="step in steps" :key="step.id" class="progress-fold-step">
        <span class="progress-fold-dot" aria-hidden="true" />
        <span class="progress-fold-text">{{ stripMarkdown(step.content) }}</span>
      </li>
    </ol>
  </div>
</template>

<style scoped>
.progress-fold {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  gap: 6px;
  max-width: 90%;
}

.progress-fold-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  padding: 2px 4px 2px 0;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12.5px;
  line-height: 1.4;
  cursor: pointer;
  transition: color 140ms ease;
}

.progress-fold-toggle:hover {
  color: var(--astryx-color-text-primary);
}

.progress-fold-chevron {
  flex-shrink: 0;
  transition: transform 160ms cubic-bezier(0.22, 1, 0.36, 1);
}

.progress-fold-chevron.is-open {
  transform: rotate(90deg);
}

.progress-fold-timeline {
  list-style: none;
  margin: 0 0 2px 5px;
  padding: 2px 0 2px 14px;
  border-left: 1.5px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.progress-fold-step {
  position: relative;
  display: flex;
  align-items: flex-start;
  font-size: 12.5px;
  line-height: 1.5;
  color: var(--astryx-color-text-secondary);
}

.progress-fold-dot {
  position: absolute;
  left: -17.5px;
  top: 7px;
  width: 5px;
  height: 5px;
  border-radius: 9999px;
  background: var(--astryx-color-text-disabled);
}

.progress-fold-text {
  overflow-wrap: anywhere;
}
</style>
