<script setup lang="ts">
import type { SelectorOption } from '@astryx-vue/core'
import { Selector } from '@astryx-vue/core'
import { Monitor, Moon, Sun } from 'kubai-icons-vue/duotone'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useLocale } from '../../i18n'

type ColorScheme = 'system' | 'light' | 'dark'

const { t } = useI18n()
const { currentLocale, setLocale } = useLocale()

const languageOptions: SelectorOption[] = [
  { value: 'zh-CN', label: '简体中文' },
  { value: 'en', label: 'English' },
]

function readSavedColorScheme(): ColorScheme {
  try {
    const saved = localStorage.getItem('agora-color-scheme')
    if (saved === 'light' || saved === 'dark' || saved === 'system') {
      return saved
    }
  } catch {
    // ignore
  }
  return 'system'
}

const colorScheme = ref<ColorScheme>(readSavedColorScheme())

function applyColorScheme(mode: ColorScheme) {
  colorScheme.value = mode
  document.documentElement.style.colorScheme = mode === 'system' ? 'light dark' : mode
  try {
    localStorage.setItem('agora-color-scheme', mode)
  } catch {
    // ignore
  }
}

function handleLanguageChange(value: string | number | null | undefined) {
  if (value === 'zh-CN' || value === 'en') {
    setLocale(value)
  }
}
</script>

<template>
  <h1 class="settings-title">{{ t('settings.navGeneral') }}</h1>

  <section class="settings-group">
    <div class="settings-card">
      <div class="settings-card-row is-theme-row">
        <div class="settings-card-copy">
          <div class="settings-card-title">{{ t('nav.appearance') }}</div>
        </div>
        <div class="theme-segment" role="group" :aria-label="t('nav.appearance')">
          <button
            type="button"
            class="seg-btn"
            :class="{ 'is-active': colorScheme === 'system' }"
            @click="applyColorScheme('system')"
          >
            <Monitor :size="14" color="currentColor" trigger="parent" />
            <span>{{ t('nav.themeSystem') }}</span>
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ 'is-active': colorScheme === 'light' }"
            @click="applyColorScheme('light')"
          >
            <Sun :size="14" color="currentColor" trigger="parent" />
            <span>{{ t('nav.themeLight') }}</span>
          </button>
          <button
            type="button"
            class="seg-btn"
            :class="{ 'is-active': colorScheme === 'dark' }"
            @click="applyColorScheme('dark')"
          >
            <Moon :size="14" color="currentColor" trigger="parent" />
            <span>{{ t('nav.themeDark') }}</span>
          </button>
        </div>
      </div>

      <div class="settings-card-divider" />

      <div class="settings-card-row">
        <div class="settings-card-copy">
          <div class="settings-card-title">{{ t('nav.language') }}</div>
        </div>
        <div class="settings-lang-select">
          <Selector
            :model-value="currentLocale"
            :options="languageOptions"
            size="sm"
            @update:model-value="handleLanguageChange"
          />
        </div>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.settings-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.settings-card {
  border: 1px solid var(--agora-border);
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
}

.settings-card-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
}

.settings-card-divider {
  height: 1px;
  margin: 0 18px;
  background: var(--agora-border);
}

.settings-card-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.settings-card-title {
  font-size: 14.5px;
  font-weight: 600;
  white-space: nowrap;
}

.settings-lang-select {
  width: 148px;
  flex-shrink: 0;
}

.theme-segment {
  display: inline-flex;
  align-items: center;
  gap: 2px;
  padding: 3px;
  border-radius: 9999px;
  background: var(--agora-bg);
  border: 1px solid var(--agora-border);
  flex-shrink: 0;
}

.seg-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  gap: 6px;
  height: 30px;
  padding: 0 12px;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  white-space: nowrap;
  cursor: pointer;
}

.seg-btn.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

@media (max-width: 640px) {
  .settings-card-row {
    padding: 14px 16px;
  }

  .settings-card-row.is-theme-row {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .theme-segment {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    width: 100%;
  }

  .seg-btn {
    padding: 0 8px;
    height: 34px;
    font-size: 13px;
  }
}
</style>
