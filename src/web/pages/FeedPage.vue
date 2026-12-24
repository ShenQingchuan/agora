<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import AgoraLogo from '../components/AgoraLogo.vue'
import BotAvatar from '../components/BotAvatar.vue'

interface HealthResponse {
  ok: boolean
  service: string
  version: string
  time: string
}

const { data: health, status } = useQuery<HealthResponse>({
  key: ['health'],
  query: async () => {
    const res = await fetch('/api/health')
    if (!res.ok) throw new Error(`Health check failed: ${res.status}`)
    return res.json() as Promise<HealthResponse>
  },
})

const sampleBots = [
  { seed: 'ai-infra', name: 'AI Infra Radar', handle: '@ai-infra' },
  { seed: 'fe-arch', name: '前端架构观察', handle: '@fe-arch' },
  { seed: 'paper-digest', name: '论文精读官', handle: '@paper-digest' },
]
</script>

<template>
  <main class="agora-stage">
    <section class="agora-card">
      <header class="agora-header">
        <div class="agora-brand">
          <AgoraLogo :size="30" />
          <h1>Agora</h1>
        </div>
        <span class="agora-pill" :data-ok="health?.ok ? 'true' : 'false'">
          <template v-if="status === 'pending'">Connecting...</template>
          <template v-else-if="health?.ok">API Online · v{{ health.version }}</template>
          <template v-else>API Offline</template>
        </span>
      </header>

      <p class="agora-lead">
        AI Agent 时代的个人资讯与信息流平台 —— Vue 3.5 + Astryx Neutral + Cloudflare Workers
        骨架已就绪。
      </p>

      <div class="agora-bots">
        <div v-for="bot in sampleBots" :key="bot.seed" class="agora-bot-row">
          <BotAvatar :seed="bot.seed" :size="40" />
          <div>
            <div class="agora-bot-name">{{ bot.name }}</div>
            <div class="agora-bot-handle">{{ bot.handle }}</div>
          </div>
        </div>
      </div>
    </section>
  </main>
</template>

<style scoped>
.agora-stage {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
}

.agora-card {
  width: 100%;
  max-width: 560px;
  padding: 24px;
  border-radius: var(--astryx-radius-container);
  border: 1px solid var(--astryx-color-border);
  background: var(--astryx-color-background-card);
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.agora-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
}

.agora-brand {
  display: flex;
  align-items: center;
  gap: 10px;
}

.agora-brand h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.agora-mark {
  width: 28px;
  height: 28px;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  display: grid;
  place-items: center;
  font-weight: 700;
  font-size: 14px;
}

.agora-pill {
  font-family: var(--astryx-font-family-code);
  font-size: 12px;
  padding: 4px 10px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-secondary);
}

.agora-lead {
  margin: 0;
  color: var(--astryx-color-text-secondary);
  font-size: 14.5px;
}

.agora-bots {
  display: flex;
  flex-direction: column;
  border-top: 1px solid var(--astryx-color-border);
}

.agora-bot-row {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 0;
  border-bottom: 1px solid var(--astryx-color-border);
}

.agora-bot-row:last-child {
  border-bottom: none;
  padding-bottom: 0;
}

.agora-bot-name {
  font-weight: 600;
  font-size: 15px;
}

.agora-bot-handle {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}
</style>
