<script setup lang="ts">
import { Copy, Reply } from 'kubai-icons-vue/duotone'
import { computed, onBeforeUnmount, onMounted } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  open: boolean
  x: number
  y: number
}>()

const emit = defineEmits<{
  copy: []
  quote: []
  close: []
}>()

const { t } = useI18n()

const menuStyle = computed(() => {
  if (typeof window === 'undefined') {
    return { left: `${props.x}px`, top: `${props.y}px` }
  }
  const menuW = 152
  const menuH = 92
  const pad = 10
  const left = Math.max(pad, Math.min(props.x, window.innerWidth - menuW - pad))
  const top = Math.max(pad, Math.min(props.y, window.innerHeight - menuH - pad))
  return { left: `${left}px`, top: `${top}px` }
})

function handleKeydown(e: KeyboardEvent) {
  if (props.open && e.key === 'Escape') {
    emit('close')
  }
}

function handleGlobalClose() {
  if (props.open) emit('close')
}

onMounted(() => {
  window.addEventListener('keydown', handleKeydown)
  window.addEventListener('scroll', handleGlobalClose, true)
  window.addEventListener('resize', handleGlobalClose)
})

onBeforeUnmount(() => {
  window.removeEventListener('keydown', handleKeydown)
  window.removeEventListener('scroll', handleGlobalClose, true)
  window.removeEventListener('resize', handleGlobalClose)
})
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="msg-ctx-backdrop"
      @click="emit('close')"
      @contextmenu.prevent="emit('close')"
    >
      <div class="msg-ctx-menu" role="menu" :style="menuStyle" @click.stop>
        <button type="button" class="msg-ctx-item" role="menuitem" @click="emit('copy')">
          <Copy :size="15" color="currentColor" trigger="parent" />
          <span>{{ t('bots.copyMessage') }}</span>
        </button>
        <button type="button" class="msg-ctx-item" role="menuitem" @click="emit('quote')">
          <Reply :size="15" color="currentColor" trigger="parent" />
          <span>{{ t('bots.quoteMessage') }}</span>
        </button>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.msg-ctx-backdrop {
  position: fixed;
  inset: 0;
  z-index: 120;
}

.msg-ctx-menu {
  position: fixed;
  min-width: 144px;
  padding: 5px;
  border-radius: 12px;
  border: 1px solid var(--agora-border);
  background: var(--astryx-color-surface-elevated, var(--agora-bg));
  box-shadow: 0 10px 28px rgba(0, 0, 0, 0.22);
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.msg-ctx-item {
  display: flex;
  align-items: center;
  gap: 9px;
  width: 100%;
  padding: 8px 10px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
  text-align: left;
  cursor: pointer;
}

.msg-ctx-item:hover {
  background: var(--agora-overlay-hover);
}
</style>
