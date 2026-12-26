<script setup lang="ts">
import MarkdownRender from 'markstream-vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'

withDefaults(
  defineProps<{
    content: string
    customId?: string
    streaming?: boolean
  }>(),
  {
    streaming: false,
  },
)

const isDark = ref(false)
let mediaQuery: MediaQueryList | null = null
let observer: MutationObserver | null = null

function syncDarkMode() {
  if (typeof window === 'undefined') return
  const scheme = document.documentElement.style.colorScheme
  if (scheme === 'dark') {
    isDark.value = true
  } else if (scheme === 'light') {
    isDark.value = false
  } else {
    isDark.value = window.matchMedia('(prefers-color-scheme: dark)').matches
  }
}

onMounted(() => {
  syncDarkMode()
  mediaQuery = window.matchMedia('(prefers-color-scheme: dark)')
  mediaQuery.addEventListener('change', syncDarkMode)
  observer = new MutationObserver(syncDarkMode)
  observer.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  })
})

onBeforeUnmount(() => {
  mediaQuery?.removeEventListener('change', syncDarkMode)
  observer?.disconnect()
})

const codeBlockProps = computed(() => ({
  theme: { light: 'vitesse-light', dark: 'vitesse-dark' },
}))

const codeBlockOptions = {
  fontFamily: 'var(--agora-font-mono)',
}
</script>

<template>
  <MarkdownRender
    class="agora-markdown"
    :custom-id="customId"
    :content="content"
    :final="!streaming"
    :smooth-streaming="streaming ? 'auto' : false"
    :fade="false"
    :typewriter="false"
    :is-dark="isDark"
    :code-block-props="codeBlockProps"
    :code-block-options="codeBlockOptions"
  />
</template>

<style scoped>
.agora-markdown {
  --ms-text-body: 0.875rem;
  --ms-leading-body: 1.6;
  --ms-text-h1: 1.375rem;
  --ms-text-h2: 1.1875rem;
  --ms-text-h3: 1.0625rem;
  --ms-text-h4: 0.96875rem;
  --ms-text-h5: 0.90625rem;
  --ms-text-h6: 0.875rem;
  --ms-leading-h1: 1.3;
  --ms-leading-h2: 1.35;
  --ms-leading-h3: 1.38;
  --ms-weight-h1: 700;
  --ms-weight-h2: 600;
  --ms-weight-h3: 600;
  --ms-weight-h4: 600;
  --ms-flow-paragraph-y: 0.45em;
  --ms-flow-list-item-y: 0.22em;
  --ms-flow-heading-1-mt: 0.85em;
  --ms-flow-heading-1-mb: 0.4em;
  --ms-flow-heading-2-mt: 0.8em;
  --ms-flow-heading-2-mb: 0.35em;
  --ms-flow-heading-3-mt: 0.7em;
  --ms-flow-heading-3-mb: 0.3em;
  --ms-flow-heading-4-mt: 0.6em;
  --ms-flow-heading-4-mb: 0.25em;
  --ms-flow-heading-5-mt: 0.5em;
  --ms-flow-heading-5-mb: 0.2em;
  --ms-flow-heading-6-mt: 0.45em;
  --ms-flow-heading-6-mb: 0.2em;
}

.agora-markdown.markdown-renderer {
  content-visibility: visible;
  contain-intrinsic-size: none;
}

.agora-markdown :deep(p) {
  margin: 0.45em 0;
  line-height: 1.6;
}

.agora-markdown :deep(p:first-child) {
  margin-top: 0;
}

.agora-markdown :deep(p:last-child) {
  margin-bottom: 0;
}

.agora-markdown :deep(ul),
.agora-markdown :deep(ol) {
  margin: 0.42em 0;
  padding-left: 1.35em;
}

.agora-markdown :deep(li) {
  margin: 0.22em 0;
  line-height: 1.55;
}

.agora-markdown :deep(li > p) {
  margin: 0.18em 0;
}

.agora-markdown :deep(h1) {
  margin: 1em 0 0.4em;
  font-size: var(--ms-text-h1);
  font-weight: var(--ms-weight-h1);
  line-height: var(--ms-leading-h1);
}

.agora-markdown :deep(h2) {
  margin: 1em 0 0.35em;
  font-size: var(--ms-text-h2);
  font-weight: var(--ms-weight-h2);
  line-height: var(--ms-leading-h2);
}

.agora-markdown :deep(h3) {
  margin: 0.7em 0 0.3em;
  font-size: var(--ms-text-h3);
  font-weight: var(--ms-weight-h3);
  line-height: var(--ms-leading-h3);
}

.agora-markdown :deep(h4) {
  margin: 0.6em 0 0.25em;
  font-size: var(--ms-text-h4);
  font-weight: var(--ms-weight-h4);
  line-height: 1.4;
}

.agora-markdown :deep(h5) {
  margin: 0.5em 0 0.2em;
  font-size: var(--ms-text-h5);
  font-weight: 600;
  line-height: 1.45;
}

.agora-markdown :deep(h6) {
  margin: 0.45em 0 0.2em;
  font-size: var(--ms-text-h6);
  font-weight: 600;
  line-height: 1.45;
  opacity: 0.85;
}

.agora-markdown :deep(.node-slot:first-child :is(h1, h2)),
.agora-markdown > :deep(:is(h1, h2):first-child),
.agora-markdown :deep(h3:first-child),
.agora-markdown :deep(h4:first-child),
.agora-markdown :deep(h5:first-child),
.agora-markdown :deep(h6:first-child) {
  margin-top: 0;
}

.agora-markdown :deep(a) {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.agora-markdown :deep(pre),
.agora-markdown :deep(.code-block-container),
.agora-markdown :deep(blockquote) {
  max-width: 100%;
  margin: 0.45em 0;
}

.agora-markdown :deep(blockquote) {
  padding-left: 0.85em;
  border-left: 2px solid var(--agora-border);
  color: var(--astryx-color-text-secondary);
}
</style>
