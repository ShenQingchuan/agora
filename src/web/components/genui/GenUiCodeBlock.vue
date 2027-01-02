<script setup lang="ts">
import { CodeBlockNode } from 'markstream-vue'
import { computed } from 'vue'
import ChartBlock from './ChartBlock.vue'
import GenUiBlock from './GenUiBlock.vue'
import MermaidBlock from './MermaidBlock.vue'
import './genui.css'

/** Intercept Markdown fenced blocks for `genui`, `chart`, and `mermaid`. */
defineOptions({ inheritAttrs: false })

const props = defineProps<{
  node: { language?: string; code?: string; loading?: boolean }
}>()

/** Hide partial fence header while streaming until the language tag resolves. */
const CUSTOM_LANGUAGES = ['genui', 'chart', 'mermaid']

const language = computed(() => (props.node.language || '').trim().toLowerCase())
const isGenUi = computed(() => language.value === 'genui')
const isChart = computed(() => language.value === 'chart')
const isMermaid = computed(() => language.value === 'mermaid')
const undecided = computed(
  () =>
    props.node.loading !== false &&
    !props.node.code &&
    language.value.length > 0 &&
    CUSTOM_LANGUAGES.some((name) => name.startsWith(language.value)),
)
</script>

<template>
  <GenUiBlock v-if="isGenUi" :source="node.code || ''" :closed="node.loading === false" />
  <ChartBlock v-else-if="isChart" :source="node.code || ''" :closed="node.loading === false" />
  <MermaidBlock v-else-if="isMermaid" :node="node" />
  <div v-else-if="undecided" class="agora-block">
    <span class="gu-pending" aria-hidden="true"><i /><i /><i /></span>
  </div>
  <CodeBlockNode v-else v-bind="$attrs" :node="node as never" />
</template>
