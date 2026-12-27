<script setup lang="ts">
import { BookOpen, Cpu, KeyCard, Settings } from 'kubai-icons-vue/duotone'
import { ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRoute, useRouter } from 'vue-router'
import SettingsAccountTab from '../components/settings/SettingsAccountTab.vue'
import SettingsGeneralTab from '../components/settings/SettingsGeneralTab.vue'
import SettingsModelsTab from '../components/settings/SettingsModelsTab.vue'
import SettingsSkillsTab from '../components/settings/SettingsSkillsTab.vue'

type SettingsTab = 'general' | 'account' | 'models' | 'skills'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

function parseTab(raw: unknown): SettingsTab {
  if (raw === 'general' || raw === 'account' || raw === 'models' || raw === 'skills') return raw
  return 'models'
}

const activeTab = ref<SettingsTab>(parseTab(route.query.tab))

watch(
  () => route.query.tab,
  (tab) => {
    if (tab) activeTab.value = parseTab(tab)
  },
)

function selectTab(tab: SettingsTab) {
  activeTab.value = tab
  router.replace({ query: { ...route.query, tab } })
}

function handleClose() {
  if (window.history.length > 1) {
    router.back()
  } else {
    router.push('/')
  }
}
</script>

<template>
  <div class="settings-page">
    <aside class="settings-nav" :aria-label="t('settings.title')">
      <div class="settings-mobile-header">
        <span class="settings-mobile-title">{{ t('nav.settings') }}</span>
        <button
          type="button"
          class="settings-close-btn is-mobile-close"
          :aria-label="t('drawer.closeLabel')"
          @click="handleClose"
        >
          ×
        </button>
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

        <button
          type="button"
          class="settings-nav-item"
          :class="{ 'is-active': activeTab === 'skills' }"
          @click="selectTab('skills')"
        >
          <BookOpen class="settings-nav-icon" :size="16" color="currentColor" trigger="parent" />
          <span>{{ t('settings.navSkills') }}</span>
        </button>
      </nav>
    </aside>

    <main class="settings-main">
      <button
        type="button"
        class="settings-close-btn is-desktop-close"
        :aria-label="t('drawer.closeLabel')"
        @click="handleClose"
      >
        ×
      </button>

      <div class="settings-content">
        <SettingsGeneralTab v-if="activeTab === 'general'" />
        <SettingsAccountTab v-else-if="activeTab === 'account'" />
        <SettingsSkillsTab v-else-if="activeTab === 'skills'" />
        <SettingsModelsTab v-else />
      </div>
    </main>
  </div>
</template>

<style scoped>
.settings-page {
  min-height: 100vh;
  display: grid;
  grid-template-columns: 232px minmax(0, 1fr);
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

.settings-close-btn {
  width: 34px;
  height: 34px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 22px;
  line-height: 1;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.settings-close-btn.is-desktop-close {
  position: fixed;
  top: 18px;
  right: 22px;
}

.settings-mobile-header {
  display: none;
}

.settings-close-btn.is-mobile-close {
  display: none;
}

.settings-close-btn:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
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
    overflow-x: hidden;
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
    grid-template-columns: repeat(4, minmax(0, 1fr));
    gap: 0;
    padding: 0 8px;
    min-width: 0;
  }

  .settings-close-btn.is-desktop-close {
    display: none;
  }

  .settings-close-btn.is-mobile-close {
    display: inline-flex;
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
    padding: 20px 16px 48px;
  }
}
</style>
