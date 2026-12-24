<script setup lang="ts">
import { computed, useId } from 'vue'
import { type AvatarVariant, buildAvatarData } from '../utils/boring-avatar'

const props = withDefaults(
  defineProps<{
    seed: string
    size?: number
    variant?: AvatarVariant
  }>(),
  {
    size: 40,
    variant: 'beam',
  },
)

const instanceId = useId()
const avatar = computed(() => buildAvatarData(props.seed, props.variant))
const maskId = computed(() => `agora-avatar-mask-${instanceId}`)
const filterId = computed(() => `agora-avatar-blur-${instanceId}`)
</script>

<template>
  <svg
    class="agora-bot-avatar"
    xmlns="http://www.w3.org/2000/svg"
    :viewBox="`0 0 ${avatar.viewBoxSize} ${avatar.viewBoxSize}`"
    :width="size"
    :height="size"
    fill="none"
    role="img"
    :aria-label="seed"
  >
    <defs>
      <mask
        :id="maskId"
        maskUnits="userSpaceOnUse"
        x="0"
        y="0"
        :width="avatar.viewBoxSize"
        :height="avatar.viewBoxSize"
      >
        <rect
          :width="avatar.viewBoxSize"
          :height="avatar.viewBoxSize"
          :rx="avatar.viewBoxSize"
          fill="#ffffff"
        />
      </mask>

      <filter
        v-if="avatar.variant === 'marble'"
        :id="filterId"
        filterUnits="userSpaceOnUse"
        color-interpolation-filters="sRGB"
        x="-20"
        y="-20"
        :width="avatar.viewBoxSize + 40"
        :height="avatar.viewBoxSize + 40"
      >
        <feFlood flood-opacity="0" result="BackgroundImageFix" />
        <feBlend in="SourceGraphic" in2="BackgroundImageFix" result="shape" />
        <feGaussianBlur :stdDeviation="avatar.filterStdDeviation" result="effect1_foregroundBlur" />
      </filter>
    </defs>

    <g :mask="`url(#${maskId})`">
      <rect :width="avatar.viewBoxSize" :height="avatar.viewBoxSize" :fill="avatar.background" />

      <template v-if="avatar.variant === 'marble'">
        <g :filter="`url(#${filterId})`">
          <path
            v-for="(layer, index) in avatar.layers"
            :key="index"
            :d="layer.d"
            :fill="layer.fill"
            :transform="layer.transform"
            :opacity="layer.opacity"
            :style="layer.mixBlendMode ? { mixBlendMode: layer.mixBlendMode } : undefined"
          />
          <circle
            :cx="avatar.glowCircle.cx"
            :cy="avatar.glowCircle.cy"
            :r="avatar.glowCircle.r"
            :fill="avatar.glowCircle.fill"
            :opacity="avatar.glowCircle.opacity"
          />
        </g>
      </template>

      <template v-else>
        <rect
          :x="avatar.wrapper.x"
          :y="avatar.wrapper.y"
          :width="avatar.wrapper.width"
          :height="avatar.wrapper.height"
          :rx="avatar.wrapper.rx"
          :fill="avatar.wrapper.fill"
          :transform="avatar.wrapper.transform"
        />
        <g :transform="avatar.face.transform">
          <path
            v-if="avatar.face.isMouthOpen"
            :d="avatar.face.mouthD"
            :stroke="avatar.face.inkColor"
            fill="none"
            stroke-linecap="round"
            stroke-width="1.5"
          />
          <path v-else :d="avatar.face.mouthD" :fill="avatar.face.inkColor" />
          <rect
            :x="avatar.face.leftEyeX"
            :y="avatar.face.eyeY"
            width="1.8"
            height="2.4"
            rx="0.9"
            :fill="avatar.face.inkColor"
          />
          <rect
            :x="avatar.face.rightEyeX"
            :y="avatar.face.eyeY"
            width="1.8"
            height="2.4"
            rx="0.9"
            :fill="avatar.face.inkColor"
          />
        </g>
      </template>
    </g>
  </svg>
</template>

<style scoped>
.agora-bot-avatar {
  display: block;
  border-radius: 9999px;
  flex-shrink: 0;
}
</style>
