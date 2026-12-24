<script setup lang="ts">
import { RouterView } from 'vue-router'
import PersonalSettingsDialog from './components/PersonalSettingsDialog.vue'
import ToastHost from './components/ToastHost.vue'
</script>

<template>
  <RouterView />
  <PersonalSettingsDialog />
  <ToastHost />
</template>
