import { defineConfig } from '@x18n/core'

export default defineConfig({
  sourceLocale: 'zh-CN',
  locales: ['zh-CN', 'en'],
  presets: ['vue-i18n'],
  resources: [{ pattern: 'src/web/i18n/locales/{locale}.json' }],
  usage: {
    include: ['src/web/**/*.ts', 'src/web/**/*.vue'],
  },
})
