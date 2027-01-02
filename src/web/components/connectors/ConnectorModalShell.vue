<script setup lang="ts">
import { Dialog, DialogHeader } from '@astryx-vue/core'

withDefaults(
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

function onOpenChange(nextOpen: boolean) {
  if (!nextOpen) emit('close')
}
</script>

<template>
  <Dialog
    :is-open="open"
    :width="maxWidth"
    max-height="min(84vh, 680px)"
    purpose="info"
    :padding="0"
    @open-change="onOpenChange"
  >
    <div class="conn-dialog-shell">
      <div class="conn-dialog-head">
        <DialogHeader :title="title" has-close-button has-divider @open-change="onOpenChange" />
      </div>
      <div class="conn-dialog-body">
        <slot />
      </div>
    </div>
  </Dialog>
</template>

<style scoped>
.conn-dialog-shell {
  display: flex;
  flex-direction: column;
  max-height: min(84vh, 680px);
  min-height: 0;
}

.conn-dialog-head {
  padding: 14px 20px 0;
  flex-shrink: 0;
}

.conn-dialog-body {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 16px 20px 22px;
}

@media (max-width: 767px) {
  .conn-dialog-shell {
    max-height: 86dvh;
  }
}
</style>
