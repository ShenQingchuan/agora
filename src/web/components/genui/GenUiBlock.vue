<script setup lang="ts">
import { IconButton } from '@astryx-vue/core'
import { CircleCheck, Copy } from 'kubai-icons-vue/duotone'
import { computed, onBeforeUnmount, provide, ref, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { GENUI_CHOSEN } from './context'
import GenUiNode from './GenUiNode.vue'
import { createGenUiParser } from './parse'
import './genui.css'

const props = defineProps<{
  source: string
  closed: boolean
}>()

const { t } = useI18n()

const parse = createGenUiParser()
const parsed = computed(() => parse(props.source, props.closed))
const hasFallback = computed(
  () => props.closed && parsed.value.nodes.length === 0 && Boolean(props.source.trim()),
)

provide(GENUI_CHOSEN, shallowRef<string>())

const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null

async function copySource() {
  if (!props.source) return
  try {
    await navigator.clipboard.writeText(props.source)
    copied.value = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    // ignore clipboard errors
  }
}

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="agora-block">
    <template v-if="hasFallback">
      <div class="agora-block-action">
        <IconButton
          variant="ghost"
          size="sm"
          :label="copied ? t('genui.copiedSource') : t('genui.copySource')"
          @click="copySource"
        >
          <span class="agora-block-icon-wrap" aria-hidden="true">
            <CircleCheck v-if="copied" :size="14" color="currentColor" trigger="none" />
            <Copy v-else :size="14" color="currentColor" trigger="none" />
          </span>
        </IconButton>
      </div>
      <div class="agora-block-body">
        <pre class="agora-block-source">{{ source }}</pre>
      </div>
    </template>

    <div v-else class="agora-block-body gu-block">
      <GenUiNode v-for="(node, index) in parsed.nodes" :key="index" :node="node" />
      <span v-if="!closed" class="gu-pending" aria-hidden="true"><i /><i /><i /></span>
    </div>
  </div>
</template>
