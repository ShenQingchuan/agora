<script setup lang="ts">
import type { PostMediaDTO } from '../../../core/db/types'
import { computed, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolveApiUrl } from '../../utils/runtime'
import MediaLightbox from './MediaLightbox.vue'
import PostVideoPlayer from './PostVideoPlayer.vue'

const props = defineProps<{
  media: PostMediaDTO[]
  compact?: boolean
}>()

const { t } = useI18n()

const lightboxOpen = ref(false)
const lightboxIndex = ref(0)
const singleNaturalRatio = ref<number | null>(null)

const images = computed(() => props.media.filter((item) => item.kind === 'image').slice(0, 4))
const videoItem = computed(() => props.media.find((item) => item.kind === 'video') ?? null)
const videoCardItem = computed(() => props.media.find((item) => item.kind === 'video_card') ?? null)

const singleImage = computed(() => (images.value.length === 1 ? (images.value[0] ?? null) : null))

const singleImageRatio = computed(() => {
  const img = singleImage.value
  if (!img) return null
  if (img.width && img.height && img.width > 0 && img.height > 0) {
    return img.width / img.height
  }
  return singleNaturalRatio.value
})

const isSingleTall = computed(() => {
  const ratio = singleImageRatio.value
  return ratio !== null && ratio < 0.92
})

const videoCardPoster = computed(() =>
  videoCardItem.value?.posterUrl ? resolveApiUrl(videoCardItem.value.posterUrl) : '',
)

const videoCardDuration = computed(() => formatDuration(videoCardItem.value?.durationSec ?? null))

const videoCardPlatform = computed(() => {
  const item = videoCardItem.value
  if (!item) return ''
  const raw = item.provider.trim().toLowerCase()
  if (raw === 'bilibili') return 'Bilibili'
  if (raw === 'youtube') return 'YouTube'
  if (raw === 'x' || raw === 'twitter') return 'X'
  if (raw === 'vimeo') return 'Vimeo'
  if (raw) return item.provider.trim()
  try {
    return new URL(item.url).hostname.replace(/^www\./, '')
  } catch {
    return ''
  }
})

const hasVideoCardMeta = computed(() => {
  const item = videoCardItem.value
  if (!item) return false
  return Boolean(item.title?.trim() || item.author?.trim())
})

