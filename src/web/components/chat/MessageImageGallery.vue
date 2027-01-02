<script setup lang="ts">
import { ImageOff } from 'kubai-icons-vue/duotone'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import type { ChatImageRefDTO } from '../../../core/actor/protocol'
import type { PostMediaDTO } from '../../../core/db/types'
import { resolveApiUrl } from '../../utils/runtime'
import MediaLightbox from '../media/MediaLightbox.vue'

const props = defineProps<{
  images: ChatImageRefDTO[]
  hasText?: boolean
}>()

const { t } = useI18n()
const brokenIds = ref<Set<string>>(new Set())
const lightboxOpen = ref(false)
const lightboxStartIndex = ref(0)

const clampedImages = computed(() => props.images.slice(0, 4))
const layoutCount = computed(() => clampedImages.value.length)

const lightboxItems = computed<PostMediaDTO[]>(() =>
  clampedImages.value.map((img, idx) => ({
    id: img.id,
    postId: '',
    kind: 'image',
    url: img.url,
    posterUrl: null,
    mimeType: img.mimeType,
    alt: img.alt || img.name || t('media.chatImageAlt', { index: idx + 1 }),
    title: '',
    author: '',
    provider: '',
    durationSec: null,
    width: img.width ?? null,
    height: img.height ?? null,
    sortOrder: idx,
  })),
)

function singleAspectStyle(img: ChatImageRefDTO): Record<string, string> {
  if (layoutCount.value !== 1) return {}
  if (img.width && img.height && img.width > 0 && img.height > 0) {
    return { aspectRatio: `${img.width} / ${img.height}` }
  }
  return { aspectRatio: '4 / 3' }
}

function handleImgError(id: string) {
  if (brokenIds.value.has(id)) return
  const next = new Set(brokenIds.value)
  next.add(id)
  brokenIds.value = next
}

function openLightbox(index: number) {
  const target = clampedImages.value[index]
  if (!target || brokenIds.value.has(target.id)) return
  lightboxStartIndex.value = index
  lightboxOpen.value = true
}
</script>

<template>
  <div
    v-if="layoutCount > 0"
    class="chat-img-gallery"
    :class="[`is-count-${layoutCount}`, { 'has-text': hasText }]"
  >
    <button
      v-for="(img, idx) in clampedImages"
      :key="img.id"
      type="button"
      class="chat-img-cell"
      :class="[`is-cell-${idx}`, { 'is-broken': brokenIds.has(img.id) }]"
      :style="singleAspectStyle(img)"
      :aria-label="img.alt || img.name || t('media.chatImageAlt', { index: idx + 1 })"
      @click.stop="openLightbox(idx)"
    >
      <span
        v-if="brokenIds.has(img.id)"
        class="chat-img-broken"
        :title="t('media.chatImageUnavailable')"
      >
        <span class="icon-wrap" aria-hidden="true">
          <ImageOff :size="18" color="currentColor" trigger="none" />
        </span>
      </span>
      <img
        v-else
        :src="resolveApiUrl(img.url)"
        :alt="img.alt || img.name || t('media.chatImageAlt', { index: idx + 1 })"
        loading="lazy"
        class="chat-img"
        @error="handleImgError(img.id)"
      />
    </button>

    <MediaLightbox
      :open="lightboxOpen"
      :images="lightboxItems"
      :start-index="lightboxStartIndex"
      @close="lightboxOpen = false"
    />
  </div>
</template>

<style scoped>
.chat-img-gallery {
  display: grid;
  gap: 4px;
  max-width: min(280px, 100%);
  width: 100%;
}

.chat-img-gallery.has-text {
  margin-bottom: 6px;
}

.chat-img-gallery.is-count-1 {
  grid-template-columns: minmax(0, 1fr);
}

.chat-img-gallery.is-count-2,
.chat-img-gallery.is-count-3,
.chat-img-gallery.is-count-4 {
  grid-template-columns: repeat(2, minmax(0, 1fr));
}

.chat-img-cell {
  position: relative;
  display: block;
  width: 100%;
  padding: 0;
  border: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  overflow: hidden;
  cursor: zoom-in;
  border-radius: 4px;
}

.chat-img-cell.is-broken {
  cursor: default;
}

.chat-img-cell:focus-visible {
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: 1px;
  z-index: 1;
}

.chat-img-gallery.is-count-1 .chat-img-cell {
  max-width: 280px;
  max-height: 240px;
  border-radius: 12px;
}

.chat-img-gallery.is-count-2 .chat-img-cell,
.chat-img-gallery.is-count-4 .chat-img-cell {
  aspect-ratio: 1 / 1;
}

.chat-img-gallery.is-count-2 .is-cell-0 {
  border-radius: 12px 4px 4px 12px;
}

.chat-img-gallery.is-count-2 .is-cell-1 {
  border-radius: 4px 12px 12px 4px;
}

.chat-img-gallery.is-count-3 .is-cell-0 {
  grid-row: span 2;
  height: 100%;
  min-height: 100%;
  border-radius: 12px 4px 4px 12px;
}

.chat-img-gallery.is-count-3 .is-cell-1 {
  aspect-ratio: 1 / 1;
  border-radius: 4px 12px 4px 4px;
}

.chat-img-gallery.is-count-3 .is-cell-2 {
  aspect-ratio: 1 / 1;
  border-radius: 4px 4px 12px 4px;
}

.chat-img-gallery.is-count-4 .is-cell-0 {
  border-radius: 12px 4px 4px 4px;
}

.chat-img-gallery.is-count-4 .is-cell-1 {
  border-radius: 4px 12px 4px 4px;
}

.chat-img-gallery.is-count-4 .is-cell-2 {
  border-radius: 4px 4px 4px 12px;
}

.chat-img-gallery.is-count-4 .is-cell-3 {
  border-radius: 4px 4px 12px 4px;
}

.chat-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: filter 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.chat-img-cell:hover .chat-img {
  filter: brightness(0.96);
}

.chat-img-broken {
  width: 100%;
  height: 100%;
  min-height: 72px;
  display: grid;
  place-items: center;
  color: var(--agora-text-muted);
  background: var(--agora-surface-subtle);
}

.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap :deep(svg) {
  display: block;
}

@media (max-width: 600px) {
  .chat-img-gallery {
    max-width: min(240px, 100%);
  }

  .chat-img-gallery.is-count-1 .chat-img-cell {
    max-width: 240px;
  }
}

@media (prefers-reduced-motion: reduce) {
  .chat-img {
    transition: none;
  }
}
</style>
