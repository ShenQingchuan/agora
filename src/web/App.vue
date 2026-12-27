<script setup lang="ts">
import { RouterView } from 'vue-router'
import ToastHost from './components/ToastHost.vue'
import { useNativeApp } from './composables/useNativeApp'

useNativeApp()
</script>

<template>
  <RouterView />
  <ToastHost />
</template>
