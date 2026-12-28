<script setup lang="ts">
import type { PostMediaDTO } from '../../../core/db/types'
import { computed, onBeforeUnmount, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { resolveApiUrl } from '../../utils/runtime'

const props = defineProps<{
  open: boolean
  images: PostMediaDTO[]
  startIndex?: number
}>()

const emit = defineEmits<{
  close: []
}>()

const { t } = useI18n()

const currentIndex = ref(0)
const zoomed = ref(false)
const dragX = ref(0)
const isSwiping = ref(false)

let touchStartX = 0
let touchStartY = 0
let touchStartTime = 0
let lastTapTime = 0
let lastTapX = 0
let lastTapY = 0
let previousOverflow = ''
let bodyLocked = false

const totalCount = computed(() => props.images.length)
const currentImage = computed(() => props.images[currentIndex.value] ?? null)
const resolvedSrc = computed(() =>
  currentImage.value ? resolveApiUrl(currentImage.value.url) : '',
)
const hasPrev = computed(() => currentIndex.value > 0)
const hasNext = computed(() => currentIndex.value < totalCount.value - 1)

function clampIndex(idx: number): number {
  if (totalCount.value <= 0) return 0
  return Math.min(Math.max(idx, 0), totalCount.value - 1)
}

function goPrev() {
  if (!hasPrev.value) return
  zoomed.value = false
  dragX.value = 0
  currentIndex.value -= 1
}

function goNext() {
  if (!hasNext.value) return
  zoomed.value = false
  dragX.value = 0
  currentIndex.value += 1
}

function toggleZoom() {
  zoomed.value = !zoomed.value
  dragX.value = 0
}

function close() {
  zoomed.value = false
  dragX.value = 0
  emit('close')
}

function handleKeydown(e: KeyboardEvent) {
  if (!props.open) return
  if (e.key === 'Escape') {
    e.preventDefault()
    e.stopImmediatePropagation()
    close()
  } else if (e.key === 'ArrowLeft') {
    e.preventDefault()
    goPrev()
  } else if (e.key === 'ArrowRight') {
    e.preventDefault()
    goNext()
  }
}

function handleTouchStart(e: TouchEvent) {
  if (e.touches.length !== 1) return
  const touch = e.touches[0]
  if (!touch) return
  touchStartX = touch.clientX
  touchStartY = touch.clientY
  touchStartTime = Date.now()
  isSwiping.value = false
  dragX.value = 0
}

function handleTouchMove(e: TouchEvent) {
  if (zoomed.value || e.touches.length !== 1 || totalCount.value <= 1) return
  const touch = e.touches[0]
  if (!touch) return
  const dx = touch.clientX - touchStartX
  const dy = touch.clientY - touchStartY
  if (!isSwiping.value && Math.abs(dx) > 10 && Math.abs(dx) > Math.abs(dy) * 1.2) {
    isSwiping.value = true
  }
  if (isSwiping.value) {
    // Dampen drag when pulling past first/last image
    const atEdge = (dx > 0 && !hasPrev.value) || (dx < 0 && !hasNext.value)
    dragX.value = atEdge ? dx * 0.25 : dx
  }
}

function handleTouchEnd(e: TouchEvent) {
  const touch = e.changedTouches[0]
  if (!touch) return
  const dx = touch.clientX - touchStartX
  const dy = touch.clientY - touchStartY
  const elapsed = Date.now() - touchStartTime

  if (isSwiping.value && !zoomed.value) {
    isSwiping.value = false
    if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.2) {
      if (dx < 0 && hasNext.value) {
        goNext()
      } else if (dx > 0 && hasPrev.value) {
        goPrev()
      }
    }
    dragX.value = 0
    return
  }

  // Double-tap on image toggles 1x <-> 2x zoom
  if (elapsed < 260 && Math.abs(dx) < 12 && Math.abs(dy) < 12) {
    const now = Date.now()
    const withinTime = now - lastTapTime < 300
    const withinDist = Math.hypot(touch.clientX - lastTapX, touch.clientY - lastTapY) < 32
    if (withinTime && withinDist) {
      lastTapTime = 0
      toggleZoom()
    } else {
      lastTapTime = now
      lastTapX = touch.clientX
      lastTapY = touch.clientY
    }
  }
}

function lockBodyScroll() {
  if (typeof document === 'undefined' || bodyLocked) return
  previousOverflow = document.body.style.overflow
  document.body.style.overflow = 'hidden'
  bodyLocked = true
}

function unlockBodyScroll() {
  if (typeof document === 'undefined' || !bodyLocked) return
  document.body.style.overflow = previousOverflow
  bodyLocked = false
}

watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      currentIndex.value = clampIndex(props.startIndex ?? 0)
      zoomed.value = false
      dragX.value = 0
      lockBodyScroll()
      window.addEventListener('keydown', handleKeydown, { capture: true })
    } else {
      unlockBodyScroll()
      window.removeEventListener('keydown', handleKeydown, { capture: true })
    }
  },
  { immediate: true },
)

watch(
  () => props.startIndex,
  (nextIdx) => {
    if (props.open && typeof nextIdx === 'number') {
      currentIndex.value = clampIndex(nextIdx)
      zoomed.value = false
      dragX.value = 0
    }
  },
)

onBeforeUnmount(() => {
  unlockBodyScroll()
  if (typeof window !== 'undefined') {
    window.removeEventListener('keydown', handleKeydown, { capture: true })
  }
})
</script>

