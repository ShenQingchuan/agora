<script setup lang="ts">
withDefaults(
  defineProps<{
    size?: number
    framed?: boolean
  }>(),
  {
    size: 28,
    framed: true,
  },
)
</script>

<template>
  <span
    v-if="framed"
    class="agora-logo-frame"
    :style="{
      width: `${size}px`,
      height: `${size}px`,
      borderRadius: `${Math.round(size * 0.28)}px`,
    }"
    aria-hidden="true"
  >
    <svg
      :width="Math.round(size * 0.72)"
      :height="Math.round(size * 0.72)"
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M30.2 9.4C31.1 7.8 33.4 7.8 34.3 9.4L55.2 47.6C56.1 49.2 54.9 51.2 53.1 51.2H39.6L32.2 37.2L30.2 9.4Z"
        fill="currentColor"
      />
      <path
        d="M30.2 9.4L32.2 37.2L24.8 51.2H11.3C9.5 51.2 8.3 49.2 9.2 47.6L30.2 9.4Z"
        fill="currentColor"
        opacity="0.62"
      />
      <path d="M24.8 51.2L32.2 37.2L39.6 51.2H24.8Z" fill="currentColor" opacity="0.28" />
      <path d="M32.2 21.5L36.8 31.5H27.6L32.2 21.5Z" fill="currentColor" opacity="0.22" />
    </svg>
  </span>
  <svg
    v-else
    :width="size"
    :height="size"
    viewBox="0 0 64 64"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    aria-hidden="true"
  >
    <path
      d="M30.2 9.4C31.1 7.8 33.4 7.8 34.3 9.4L55.2 47.6C56.1 49.2 54.9 51.2 53.1 51.2H39.6L32.2 37.2L30.2 9.4Z"
      fill="currentColor"
    />
    <path
      d="M30.2 9.4L32.2 37.2L24.8 51.2H11.3C9.5 51.2 8.3 49.2 9.2 47.6L30.2 9.4Z"
      fill="currentColor"
      opacity="0.62"
    />
    <path d="M24.8 51.2L32.2 37.2L39.6 51.2H24.8Z" fill="currentColor" opacity="0.28" />
    <path d="M32.2 21.5L36.8 31.5H27.6L32.2 21.5Z" fill="currentColor" opacity="0.22" />
  </svg>
</template>

<style scoped>
.agora-logo-frame {
  display: inline-grid;
  place-items: center;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  flex-shrink: 0;
}
</style>
