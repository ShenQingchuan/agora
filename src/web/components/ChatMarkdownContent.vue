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
  --ms-text-body: 0.90625rem;
  --ms-leading-body: 1.6;
  --ms-text-h1: 1.25rem;
  --ms-text-h2: 1.125rem;
  --ms-text-h3: 1rem;
  --ms-weight-h1: 700;
  --ms-weight-h2: 600;
  --ms-weight-h3: 600;
  --ms-flow-paragraph-y: 0.45em;
  --ms-flow-list-item-y: 0.22em;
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
  margin: 0.4em 0;
  padding-left: 1.35em;
}

.agora-markdown :deep(li) {
  margin: 0.2em 0;
  line-height: 1.55;
}

.agora-markdown :deep(a) {
  color: inherit;
  text-decoration: underline;
  text-underline-offset: 2px;
}

.agora-markdown :deep(blockquote) {
  margin: 0.5em 0;
  padding-left: 0.85em;
  border-left: 2px solid var(--agora-border);
  color: var(--astryx-color-text-secondary);
}
</style>
