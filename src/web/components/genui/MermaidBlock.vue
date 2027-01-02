<script setup lang="ts">
import { Dialog, DialogHeader, IconButton } from '@astryx-vue/core'
import { CircleCheck, Copy, Maximize } from 'kubai-icons-vue/duotone'
import type { Mounted } from 'pele'
import { computed, onBeforeUnmount, onMounted, ref, shallowRef, useTemplateRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import './genui.css'

defineOptions({ inheritAttrs: false })

const props = defineProps<{
  node: { code?: string; loading?: boolean }
}>()

const { t } = useI18n()

const container = useTemplateRef<HTMLElement>('container')
const dialogContainer = useTemplateRef<HTMLElement>('dialogContainer')
const closed = computed(() => props.node.loading === false)
const failed = shallowRef(false)
const rendered = shallowRef(false)
const expanded = ref(false)
const copied = ref(false)

let pele: typeof import('pele/lazy') | undefined
let mounted: Mounted | undefined
let dialogMounted: Mounted | undefined
let copyTimer: ReturnType<typeof setTimeout> | null = null

async function ensurePele() {
  if (!pele) {
    pele = await import('pele/lazy')
  }
  return pele
}

async function draw() {
  const source = props.node.code?.trim()
  if (!closed.value || !source || !container.value) return
  try {
    const engine = await ensurePele()
    const result = await engine.renderAsync(source)
    if (!container.value) return
    failed.value = false
    if (mounted) {
      mounted.update(source)
    } else {
      mounted = engine.mount(container.value, source, { zoom: false })
    }
    rendered.value = Boolean(result.svg)
  } catch {
    failed.value = true
    rendered.value = false
  }
}

async function drawDialog() {
  const source = props.node.code?.trim()
  if (!expanded.value || !source || !dialogContainer.value || failed.value) return
  try {
    const engine = await ensurePele()
    await engine.renderAsync(source)
    if (!dialogContainer.value) return
    if (dialogMounted) {
      dialogMounted.update(source)
    } else {
      dialogMounted = engine.mount(dialogContainer.value, source, { zoom: false })
    }
  } catch {
    // fallback handled by inline view
  }
}

function openExpand() {
  if (failed.value || !rendered.value) return
  expanded.value = true
}

function onDialogOpenChange(nextOpen: boolean) {
  expanded.value = nextOpen
  if (!nextOpen) {
    dialogMounted?.destroy()
    dialogMounted = undefined
  }
}

async function copySource() {
  const source = props.node.code ?? ''
  if (!source) return
  try {
    await navigator.clipboard.writeText(source)
    copied.value = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    // ignore clipboard errors
  }
}

onMounted(() => {
  void draw()
})

watch([() => props.node.code, closed], () => {
  void draw()
})

watch(expanded, (open) => {
  if (open) {
    void drawDialog()
  }
})

watch(dialogContainer, (el) => {
  if (el && expanded.value) {
    void drawDialog()
  }
})

onBeforeUnmount(() => {
  mounted?.destroy()
  dialogMounted?.destroy()
  if (copyTimer) clearTimeout(copyTimer)
})
</script>

<template>
  <div class="agora-block mermaid-shell">
    <span v-if="!closed" class="gu-pending" aria-hidden="true"><i /><i /><i /></span>

    <template v-else-if="failed">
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
        <pre class="agora-block-source">{{ node.code }}</pre>
      </div>
    </template>

    <template v-else>
      <div v-if="rendered" class="agora-block-action">
        <IconButton variant="ghost" size="sm" :label="t('genui.expandDiagram')" @click="openExpand">
          <span class="agora-block-icon-wrap" aria-hidden="true">
            <Maximize :size="14" color="currentColor" trigger="none" />
          </span>
        </IconButton>
      </div>
      <div class="agora-block-body mermaid-scroll">
        <div ref="container" class="gu-mermaid" />
      </div>
    </template>

    <Dialog
      :is-open="expanded"
      width="min(92vw, 960px)"
      max-height="min(86vh, 760px)"
      purpose="info"
      :padding="0"
      @open-change="onDialogOpenChange"
    >
      <div class="mermaid-dialog-shell">
        <div class="mermaid-dialog-head">
          <DialogHeader
            :title="t('genui.diagramPreview')"
            has-close-button
            has-divider
            @open-change="onDialogOpenChange"
          />
        </div>
        <div class="mermaid-dialog-body">
          <div ref="dialogContainer" class="gu-mermaid is-expanded" />
        </div>
      </div>
    </Dialog>
  </div>
</template>

<style scoped>
.mermaid-scroll {
  overflow-x: auto;
  overscroll-behavior-x: contain;
  text-align: center;
}

.gu-mermaid {
  --pele-bg: transparent;
  --pele-fg: var(--astryx-color-text-primary);
  --pele-muted: var(--agora-text-muted);
  --pele-line: var(--agora-text-muted);
  --pele-surface: var(--agora-surface-subtle);
  --pele-surface-alt: var(--agora-neutral);
  --pele-border: var(--agora-border);
  --pele-accent: var(--astryx-color-text-primary);
  --pele-font: var(--agora-font-sans);
  --pele-font-mono: var(--agora-font-mono);
  --pele-radius: 8px;
  display: inline-flex;
  justify-content: center;
  min-width: 100%;
  animation: gu-fade-in 140ms ease both;
}

.gu-mermaid :deep(svg) {
  display: block;
  flex-shrink: 0;
  /* Override pele's inline max-width: 100% so wide diagrams scroll at 1x instead of shrinking,
     while keeping natural pixel width so narrow TD diagrams are never upscaled. */
  max-width: none !important;
  height: auto;
}

.mermaid-dialog-shell {
  display: flex;
  flex-direction: column;
  max-height: min(86vh, 760px);
  min-height: 0;
}

.mermaid-dialog-head {
  padding: 14px 20px 0;
  flex-shrink: 0;
}

.mermaid-dialog-body {
  flex: 1;
  min-height: 0;
  overflow: auto;
  padding: 20px;
  text-align: center;
}

@media (prefers-reduced-motion: reduce) {
  .gu-mermaid {
    animation: none;
  }
}
</style>
