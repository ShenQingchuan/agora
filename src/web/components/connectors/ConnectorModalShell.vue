<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'

const props = withDefaults(
  defineProps<{
    open: boolean
    title: string
    maxWidth?: string
  }>(),
  {
    maxWidth: '640px',
  },
)

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()

function onKeydown(e: KeyboardEvent) {
  if (e.key === 'Escape' && props.open) emit('close')
}

onMounted(() => window.addEventListener('keydown', onKeydown))
onBeforeUnmount(() => window.removeEventListener('keydown', onKeydown))
</script>

<template>
  <Teleport to="body">
    <Transition name="conn-modal-fade">
      <div v-if="open" class="conn-modal-backdrop" role="presentation" @click.self="emit('close')">
        <div
          class="conn-modal-dialog"
          :style="{ maxWidth }"
          role="dialog"
          aria-modal="true"
          :aria-label="title"
        >
          <header class="conn-modal-header">
            <h3>{{ title }}</h3>
            <button
              type="button"
              class="conn-modal-close"
              :aria-label="t('connectors.close')"
              @click="emit('close')"
            >
              <span class="icon-wrap" aria-hidden="true">
                <svg width="16" height="16" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M4 4l8 8M12 4l-8 8"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                  />
                </svg>
              </span>
            </button>
          </header>
          <div class="conn-modal-body">
            <slot />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap svg {
  display: block;
}

.conn-modal-backdrop {
  position: fixed;
  inset: 0;
  z-index: 1000;
  background: light-dark(rgba(15, 15, 18, 0.42), rgba(0, 0, 0, 0.64));
  backdrop-filter: blur(4px);
  display: flex;
  align-items: center;
  justify-content: center;
  padding: 20px;
}

.conn-modal-dialog {
  width: 100%;
  max-height: min(84vh, 680px);
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
  border-radius: 16px;
  box-shadow: light-dark(0 24px 60px rgba(0, 0, 0, 0.16), 0 24px 64px rgba(0, 0, 0, 0.56));
  display: flex;
  flex-direction: column;
  overflow: hidden;
}

.conn-modal-header {
  padding: 15px 20px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.conn-modal-header h3 {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.conn-modal-close {
  width: 30px;
  height: 30px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.conn-modal-close:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.conn-modal-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px 22px;
}

.conn-modal-fade-enter-active,
.conn-modal-fade-leave-active {
  transition: opacity 150ms ease;
}

.conn-modal-fade-enter-from,
.conn-modal-fade-leave-to {
  opacity: 0;
}

@media (max-width: 767px) {
  .conn-modal-backdrop {
    padding: 14px;
  }

  .conn-modal-dialog {
    max-height: 86dvh;
  }
}
</style>
