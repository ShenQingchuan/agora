<script setup lang="ts">
export type SvgSpinnerName = 'ring-resize' | 'pulse-ring'

withDefaults(
  defineProps<{
    name?: SvgSpinnerName
    size?: number
  }>(),
  {
    name: 'ring-resize',
    size: 18,
  },
)
</script>

<template>
  <!-- svg-spinners:ring-resize -->
  <svg
    v-if="name === 'ring-resize'"
    class="agora-svg-spinner"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <g stroke="currentColor">
      <circle cx="12" cy="12" r="9.5" fill="none" stroke-width="2.4" stroke-linecap="round">
        <animate
          attributeName="stroke-dasharray"
          calcMode="spline"
          dur="1.5s"
          keySplines="0.42,0,0.58,1;0.42,0,0.58,1;0.42,0,0.58,1"
          keyTimes="0;0.475;0.95;1"
          repeatCount="indefinite"
          values="0 150;42 150;42 150;42 150"
        />
        <animate
          attributeName="stroke-dashoffset"
          calcMode="spline"
          dur="1.5s"
          keySplines="0.42,0,0.58,1;0.42,0,0.58,1;0.42,0,0.58,1"
          keyTimes="0;0.475;0.95;1"
          repeatCount="indefinite"
          values="0;-16;-59;-59"
        />
      </circle>
      <animateTransform
        attributeName="transform"
        dur="2s"
        repeatCount="indefinite"
        type="rotate"
        values="0 12 12;360 12 12"
      />
    </g>
  </svg>

  <!-- svg-spinners:pulse-ring -->
  <svg
    v-else
    class="agora-svg-spinner"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    aria-hidden="true"
  >
    <path
      fill="currentColor"
      d="M12,1A11,11,0,1,0,23,12,11,11,0,0,0,12,1Zm0,20a9,9,0,1,1,9-9A9,9,0,0,1,12,21Z"
      transform="matrix(0 0 0 0 12 12)"
    >
      <animateTransform
        id="agoraPulseRing"
        attributeName="transform"
        begin="0;agoraPulseRing.end"
        calcMode="spline"
        dur="1.4s"
        keySplines=".52,.6,.25,.99"
        type="translate"
        values="12 12;0 0"
      />
      <animateTransform
        attributeName="transform"
        additive="sum"
        begin="0;agoraPulseRing.end"
        calcMode="spline"
        dur="1.4s"
        keySplines=".52,.6,.25,.99"
        type="scale"
        values="0;1"
      />
      <animate
        attributeName="opacity"
        begin="0;agoraPulseRing.end"
        calcMode="spline"
        dur="1.4s"
        keySplines=".52,.6,.25,.99"
        values="1;0"
      />
    </path>
    <circle cx="12" cy="12" r="2.8" fill="currentColor" opacity="0.72" />
  </svg>
</template>

<style scoped>
.agora-svg-spinner {
  display: block;
  flex-shrink: 0;
}

@media (prefers-reduced-motion: reduce) {
  .agora-svg-spinner {
    opacity: 0.78;
  }
}
</style>
