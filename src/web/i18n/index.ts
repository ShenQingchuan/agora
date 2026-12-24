import { computed, watch } from 'vue'
import { createI18n, useI18n } from 'vue-i18n'
import en from './locales/en.json'
import zhCN from './locales/zh-CN.json'

export type AppLocale = 'zh-CN' | 'en'

const STORAGE_KEY = 'agora-locale'

function readInitialLocale(): AppLocale {
  if (typeof window === 'undefined') return 'zh-CN'
  try {
    const stored = window.localStorage.getItem(STORAGE_KEY)
    return stored === 'en' || stored === 'zh-CN' ? stored : 'zh-CN'
  } catch {
    return 'zh-CN'
  }
}

export const i18n = createI18n({
  legacy: false,
  globalInjection: true,
  locale: readInitialLocale(),
  fallbackLocale: 'zh-CN',
  messages: {
    'zh-CN': zhCN,
    en,
  },
})

function syncDocumentLang(nextLocale: AppLocale) {
  if (typeof document !== 'undefined') {
    document.documentElement.lang = nextLocale
  }
}

watch(
  i18n.global.locale,
  (value) => {
    const normalized: AppLocale = value === 'en' ? 'en' : 'zh-CN'
    if (typeof window !== 'undefined') {
      try {
        window.localStorage.setItem(STORAGE_KEY, normalized)
      } catch {
        // ignore storage quota errors
      }
    }
    syncDocumentLang(normalized)
  },
  { immediate: true },
)

export function useLocale() {
  const { locale } = useI18n()

  const currentLocale = computed<AppLocale>(() => (locale.value === 'en' ? 'en' : 'zh-CN'))
  const isEnglish = computed(() => currentLocale.value === 'en')

  function setLocale(next: AppLocale) {
    locale.value = next
  }

  function toggleLocale() {
    setLocale(isEnglish.value ? 'zh-CN' : 'en')
  }

  return { currentLocale, isEnglish, setLocale, toggleLocale }
}