function formatDuration(sec: number | null): string {
  if (!sec || !Number.isFinite(sec) || sec <= 0) return ''
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${m}:${String(s).padStart(2, '0')}`
}

function handleSingleLoad(e: Event) {
  const img = e.target as HTMLImageElement | null
  if (!img || !img.naturalWidth || !img.naturalHeight) return
  singleNaturalRatio.value = img.naturalWidth / img.naturalHeight
}

function openLightbox(index: number) {
  lightboxIndex.value = index
  lightboxOpen.value = true
}

watch(
  () => singleImage.value?.id,
  () => {
    singleNaturalRatio.value = null
  },
)
</script>

<template>
  <div
    v-if="images.length > 0 || videoItem || videoCardItem"
    class="post-media-gallery"
    :class="{ 'is-compact': compact }"
    @click.stop
  >
    <!-- Single image -->
    <div v-if="singleImage" class="media-single-frame" :class="{ 'is-tall': isSingleTall }">
      <button type="button" class="media-tile media-single-tile" @click.stop="openLightbox(0)">
        <img
          :src="resolveApiUrl(singleImage.url)"
          :alt="singleImage.alt || t('media.imageAlt', { index: 1 })"
          loading="lazy"
          decoding="async"
          class="media-single-img"
          :class="{ 'is-tall': isSingleTall }"
          @load="handleSingleLoad"
        />
      </button>
    </div>

    <!-- 2–4 image grid -->
    <div
      v-else-if="images.length > 1"
      class="media-grid"
      :class="`is-count-${images.length}`"
      role="group"
      :aria-label="t('media.imageGallery')"
    >
      <button
        v-for="(img, idx) in images"
        :key="img.id"
        type="button"
        class="media-tile media-grid-tile"
        :class="{ 'is-bento-lead': images.length === 3 && idx === 0 }"
        @click.stop="openLightbox(idx)"
      >
        <img
          :src="resolveApiUrl(img.url)"
          :alt="img.alt || t('media.imageAlt', { index: idx + 1 })"
          loading="lazy"
          decoding="async"
          class="media-grid-img"
        />
      </button>
    </div>

    <!-- Direct video (R2 / MP4 / WebM) -->
    <PostVideoPlayer v-else-if="videoItem" :media="videoItem" :compact="compact" />

    <!-- External video preview card (Bilibili / YouTube / X) -->
    <a
      v-else-if="videoCardItem"
      :href="videoCardItem.url"
      target="_blank"
      rel="noopener noreferrer"
      class="video-card"
      :aria-label="videoCardItem.title || t('media.openVideo')"
      @click.stop
    >
      <div class="video-card-cover">
        <img
          v-if="videoCardPoster"
          :src="videoCardPoster"
          :alt="videoCardItem.alt || videoCardItem.title || t('media.openVideo')"
          loading="lazy"
          decoding="async"
          class="video-card-poster"
        />
        <div v-else class="video-card-fallback" />

        <div class="video-card-scrim" />

        <span class="video-card-play" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="22" height="22" fill="currentColor">
            <path
              d="M8.5 5.6c0-.8.9-1.3 1.6-.9l9.5 6.4c.6.4.6 1.4 0 1.8l-9.5 6.4c-.7.4-1.6-.1-1.6-.9V5.6z"
            />
          </svg>
        </span>

        <span v-if="videoCardPlatform" class="video-card-platform">
          {{ videoCardPlatform }}
        </span>

        <span v-if="videoCardDuration" class="video-card-duration">
          {{ videoCardDuration }}
        </span>
      </div>

      <div v-if="hasVideoCardMeta" class="video-card-meta">
        <div v-if="videoCardItem.title?.trim()" class="video-card-title">
          {{ videoCardItem.title.trim() }}
        </div>
        <div v-if="videoCardItem.author?.trim()" class="video-card-author">
          {{ videoCardItem.author.trim() }}
        </div>
      </div>
    </a>

    <MediaLightbox
      v-if="images.length > 0"
      :open="lightboxOpen"
      :images="images"
      :start-index="lightboxIndex"
      @close="lightboxOpen = false"
    />
  </div>
</template>

<style scoped>
.post-media-gallery {
  margin-top: 2px;
  width: 100%;
  min-width: 0;
}

.media-tile {
  display: block;
  padding: 0;
  margin: 0;
  border: none;
  background: var(--agora-surface-subtle);
  cursor: pointer;
  overflow: hidden;
  position: relative;
}

.media-tile:focus-visible {
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: -2px;
}

/* Single image */
.media-single-frame {
  width: 100%;
  max-width: 100%;
  border-radius: 16px;
  border: 1px solid var(--agora-border);
  overflow: hidden;
  background: var(--agora-surface-subtle);
}

.media-single-frame.is-tall {
  width: fit-content;
}

.media-single-tile {
  width: 100%;
  line-height: 0;
}

.media-single-img {
  display: block;
  width: 100%;
  max-width: 100%;
  max-height: 480px;
  height: auto;
  object-fit: cover;
  transition: filter 160ms ease;
}

.media-single-img.is-tall {
  width: auto;
  max-width: 100%;
  max-height: 480px;
  object-fit: contain;
}

.post-media-gallery.is-compact .media-single-img,
.post-media-gallery.is-compact .media-single-img.is-tall {
  max-height: 220px;
}

@media (max-width: 640px) {
  .media-single-img,
  .media-single-img.is-tall {
    max-height: 380px;
  }

  .post-media-gallery.is-compact .media-single-img,
  .post-media-gallery.is-compact .media-single-img.is-tall {
    max-height: 200px;
  }
}

/* Multi-image grid (2, 3, 4) */
.media-grid {
  display: grid;
  gap: 2px;
  aspect-ratio: 16 / 9;
  width: 100%;
  border-radius: 16px;
  border: 1px solid var(--agora-border);
  overflow: hidden;
  background: var(--agora-border);
}

.post-media-gallery.is-compact .media-grid {
  max-height: 220px;
}

.media-grid.is-count-2 {
  grid-template-columns: 1fr 1fr;
}

.media-grid.is-count-3,
.media-grid.is-count-4 {
  grid-template-columns: 1fr 1fr;
  grid-template-rows: 1fr 1fr;
}

.media-grid-tile {
  width: 100%;
  height: 100%;
  min-height: 0;
  min-width: 0;
}

.media-grid-tile.is-bento-lead {
  grid-row: 1 / 3;
}

.media-grid-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: filter 160ms ease;
}

.media-tile:hover .media-single-img,
.media-tile:hover .media-grid-img {
  filter: brightness(0.95);
}

/* External video preview card */
.video-card {
  display: flex;
  flex-direction: column;
  width: 100%;
  border-radius: 16px;
  border: 1px solid var(--agora-border);
  background: var(--agora-surface-subtle);
  overflow: hidden;
  text-decoration: none;
  color: inherit;
  transition: border-color 140ms ease;
}

.video-card:hover {
  border-color: var(--astryx-color-border-emphasized);
}

.video-card-cover {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  background: #101114;
  overflow: hidden;
}

.post-media-gallery.is-compact .video-card-cover {
  max-height: 180px;
}

.video-card-poster {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.video-card:hover .video-card-poster {
  transform: scale(1.018);
}

.video-card-fallback {
  width: 100%;
  height: 100%;
  background: linear-gradient(135deg, #21232a 0%, #101114 100%);
}

.video-card-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to top,
    rgba(0, 0, 0, 0.48) 0%,
    rgba(0, 0, 0, 0.08) 48%,
    rgba(0, 0, 0, 0.02) 100%
  );
  pointer-events: none;
}

.video-card-play {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 52px;
  height: 52px;
  border-radius: 9999px;
  background: rgba(0, 0, 0, 0.54);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  border: 1px solid rgba(255, 255, 255, 0.24);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  padding-left: 2px;
  box-shadow: 0 8px 24px rgba(0, 0, 0, 0.32);
  transition:
    transform 160ms cubic-bezier(0.22, 1, 0.36, 1),
    background 160ms ease;
}

.video-card:hover .video-card-play {
  transform: translate(-50%, -50%) scale(1.06);
  background: rgba(0, 0, 0, 0.68);
}

.video-card-platform {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 2px 8px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.66);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  color: rgba(255, 255, 255, 0.92);
  font-size: 11.5px;
  font-weight: 500;
  line-height: 1.45;
  max-width: 55%;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.video-card-duration {
  position: absolute;
  right: 10px;
  bottom: 10px;
  padding: 2px 7px;
  border-radius: 6px;
  background: rgba(0, 0, 0, 0.72);
  backdrop-filter: blur(6px);
  -webkit-backdrop-filter: blur(6px);
  color: #ffffff;
  font-size: 12px;
  font-weight: 600;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.video-card-meta {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 14px 12px;
  border-top: 1px solid var(--agora-border);
}

.post-media-gallery.is-compact .video-card-meta {
  padding: 8px 12px 10px;
}

.video-card-title {
  font-size: 14px;
  font-weight: 600;
  line-height: 1.35;
  color: var(--astryx-color-text-primary);
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.video-card-author {
  font-size: 12.5px;
  color: var(--agora-text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}
</style>
