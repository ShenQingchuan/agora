<script setup lang="ts">
import { Cpu, KeyCard, Settings } from 'kubai-icons-vue/duotone'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import SettingsAccountTab from '../components/settings/SettingsAccountTab.vue'
import SettingsGeneralTab from '../components/settings/SettingsGeneralTab.vue'
import SettingsModelsTab from '../components/settings/SettingsModelsTab.vue'
import AppShell from '../layouts/AppShell.vue'

type SettingsTab = 'general' | 'account' | 'models'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

function parseTab(raw: unknown): SettingsTab {
  if (raw === 'general' || raw === 'account' || raw === 'models') return raw
  return 'models'
}

const activeTab = ref<SettingsTab>(parseTab(route.query.tab))

watch(
  () => route.query.tab,
  (tab) => {
    if (tab === 'skills') {
      router.replace('/bots/skills')
      return
    }
    if (tab) activeTab.value = parseTab(tab)
  },
  { immediate: true },
)

function selectTab(tab: SettingsTab) {
  activeTab.value = tab
  router.replace({ query: { ...route.query, tab } })
}
</script>

<template>
  <AppShell>
    <div class="settings-page">
      <aside class="settings-nav" :aria-label="t('settings.title')">
        <div class="settings-mobile-header">
          <span class="settings-mobile-title">{{ t('nav.settings') }}</span>
        </div>
        <nav class="settings-nav-list">
          <button
            type="button"
            class="settings-nav-item"
            :class="{ 'is-active': activeTab === 'general' }"
            @click="selectTab('general')"
          >
            <Settings class="settings-nav-icon" :size="16" color="currentColor" trigger="parent" />
            <span>{{ t('settings.navGeneral') }}</span>
          </button>

          <button
            type="button"
            class="settings-nav-item"
            :class="{ 'is-active': activeTab === 'account' }"
            @click="selectTab('account')"
          >
            <KeyCard class="settings-nav-icon" :size="16" color="currentColor" trigger="parent" />
            <span>{{ t('settings.navAccount') }}</span>
          </button>

          <button
            type="button"
            class="settings-nav-item"
            :class="{ 'is-active': activeTab === 'models' }"
            @click="selectTab('models')"
          >
            <Cpu class="settings-nav-icon" :size="16" color="currentColor" trigger="parent" />
            <span>{{ t('settings.navModels') }}</span>
          </button>
        </nav>
      </aside>

      <section class="settings-main">
        <div class="settings-content">
          <SettingsGeneralTab v-if="activeTab === 'general'" />
          <SettingsAccountTab v-else-if="activeTab === 'account'" />
          <SettingsModelsTab v-else />
        </div>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
.settings-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 208px minmax(0, 1fr);
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
}

.settings-nav {
  border-right: 1px solid var(--agora-border);
  padding: 20px 12px;
}

.settings-nav-list {
  position: sticky;
  top: 20px;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.settings-nav-item {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  height: 38px;
  padding: 0 12px;
  border: none;
  border-radius: 10px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 14px;
  font-weight: 500;
  text-align: left;
  cursor: pointer;
  transition:
    background-color 120ms ease,
    color 120ms ease;
}

.settings-nav-item:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.settings-nav-item.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.settings-main {
  position: relative;
  padding: 36px 48px 72px;
  min-width: 0;
}

.settings-mobile-header {
  display: none;
}

.settings-content {
  width: 100%;
  max-width: 720px;
  display: flex;
  flex-direction: column;
  gap: 28px;
}

@media (max-width: 767px) {
  .settings-page {
    grid-template-columns: minmax(0, 1fr);
    grid-template-rows: auto 1fr;
    overflow-x: clip;
  }

  .settings-nav {
    position: sticky;
    top: 0;
    z-index: 20;
    display: flex;
    flex-direction: column;
    min-width: 0;
    border-right: none;
    border-bottom: 1px solid var(--agora-border);
    background: var(--agora-bg);
    padding: 0;
  }

  .settings-mobile-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    height: 48px;
    padding: 0 12px 0 16px;
  }

  .settings-mobile-title {
    font-size: 16px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--astryx-color-text-primary);
  }

  .settings-nav-list {
    position: static;
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    gap: 0;
    padding: 0 8px;
    min-width: 0;
  }

  .settings-nav-icon {
    display: none;
  }

  .settings-nav-item {
    position: relative;
    justify-content: center;
    height: 40px;
    padding: 0 4px;
    border-radius: 0;
    font-size: 13.5px;
    white-space: nowrap;
  }

  .settings-nav-item:hover,
  .settings-nav-item.is-active {
    background: transparent;
  }

  .settings-nav-item.is-active::after {
    content: '';
    position: absolute;
    left: 16%;
    right: 16%;
    bottom: 0;
    height: 2px;
    border-radius: 2px;
    background: var(--astryx-color-text-primary);
  }

  .settings-main {
    padding: 20px 16px 32px;
  }
}
</style>
