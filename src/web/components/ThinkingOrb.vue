<script setup lang="ts">
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { resolvePreset } from '../utils/thinking-orb/presets'
import { MODE_DRAWS } from '../utils/thinking-orb/registry'
import type { OrbSize, OrbState } from '../utils/thinking-orb/orb-types'

const LABELS: Record<OrbState, string> = {
  working: 'Working…',
  searching: 'Searching…',
  solving: 'Solving…',
  listening: 'Listening…',
  connecting: 'Connecting…',
  weaving: 'Weaving…',
  composing: 'Composing…',
  breathing: 'Thinking…',
  shaping: 'Shaping…',
}

const props = withDefaults(
  defineProps<{
    state?: OrbState
    size?: OrbSize
    speed?: number
    paused?: boolean
    ariaLabel?: string
  }>(),
  {
    state: 'working',
    size: 20,
    speed: 1,
    paused: false,
    ariaLabel: undefined,
  },
)

const canvasRef = ref<HTMLCanvasElement | null>(null)
const isDark = ref(false)
const reducedMotion = ref(false)

let cleanupLoop: (() => void) | null = null
let darkMedia: MediaQueryList | null = null
let motionMedia: MediaQueryList | null = null
let styleObserver: MutationObserver | null = null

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

function startCanvas() {
  cleanupLoop?.()
  cleanupLoop = null

  const canvas = canvasRef.value
  if (!canvas) return

  const size = props.size
  const dpr = Math.min(2, (typeof devicePixelRatio !== 'undefined' && devicePixelRatio) || 1)
  canvas.width = Math.round(size * dpr)
  canvas.height = Math.round(size * dpr)
  const ctx = canvas.getContext('2d')
  if (!ctx) return

  const { mode, speed: baseSpeed, opts } = resolvePreset(props.state, size)
  const draw = MODE_DRAWS[mode]
  if (!draw) return
  const effSpeed = baseSpeed * props.speed

  const frame = (tSec: number) => {
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0)
    ctx.clearRect(0, 0, size, size)
    draw(ctx, size, tSec, isDark.value, opts)
  }

  if (reducedMotion.value) {
    frame(0.6)
    return
  }

  let raf = 0
  let running = false
  const loop = () => {
    frame((performance.now() / 1000) * effSpeed)
    if (running) raf = requestAnimationFrame(loop)
  }
  const start = () => {
    if (running || props.paused) return
    running = true
    raf = requestAnimationFrame(loop)
  }
  const stop = () => {
    running = false
    cancelAnimationFrame(raf)
  }

  frame((performance.now() / 1000) * effSpeed)

  let visible = true
  const io =
    typeof IntersectionObserver !== 'undefined'
      ? new IntersectionObserver(([entry]) => {
          visible = Boolean(entry?.isIntersecting)
          if (visible && document.visibilityState !== 'hidden') start()
          else stop()
        })
      : null
  io?.observe(canvas)

  const onVis = () => {
    if (document.visibilityState === 'hidden') stop()
    else if (visible) start()
  }
  document.addEventListener('visibilitychange', onVis)
  if (!io) start()

  cleanupLoop = () => {
    stop()
    io?.disconnect()
    document.removeEventListener('visibilitychange', onVis)
  }
}

onMounted(() => {
  syncDarkMode()
  darkMedia = window.matchMedia('(prefers-color-scheme: dark)')
  darkMedia.addEventListener('change', syncDarkMode)
  motionMedia = window.matchMedia('(prefers-reduced-motion: reduce)')
  reducedMotion.value = motionMedia.matches
  const onMotion = () => {
    reducedMotion.value = Boolean(motionMedia?.matches)
  }
  motionMedia.addEventListener('change', onMotion)
  styleObserver = new MutationObserver(syncDarkMode)
  styleObserver.observe(document.documentElement, {
    attributes: true,
    attributeFilter: ['style'],
  })
  startCanvas()
})

onBeforeUnmount(() => {
  cleanupLoop?.()
  darkMedia?.removeEventListener('change', syncDarkMode)
  styleObserver?.disconnect()
})

watch(
  () => [props.state, props.size, props.speed, props.paused, isDark.value, reducedMotion.value],
  () => startCanvas(),
)
</script>

<template>
  <canvas
    ref="canvasRef"
    class="thinking-orb-canvas"
    role="img"
    :aria-label="ariaLabel ?? LABELS[state]"
    :style="{ width: `${size}px`, height: `${size}px` }"
  />
</template>

<style scoped>
.thinking-orb-canvas {
  display: block;
  flex-shrink: 0;
}
</style>
