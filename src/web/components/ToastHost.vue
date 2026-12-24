<script setup lang="ts">
import { useToast } from '../composables/useToast'

const { toasts, dismissToast } = useToast()

function runAction(id: string, fn: () => void) {
  dismissToast(id)
  fn()
}
</script>

<template>
  <Teleport to="body">
    <div v-if="toasts.length > 0" class="agora-toast-stack" role="status" aria-live="polite">
      <div v-for="item in toasts" :key="item.id" class="agora-toast" :class="`is-${item.tone}`">
        <span class="agora-toast-dot" aria-hidden="true" />
        <span class="agora-toast-msg">{{ item.message }}</span>
        <button
          v-if="item.action"
          type="button"
          class="agora-toast-action"
          @click="runAction(item.id, item.action.onClick)"
        >
          {{ item.action.label }}
        </button>
        <button
          type="button"
          class="agora-toast-close"
          aria-label="Close"
          @click="dismissToast(item.id)"
        >
          ×
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.agora-toast-stack {
  position: fixed;
  left: 50%;
  bottom: 24px;
  transform: translateX(-50%);
  z-index: 120;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  pointer-events: none;
  max-width: calc(100vw - 32px);
}

.agora-toast {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  gap: 10px;
  padding: 10px 14px;
  border-radius: 9999px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  border: 1px solid var(--agora-border);
  box-shadow: var(--astryx-shadow-high);
  font-size: 13.5px;
  line-height: 1.4;
}

.agora-toast-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  flex-shrink: 0;
  background: var(--astryx-color-accent);
}

.agora-toast.is-warning .agora-toast-dot {
  background: #f59e0b;
}

.agora-toast.is-error .agora-toast-dot {
  background: var(--astryx-color-error);
}

.agora-toast.is-success .agora-toast-dot {
  background: var(--astryx-color-success);
}

.agora-toast-msg {
  max-width: 420px;
}

.agora-toast-action {
  border: none;
  border-radius: 9999px;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 12.5px;
  font-weight: 600;
  padding: 4px 11px;
  cursor: pointer;
  white-space: nowrap;
}

.agora-toast-close {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 16px;
  line-height: 1;
  cursor: pointer;
  padding: 0 2px;
}

.agora-toast-close:hover {
  color: var(--astryx-color-text-primary);
}
</style>
