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
      :width="Math.round(size * 0.78)"
      :height="Math.round(size * 0.78)"
      viewBox="0 0 64 64"
      fill="none"
      xmlns="http://www.w3.org/2000/svg"
    >
      <path
        d="M13 43C11 38.2 10.5 32.5 12.1 26.8C15.1 16.3 25 10 35.5 11.4C45.9 12.8 53.5 21.8 53.5 32.3C53.5 36.2 52.5 39.8 50.8 43"
        stroke="currentColor"
        stroke-width="3.6"
        stroke-linecap="round"
        opacity="0.34"
      />
      <path d="M32 16L47.5 51H40.6L32 31.2L23.4 51H16.5L32 16Z" fill="currentColor" />
      <path
        d="M24.6 43.2C26.8 41 29.3 39.9 32 39.9C34.7 39.9 37.2 41 39.4 43.2"
        stroke="currentColor"
        stroke-width="3.6"
        stroke-linecap="round"
        opacity="0.82"
      />
      <path
        d="M21.4 49.4C24.5 46.7 28.1 45.3 32 45.3C35.9 45.3 39.5 46.7 42.6 49.4"
        stroke="currentColor"
        stroke-width="3.2"
        stroke-linecap="round"
        opacity="0.46"
      />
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
      d="M13 43C11 38.2 10.5 32.5 12.1 26.8C15.1 16.3 25 10 35.5 11.4C45.9 12.8 53.5 21.8 53.5 32.3C53.5 36.2 52.5 39.8 50.8 43"
      stroke="currentColor"
      stroke-width="3.6"
      stroke-linecap="round"
      opacity="0.34"
    />
    <path d="M32 16L47.5 51H40.6L32 31.2L23.4 51H16.5L32 16Z" fill="currentColor" />
    <path
      d="M24.6 43.2C26.8 41 29.3 39.9 32 39.9C34.7 39.9 37.2 41 39.4 43.2"
      stroke="currentColor"
      stroke-width="3.6"
      stroke-linecap="round"
      opacity="0.82"
    />
    <path
      d="M21.4 49.4C24.5 46.7 28.1 45.3 32 45.3C35.9 45.3 39.5 46.7 42.6 49.4"
      stroke="currentColor"
      stroke-width="3.2"
      stroke-linecap="round"
      opacity="0.46"
    />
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
