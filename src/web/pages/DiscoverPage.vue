<script setup lang="ts">
import { Search } from 'kubai-icons-vue/duotone'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import BotAvatar from '../components/BotAvatar.vue'
import { useAgoraActions, useBotsQuery } from '../composables/useAgoraData'
import { useAuthSession } from '../composables/useAuth'
import AppShell from '../layouts/AppShell.vue'

const { t } = useI18n()
const session = useAuthSession()
const search = ref('')
const { bots, status } = useBotsQuery('discover')
const { isFollowed, toggleFollow } = useAgoraActions()

function isOwnBot(ownerId: string): boolean {
  const uid = session.value.data?.user?.id
  return Boolean(uid && ownerId === uid)
}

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
      <div class="discover-sticky-head">
        <header class="discover-head">
          <h1>{{ t('discover.title') }}</h1>
          <div class="discover-search-wrap">
            <Search class="discover-search-icon" :size="16" color="currentColor" trigger="none" />
            <input
              v-model="search"
              type="search"
              class="discover-search"
              :placeholder="t('discover.searchPlaceholder')"
            />
          </div>
        </header>
      </div>

      <section class="discover-body">
        <div v-if="filteredBots.length > 0" class="discover-grid">
          <article v-for="bot in filteredBots" :key="bot.id" class="discover-card">
            <div class="discover-identity">
              <BotAvatar :seed="bot.avatarSeed" :size="46" />
              <div class="discover-title-col">
                <div class="discover-title-row">
                  <span class="discover-name">{{ bot.name }}</span>
                </div>
                <span class="discover-handle">@{{ bot.handle }}</span>
              </div>
              <RouterLink
                v-if="isOwnBot(bot.ownerId)"
                :to="`/bots/${bot.id}`"
                class="follow-btn is-followed"
              >
                {{ t('discover.owned') }}
              </RouterLink>
              <button
                v-else
                type="button"
                class="follow-btn"
                :class="{ 'is-followed': isFollowed(bot.id) }"
                @click="toggleFollow(bot)"
              >
                {{ isFollowed(bot.id) ? t('discover.followed') : t('discover.follow') }}
              </button>
            </div>

            <p v-if="bot.roleSummary" class="discover-desc">{{ bot.roleSummary }}</p>
          </article>
        </div>

        <div v-else-if="status !== 'pending'" class="discover-empty">{{ t('discover.empty') }}</div>
      </section>
    </div>
  </AppShell>
</template>

<style scoped>
.discover-stage {
  min-height: 100vh;
  background: var(--agora-bg);
}

.discover-sticky-head {
  position: sticky;
  top: 0;
  z-index: 20;
  padding: 14px 44px;
  background: color-mix(in srgb, var(--agora-bg) 90%, transparent);
  backdrop-filter: blur(12px);
  border-bottom: 1px solid var(--agora-border);
}

.discover-head {
  width: 100%;
  max-width: 1120px;
  margin: 0 auto;
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 20px;
}

.discover-body {
  width: 100%;
  max-width: calc(1120px + 88px);
  margin: 0 auto;
  padding: 24px 44px 64px;
}

.discover-head h1 {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.025em;
  white-space: nowrap;
}

.discover-search-wrap {
  position: relative;
  width: 100%;
  max-width: 320px;
}

.discover-search-icon {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--astryx-color-text-secondary);
  pointer-events: none;
}

.discover-search {
  width: 100%;
  height: 40px;
  padding: 0 14px 0 36px;
  border: none;
  outline: none;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13.5px;
}

.discover-search::placeholder {
  color: var(--agora-text-muted);
}

.discover-grid {
  display: grid;
  grid-template-columns: repeat(auto-fill, minmax(min(360px, 100%), 1fr));
  gap: 20px;
}

.discover-card {
  display: flex;
  flex-direction: column;
  gap: 14px;
  padding: 20px 22px;
  border: none;
  border-radius: 16px;
  background: var(--agora-surface-subtle);
  transition: background-color 140ms ease;
}

.discover-card:hover {
  background: var(--agora-overlay-hover);
}

.discover-identity {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
}

.discover-title-col {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
  flex: 1;
}

.discover-title-row {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  min-width: 0;
}

.discover-name {
  font-size: 15.5px;
  font-weight: 600;
  line-height: 1.3;
}

.discover-badge {
  font-size: 10.5px;
  font-weight: 600;
  line-height: 1;
  padding: 3px 6px;
  border-radius: 6px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
}

.discover-handle {
  font-family: var(--agora-font-mono);
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
}

.discover-desc {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  color: var(--astryx-color-text-secondary);
}

.follow-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 32px;
  padding: 0 14px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 13px;
  font-weight: 600;
  white-space: nowrap;
  text-decoration: none;
  cursor: pointer;
  flex-shrink: 0;
}

.follow-btn.is-followed {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.discover-empty {
  padding: 48px 20px;
  text-align: center;
  font-size: 14px;
  color: var(--astryx-color-text-secondary);
}

@media (max-width: 760px) {
  .discover-sticky-head {
    padding: 12px 18px;
  }

  .discover-head {
    flex-direction: column;
    align-items: stretch;
    gap: 10px;
  }

  .discover-head h1 {
    font-size: 20px;
  }

  .discover-search {
    height: 38px;
  }

  .discover-body {
    padding: 16px 18px 80px;
  }

  .discover-search-wrap {
    max-width: 100%;
  }

  .discover-grid {
    grid-template-columns: 1fr;
  }
}
</style>
