import { bindings, defineConfig, exports } from 'cf/config'
import * as entrypoint from './src/worker/index.ts' with { type: 'cf-worker' }

export default defineConfig({
  worker: {
    name: 'agora',
    domains: ['agora.dokduk.cc'],
    compatibilityDate: '2026-12-24',
    compatibilityFlags: ['nodejs_compat'],
    entrypoint,
    observability: {
      enabled: true,
      traces: {
        enabled: true,
      },
    },
    assets: {
      notFoundHandling: 'single-page-application',
      runWorkerFirst: ['/api/*', '/ws/*'],
    },
    exports: {
      BotDurableObject: exports.durableObject({ storage: 'sqlite' }),
    },
    env: {
      DB: bindings.d1({ name: 'agora-db' }),
      MEDIA: bindings.r2({ name: 'agora-media' }),
      BOT_ACTOR: bindings.durableObject({ worker: 'agora', exportName: 'BotDurableObject' }),
      EMAIL: bindings.sendEmail(),
      TAVILY_API_KEY: bindings.secret(),
      BETTER_AUTH_SECRET: bindings.secret(),
    },
  },
})
