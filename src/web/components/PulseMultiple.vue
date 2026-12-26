<script setup lang="ts">
withDefaults(defineProps<{ size?: number }>(), { size: 18 })
</script>

<template>
  <svg
    class="pulse-multiple"
    :width="size"
    :height="size"
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    <circle class="pulse-circle pulse-circle-1" cx="12" cy="12" r="2" fill="currentColor" />
    <circle class="pulse-circle pulse-circle-2" cx="12" cy="12" r="2" fill="currentColor" />
    <circle class="pulse-circle pulse-circle-3" cx="12" cy="12" r="2" fill="currentColor" />
  </svg>
</template>

<style scoped>
.pulse-multiple {
  display: block;
}

.pulse-circle {
  transform-origin: center;
  animation: pulse-multiple 1.4s ease-out infinite;
}

.pulse-circle-2 {
  animation-delay: 0.2s;
}

.pulse-circle-3 {
  animation-delay: 0.4s;
}

@keyframes pulse-multiple {
  0% {
    opacity: 0.85;
    r: 2;
  }
  100% {
    opacity: 0;
    r: 11;
  }
}

@media (prefers-reduced-motion: reduce) {
  .pulse-circle {
    animation: none;
  }
}
</style>