<template>
  <Teleport to="body">
    <Transition name="lightbox-fade">
      <div
        v-if="open && currentImage"
        class="media-lightbox"
        role="dialog"
        aria-modal="true"
        :aria-label="t('media.imageGallery')"
        @click="close"
      >
        <div class="lightbox-topbar" @click.stop>
          <span v-if="totalCount > 1" class="lightbox-counter">
            {{ currentIndex + 1 }} / {{ totalCount }}
          </span>
          <span v-else />

          <button
            type="button"
            class="lightbox-close-btn"
            :aria-label="t('media.closeLightbox')"
            @click="close"
          >
            <svg viewBox="0 0 24 24" width="20" height="20" fill="none" aria-hidden="true">
              <path
                d="M18 6L6 18M6 6l12 12"
                stroke="currentColor"
                stroke-width="2"
                stroke-linecap="round"
              />
            </svg>
          </button>
        </div>

        <button
          v-if="totalCount > 1 && hasPrev"
          type="button"
          class="lightbox-nav-btn is-prev"
          :aria-label="t('media.prevImage')"
          @click.stop="goPrev"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
            <path
              d="M15 18l-6-6 6-6"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <button
          v-if="totalCount > 1 && hasNext"
          type="button"
          class="lightbox-nav-btn is-next"
          :aria-label="t('media.nextImage')"
          @click.stop="goNext"
        >
          <svg viewBox="0 0 24 24" width="22" height="22" fill="none" aria-hidden="true">
            <path
              d="M9 18l6-6-6-6"
              stroke="currentColor"
              stroke-width="2"
              stroke-linecap="round"
              stroke-linejoin="round"
            />
          </svg>
        </button>

        <div
          class="lightbox-stage"
          @touchstart.passive="handleTouchStart"
          @touchmove.passive="handleTouchMove"
          @touchend="handleTouchEnd"
        >
          <img
            :key="currentImage.id"
            :src="resolvedSrc"
            :alt="currentImage.alt || t('media.imageAlt', { index: currentIndex + 1 })"
            class="lightbox-img"
            :class="{ 'is-zoomed': zoomed, 'is-swiping': isSwiping }"
            :style="
              !zoomed && dragX !== 0 ? { transform: `translate3d(${dragX}px, 0, 0)` } : undefined
            "
            draggable="false"
            @click.stop
            @dblclick.stop="toggleZoom"
          />
        </div>

        <div v-if="currentImage.alt?.trim()" class="lightbox-caption" @click.stop>
          <p class="lightbox-caption-text">{{ currentImage.alt.trim() }}</p>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>

<style scoped>
.media-lightbox {
  position: fixed;
  inset: 0;
  z-index: 120;
  background: rgba(0, 0, 0, 0.92);
  backdrop-filter: blur(8px);
  -webkit-backdrop-filter: blur(8px);
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  user-select: none;
  -webkit-user-select: none;
  touch-action: pan-y;
}

.lightbox-topbar {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 2;
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: calc(14px + env(safe-area-inset-top, 0px)) 18px 14px;
  pointer-events: none;
}

.lightbox-counter {
  pointer-events: auto;
  display: inline-flex;
  align-items: center;
  height: 32px;
  padding: 0 12px;
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  color: rgba(255, 255, 255, 0.92);
  font-size: 13px;
  font-weight: 500;
  font-variant-numeric: tabular-nums;
}

.lightbox-close-btn {
  pointer-events: auto;
  width: 38px;
  height: 38px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition: background 150ms ease;
}

.lightbox-close-btn:hover {
  background: rgba(255, 255, 255, 0.22);
}

.lightbox-nav-btn {
  position: fixed;
  top: 50%;
  transform: translateY(-50%);
  z-index: 2;
  width: 42px;
  height: 42px;
  border: 1px solid rgba(255, 255, 255, 0.14);
  border-radius: 9999px;
  background: rgba(255, 255, 255, 0.12);
  backdrop-filter: blur(10px);
  -webkit-backdrop-filter: blur(10px);
  color: #ffffff;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  transition:
    background 150ms ease,
    transform 150ms ease;
}

.lightbox-nav-btn:hover {
  background: rgba(255, 255, 255, 0.22);
}

.lightbox-nav-btn.is-prev {
  left: 18px;
}

.lightbox-nav-btn.is-next {
  right: 18px;
}

@media (max-width: 640px) {
  .lightbox-nav-btn {
    display: none;
  }
}

.lightbox-stage {
  width: 100%;
  height: 100%;
  padding: 64px 20px 68px;
  display: flex;
  align-items: center;
  justify-content: center;
  overflow: auto;
}

@media (max-width: 640px) {
  .lightbox-stage {
    padding: 56px 0 60px;
  }
}

.lightbox-img {
  display: block;
  max-width: min(100%, 1180px);
  max-height: 100%;
  width: auto;
  height: auto;
  object-fit: contain;
  border-radius: 4px;
  cursor: zoom-in;
  transition: transform 200ms cubic-bezier(0.22, 1, 0.36, 1);
  will-change: transform;
}

.lightbox-img.is-swiping {
  transition: none;
}

.lightbox-img.is-zoomed {
  transform: scale(2);
  cursor: zoom-out;
}

.lightbox-caption {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  z-index: 2;
  padding: 16px 24px calc(18px + env(safe-area-inset-bottom, 0px));
  background: linear-gradient(to top, rgba(0, 0, 0, 0.72), transparent);
  display: flex;
  justify-content: center;
  pointer-events: none;
}

.lightbox-caption-text {
  margin: 0;
  max-width: min(640px, 100%);
  color: rgba(255, 255, 255, 0.88);
  font-size: 13.5px;
  line-height: 1.45;
  text-align: center;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  pointer-events: auto;
}

.lightbox-fade-enter-active,
.lightbox-fade-leave-active {
  transition: opacity 160ms ease;
}

.lightbox-fade-enter-from,
.lightbox-fade-leave-to {
  opacity: 0;
}
</style>
