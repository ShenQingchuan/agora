import { fileURLToPath, URL } from 'node:url'
import { cloudflare } from '@cloudflare/vite-plugin'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite-plus'

const isVitest = Boolean(process.env.VITEST)
const isMobileBuild = process.env.BUILD_TARGET === 'mobile'

export default defineConfig({
  plugins: isVitest || isMobileBuild ? [vue()] : [vue(), cloudflare()],
  ...(isMobileBuild
    ? {
        build: {
          outDir: 'dist-mobile',
          emptyOutDir: true,
        },
      }
    : {}),
  resolve: {
    alias: {
      '@core': fileURLToPath(new URL('./src/core', import.meta.url)),
      '@web': fileURLToPath(new URL('./src/web', import.meta.url)),
      '@worker': fileURLToPath(new URL('./src/worker', import.meta.url)),
    },
  },
  fmt: {
    singleQuote: true,
    semi: false,
    ignorePatterns: ['.agents/**', 'AGENTS.md', 'CLAUDE.md'],
  },
  test: {
    include: ['test/**/*.test.ts'],
  },
})
