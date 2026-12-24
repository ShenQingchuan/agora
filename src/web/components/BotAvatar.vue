<script setup lang="ts">
import * as botttsNeutral from '@dicebear/bottts-neutral'
import { createAvatar } from '@dicebear/core'
import { computed } from 'vue'

const props = withDefaults(
  defineProps<{
    seed: string
    size?: number
  }>(),
  {
    size: 40,
  },
)

const dataUri = computed(() => {
  return createAvatar(botttsNeutral, {
    seed: props.seed,
    size: props.size,
  }).toDataUri()
})
</script>

<template>
  <img :src="dataUri" :width="size" :height="size" :alt="seed" class="agora-bot-avatar" />
</template>

<style scoped>
.agora-bot-avatar {
  display: block;
  border-radius: 9999px;
  flex-shrink: 0;
  object-fit: cover;
}
</style>
