<script setup lang="ts">
import MarkdownRender from 'markstream-vue'
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { installGenUi } from './genui/install'

installGenUi()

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
  --ms-text-body: 0.90625rem;
  --ms-leading-body: 1.55;
  --ms-text-h1: 1.5rem;
  --ms-text-h2: 1.25rem;
  --ms-text-h3: 1.09375rem;
  --ms-text-h4: 0.96875rem;
  --ms-text-h5: 0.90625rem;
  --ms-text-h6: 0.875rem;
  --ms-leading-h1: 1.25;
  --ms-leading-h2: 1.3;
  --ms-leading-h3: 1.35;
  --ms-weight-h1: 700;
  --ms-weight-h2: 650;
  --ms-weight-h3: 600;
  --ms-weight-h4: 600;
  --ms-flow-paragraph-y: 0;
  --ms-flow-list-item-y: 0.15em;
  --ms-flow-heading-1-mt: 1.25em;
  --ms-flow-heading-1-mb: 0.4em;
  --ms-flow-heading-2-mt: 1.15em;
  --ms-flow-heading-2-mb: 0.35em;
  --ms-flow-heading-3-mt: 1em;
  --ms-flow-heading-3-mb: 0.3em;
  --ms-flow-heading-4-mt: 0.9em;
  --ms-flow-heading-4-mb: 0.25em;
  --ms-flow-heading-5-mt: 0.5em;
  --ms-flow-heading-5-mb: 0.15em;
  --ms-flow-heading-6-mt: 0.45em;
  --ms-flow-heading-6-mb: 0.15em;
  font-size: var(--ms-text-body);
  line-height: var(--ms-leading-body);
  letter-spacing: -0.006em;
  font-kerning: normal;
  overflow-wrap: anywhere;
  text-autospace: normal;
  text-spacing-trim: normal;
}

.agora-markdown.markdown-renderer {
  content-visibility: visible;
  contain-intrinsic-size: none;
}

/* markstream-vue wraps blocks in .node-slot (non-collapsing margins), so use bottom-only flow rhythm */
.agora-markdown :deep(p) {
  margin: 0 0 0.5em;
  line-height: var(--ms-leading-body);
  text-wrap: pretty;
}

@supports (hanging-punctuation: first) {
  .agora-markdown :deep(p:lang(ja)) {
    text-wrap: wrap;
  }
}

.agora-markdown :deep(p:lang(zh)),
.agora-markdown :deep(li:lang(zh)),
.agora-markdown :deep(p:lang(ja)),
.agora-markdown :deep(li:lang(ja)) {
  hanging-punctuation: allow-end;
}

.agora-markdown :deep(ul),
.agora-markdown :deep(ol) {
  margin: 0 0 0.5em;
  padding-left: 1.35em;
}

.agora-markdown :deep(li) {
  margin: 0.15em 0;
  line-height: var(--ms-leading-body);
}

.agora-markdown :deep(li::marker) {
  color: var(--agora-text-muted);
}

.agora-markdown :deep(li > p) {
  margin: 0;
}

.agora-markdown :deep(strong) {
  font-weight: 600;
}

.agora-markdown :deep(em:lang(zh)),
.agora-markdown :deep(em:lang(ja)) {
  font-style: normal;
  font-weight: 500;
}

.agora-markdown :deep(h1),
.agora-markdown :deep(h2),
.agora-markdown :deep(h3),
.agora-markdown :deep(h4) {
  text-wrap: balance;
}

.agora-markdown :deep(h1) {
  margin: var(--ms-flow-heading-1-mt) 0 var(--ms-flow-heading-1-mb);
  font-size: var(--ms-text-h1);
  font-weight: var(--ms-weight-h1);
  line-height: var(--ms-leading-h1);
  letter-spacing: -0.025em;
}

.agora-markdown :deep(h2) {
  margin: var(--ms-flow-heading-2-mt) 0 var(--ms-flow-heading-2-mb);
  font-size: var(--ms-text-h2);
  font-weight: var(--ms-weight-h2);
  line-height: var(--ms-leading-h2);
  letter-spacing: -0.02em;
}

.agora-markdown :deep(h3) {
  margin: var(--ms-flow-heading-3-mt) 0 var(--ms-flow-heading-3-mb);
  font-size: var(--ms-text-h3);
  font-weight: var(--ms-weight-h3);
  line-height: var(--ms-leading-h3);
  letter-spacing: -0.014em;
}

.agora-markdown :deep(h4) {
  margin: var(--ms-flow-heading-4-mt) 0 var(--ms-flow-heading-4-mb);
  font-size: var(--ms-text-h4);
  font-weight: var(--ms-weight-h4);
  line-height: 1.4;
  letter-spacing: -0.008em;
}

.agora-markdown :deep(h5) {
  margin: var(--ms-flow-heading-5-mt) 0 var(--ms-flow-heading-5-mb);
  font-size: var(--ms-text-h5);
  font-weight: 600;
  line-height: 1.45;
}

.agora-markdown :deep(h6) {
  margin: var(--ms-flow-heading-6-mt) 0 var(--ms-flow-heading-6-mb);
  font-size: var(--ms-text-h6);
  font-weight: 600;
  line-height: 1.45;
  color: var(--astryx-color-text-secondary);
}

/* Only trim outer edges of the entire rendered markdown block, including nested .node-content wrappers */
.agora-markdown
  :deep(.node-slot:first-child :is(p, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6):first-child),
.agora-markdown > :deep(:first-child) {
  margin-top: 0;
}

.agora-markdown
  :deep(.node-slot:last-child :is(p, ul, ol, pre, blockquote, h1, h2, h3, h4, h5, h6):last-child),
.agora-markdown > :deep(:last-child) {
  margin-bottom: 0;
}

.agora-markdown :deep(a) {
  color: inherit;
  text-decoration: underline;
  text-decoration-thickness: 1px;
  text-decoration-color: color-mix(in srgb, currentColor 38%, transparent);
  text-underline-offset: 0.28em;
  transition: text-decoration-color 120ms ease;
}

.agora-markdown :deep(a:hover) {
  text-decoration-color: currentColor;
}

.agora-markdown :deep(hr) {
  border: none;
  border-top: 1px solid var(--agora-border);
  margin: 0.75em 0;
}

.agora-markdown :deep(pre),
.agora-markdown :deep(code) {
  text-autospace: no-autospace;
  text-spacing-trim: space-all;
}

.agora-markdown :deep(pre),
.agora-markdown :deep(.code-block-container),
.agora-markdown :deep(blockquote) {
  max-width: 100%;
  margin: 0.5em 0;
}

.agora-markdown :deep(blockquote) {
  padding-left: 0.85em;
  border-left: 2px solid var(--agora-border);
  color: var(--astryx-color-text-secondary);
}
</style>
