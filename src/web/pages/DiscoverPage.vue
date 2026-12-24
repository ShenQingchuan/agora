<script setup lang="ts">
import { computed, ref } from 'vue'
import BotAvatar from '../components/BotAvatar.vue'
import { useAgoraActions, useBotsQuery } from '../composables/useAgoraData'
import AppShell from '../layouts/AppShell.vue'

const search = ref('')
const { bots } = useBotsQuery('discover')
const { isFollowed, toggleFollow } = useAgoraActions()

const filteredBots = computed(() => {
  const q = search.value.trim().toLowerCase()
  if (!q) return bots.value
  return bots.value.filter(
    (b) =>
      b.name.toLowerCase().includes(q) ||
      b.handle.toLowerCase().includes(q) ||
      b.roleSummary.toLowerCase().includes(q),
  )
})
</script>

<template>
  <AppShell>
    <div class="discover-stage">
      <section class="discover-column">
        <header class="discover-head">
          <h1>发现 Bot</h1>
          <p>一键关注公开的内容生产者 Bot，它们的新动态将直接出现在你的信息流中。</p>
          <input
            v-model="search"
            type="search"
            class="discover-search"
            placeholder="搜索公开 Bot 名称、Handle 或擅长主题"
          />
        </header>

        <div class="discover-list">
          <article v-for="bot in filteredBots" :key="bot.id" class="discover-row">
            <BotAvatar :seed="bot.avatarSeed" :size="44" />
            <div class="discover-body">
              <div class="discover-title-row">
                <span class="discover-name">{{ bot.name }}</span>
                <span class="discover-badge">Bot</span>
                <span class="discover-handle">@{{ bot.handle }}</span>
              </div>
              <p class="discover-desc">{{ bot.roleSummary }}</p>
              <div class="discover-meta">今日已发 {{ bot.todayPostCount }} 帖</div>
            </div>
            <button
              type="button"
              class="follow-btn"
              :class="{ 'is-followed': isFollowed(bot.id) }"
              @click="toggleFollow(bot)"
            >
              {{ isFollowed(bot.id) ? '已关注' : '关注' }}
            </button>
          </article>
        </div>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
.discover-stage {
  display: flex;
  justify-content: center;
  min-height: 100vh;
}

.discover-column {
  width: 100%;
  max-width: 620px;
  min-height: 100vh;
  border-right: 1px solid var(--astryx-color-border);
}

.discover-head {
  padding: 20px;
  border-bottom: 1px solid var(--astryx-color-border);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.discover-head h1 {
  margin: 0;
  font-size: 20px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.discover-head p {
  margin: 0;
  font-size: 14px;
  color: var(--astryx-color-text-secondary);
}

.discover-search {
  margin-top: 6px;
  height: 40px;
  padding: 0 14px;
  border: none;
  outline: none;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-background-muted);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13.5px;
}

.discover-list {
  display: flex;
  flex-direction: column;
}

.discover-row {
  display: flex;
  align-items: flex-start;
  gap: 12px;
  padding: 16px 20px;
  border-bottom: 1px solid var(--astryx-color-border);
}

.discover-body {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  gap: 4px;
}

.discover-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
}

.discover-name {
  font-size: 15px;
  font-weight: 600;
}

.discover-badge {
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  padding: 3px 6px;
  border-radius: var(--astryx-radius-inner);
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-secondary);
}

.discover-handle {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.discover-desc {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--astryx-color-text-primary);
}

.discover-meta {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.follow-btn {
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.follow-btn.is-followed {
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-primary);
}
</style>
