<script setup lang="ts">
import type Artplayer from 'artplayer'
import type { PostMediaDTO } from '../../../core/db/types'
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolveApiUrl } from '../../utils/runtime'

const props = defineProps<{
  media: PostMediaDTO
  compact?: boolean
}>()

const { t, locale } = useI18n()

const playing = ref(false)
const loading = ref(false)
const loadError = ref(false)
const containerRef = ref<HTMLDivElement | null>(null)

let player: Artplayer | null = null
let unmounted = false

const resolvedVideoUrl = computed(() => resolveApiUrl(props.media.url))
const resolvedPosterUrl = computed(() =>
  props.media.posterUrl ? resolveApiUrl(props.media.posterUrl) : '',
)

const formattedDuration = computed(() => {
  const sec = props.media.durationSec
  if (!sec || !Number.isFinite(sec) || sec <= 0) return ''
  const total = Math.floor(sec)
  const h = Math.floor(total / 3600)
  const m = Math.floor((total % 3600) / 60)
  const s = total % 60
  if (h > 0) {
    return `${h}:${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`
  }
  return `${m}:${String(s).padStart(2, '0')}`
})

function destroyPlayer(removeHtml = false) {
  if (player) {
    try {
      player.destroy(removeHtml)
    } catch {
      // Ignore cleanup errors if DOM node is already detached
    }
    player = null
  }
}

async function startPlayback() {
  if (playing.value || loading.value) return
  playing.value = true
  loading.value = true
  loadError.value = false

  try {
    const [{ default: ArtplayerCtor }] = await Promise.all([import('artplayer'), nextTick()])
    if (unmounted || !playing.value || !containerRef.value) return

    destroyPlayer(true)
    player = new ArtplayerCtor({
      container: containerRef.value,
      url: resolvedVideoUrl.value,
      poster: resolvedPosterUrl.value || undefined,
      playsInline: true,
      autoplay: true,
      pip: true,
      fullscreen: true,
      fullscreenWeb: true,
      playbackRate: true,
      aspectRatio: false,
      autoSize: false,
      theme: '#ffffff',
      lang: locale.value.toLowerCase().startsWith('zh') ? 'zh-cn' : 'en',
    })
  } catch {
    if (!unmounted) {
      loadError.value = true
      playing.value = false
    }
  } finally {
    if (!unmounted) {
      loading.value = false
    }
  }
}

watch(
  () => props.media.url,
  () => {
    destroyPlayer(true)
    playing.value = false
    loading.value = false
    loadError.value = false
  },
)

onBeforeUnmount(() => {
  unmounted = true
  destroyPlayer(false)
})
</script>

<template>
  <div class="post-video-player" :class="{ 'is-compact': compact }" @click.stop>
    <button
      v-if="!playing"
      type="button"
      class="video-poster-facade"
      :aria-label="t('media.playVideo')"
      @click="startPlayback"
    >
      <img
        v-if="resolvedPosterUrl"
        :src="resolvedPosterUrl"
        :alt="media.alt || media.title || t('media.playVideo')"
        loading="lazy"
        decoding="async"
        class="video-poster-img"
      />
      <div v-else class="video-poster-fallback" />

      <div class="video-poster-scrim" />

      <span class="video-play-circle" aria-hidden="true">
        <svg viewBox="0 0 24 24" width="24" height="24" fill="currentColor">
          <path
            d="M8.5 5.6c0-.8.9-1.3 1.6-.9l9.5 6.4c.6.4.6 1.4 0 1.8l-9.5 6.4c-.7.4-1.6-.1-1.6-.9V5.6z"
          />
        </svg>
      </span>

      <span v-if="formattedDuration" class="video-duration-pill">
        {{ formattedDuration }}
      </span>

      <span v-if="loadError" class="video-error-pill">
        {{ t('media.videoError') }}
      </span>
    </button>

    <div v-else class="video-player-stage">
      <div ref="containerRef" class="video-artplayer-mount" />
      <div v-if="loading" class="video-loading-overlay">
        <span class="video-loading-spinner" aria-hidden="true" />
        <span class="video-loading-label">{{ t('media.loadingVideo') }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.post-video-player {
  position: relative;
  width: 100%;
  aspect-ratio: 16 / 9;
  border-radius: 16px;
  border: 1px solid var(--agora-border);
  overflow: hidden;
  background: #0d0d0f;
}

.post-video-player.is-compact {
  max-height: 220px;
}

.video-poster-facade {
  position: relative;
  display: block;
  width: 100%;
  height: 100%;
  padding: 0;
  border: none;
  background: transparent;
  cursor: pointer;
  overflow: hidden;
}

.video-poster-img {
  display: block;
  width: 100%;
  height: 100%;
  object-fit: cover;
  transition: transform 240ms cubic-bezier(0.22, 1, 0.36, 1);
}

.video-poster-facade:hover .video-poster-img {
  transform: scale(1.015);
}

.video-poster-fallback {
  width: 100%;
  height: 100%;
  background: radial-gradient(circle at 50% 40%, #24262d 0%, #101114 100%);
}

.video-poster-scrim {
  position: absolute;
  inset: 0;
  background: linear-gradient(
    to top,
    rgba(0, 0, 0, 0.42) 0%,
    rgba(0, 0, 0, 0.08) 45%,
    rgba(0, 0, 0, 0.04) 100%
  );
  pointer-events: none;
}

.video-play-circle {
  position: absolute;
  top: 50%;
  left: 50%;
  transform: translate(-50%, -50%);
  width: 54px;
  height: 54px;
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

.video-poster-facade:hover .video-play-circle {
  transform: translate(-50%, -50%) scale(1.06);
  background: rgba(0, 0, 0, 0.68);
}

.video-duration-pill {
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

.video-error-pill {
  position: absolute;
  left: 10px;
  bottom: 10px;
  padding: 3px 9px;
  border-radius: 6px;
  background: rgba(220, 38, 38, 0.85);
  color: #ffffff;
  font-size: 12px;
  font-weight: 500;
}

.video-player-stage {
  position: relative;
  width: 100%;
  height: 100%;
}

.video-artplayer-mount {
  width: 100%;
  height: 100%;
}

.video-loading-overlay {
  position: absolute;
  inset: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 8px;
  background: rgba(13, 13, 15, 0.82);
  color: rgba(255, 255, 255, 0.86);
  font-size: 12.5px;
}

.video-loading-spinner {
  width: 24px;
  height: 24px;
  border-radius: 9999px;
  border: 2px solid rgba(255, 255, 255, 0.24);
  border-top-color: #ffffff;
  animation: video-spin 0.8s linear infinite;
}

@keyframes video-spin {
  to {
    transform: rotate(360deg);
  }
}
</style>
