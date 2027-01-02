<script setup lang="ts">
import { BookOpen, CirclePlus } from 'kubai-icons-vue/duotone'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { ConnectorView } from '../../../core/connectors/types'
import type { BotListItemDTO } from '../../../core/db/types'
import type { SkillPackSummaryDTO } from '../../../core/skills/types'
import { formatRelativeTime, stripMarkdown } from '../../utils/format'
import BotAvatar from '../BotAvatar.vue'

export type BotsWorkspaceMode = 'bots' | 'skills' | 'connectors'

const props = defineProps<{
  mode: BotsWorkspaceMode
  bots: BotListItemDTO[]
  activeBotId?: string
  skillPacks: SkillPackSummaryDTO[]
  skillsLoading?: boolean
  skillsError?: string
  activePackName?: string
  connectors?: ConnectorView[]
  connectorsLoading?: boolean
  connectorsError?: string
  activeConnectorId?: string
}>()

const emit = defineEmits<{
  'switch-mode': [mode: BotsWorkspaceMode]
  'select-bot': [botId: string]
  'hover-bot': [botId: string]
  'leave-bot': [botId: string]
  'select-pack': [packName: string]
  'select-connector': [connectorId: string]
  'add-connector': []
  'retry-skills': []
  'retry-connectors': []
}>()

const { t } = useI18n()
const botSearch = ref('')
const skillSearch = ref('')
const connectorSearch = ref('')
const connectedOnly = ref(false)
const connectorsConnectedOnly = ref(false)

const filteredBots = computed(() => {
  const q = botSearch.value.trim().toLowerCase()
  if (!q) return props.bots
  return props.bots.filter(
    (b) => b.name.toLowerCase().includes(q) || b.handle.toLowerCase().includes(q),
  )
})

const connectedSkillCount = computed(
  () => props.skillPacks.filter((pack) => Boolean(pack.connection)).length,
)

const filteredSkillPacks = computed(() => {
  const q = skillSearch.value.trim().toLocaleLowerCase()
  return props.skillPacks.filter((pack) => {
    if (connectedOnly.value && !pack.connection) return false
    if (!q) return true
    return `${pack.name} ${pack.description} ${pack.ownerName}`.toLocaleLowerCase().includes(q)
  })
})

const connectedConnectorCount = computed(
  () => (props.connectors ?? []).filter((conn) => conn.connected).length,
)

const filteredConnectors = computed(() => {
  const q = connectorSearch.value.trim().toLocaleLowerCase()
  return (props.connectors ?? []).filter((conn) => {
    if (connectorsConnectedOnly.value && !conn.connected) return false
    if (!q) return true
    return `${conn.name} ${conn.description} ${conn.serverUrl ?? ''}`
      .toLocaleLowerCase()
      .includes(q)
  })
})
</script>

<template>
  <aside
    class="bot-list-pane"
    :aria-label="
      mode === 'bots'
        ? t('bots.listLabel')
        : mode === 'skills'
          ? t('bots.tabSkills')
          : t('bots.tabConnectors')
    "
  >
    <header class="bot-list-head">
      <div class="pane-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="pane-tab"
          :class="{ 'is-active': mode === 'bots' }"
          :aria-selected="mode === 'bots'"
          @click="emit('switch-mode', 'bots')"
        >
          <span>{{ t('bots.tabBots') }}</span>
          <span v-if="mode === 'bots'" class="pane-tab-indicator" />
        </button>
        <button
          type="button"
          role="tab"
          class="pane-tab"
          :class="{ 'is-active': mode === 'skills' }"
          :aria-selected="mode === 'skills'"
          @click="emit('switch-mode', 'skills')"
        >
          <span>{{ t('bots.tabSkills') }}</span>
          <span v-if="mode === 'skills'" class="pane-tab-indicator" />
        </button>
        <button
          type="button"
          role="tab"
          class="pane-tab"
          :class="{ 'is-active': mode === 'connectors' }"
          :aria-selected="mode === 'connectors'"
          @click="emit('switch-mode', 'connectors')"
        >
          <span>{{ t('bots.tabConnectors') }}</span>
          <span v-if="mode === 'connectors'" class="pane-tab-indicator" />
        </button>
      </div>

      <RouterLink
        v-if="mode === 'bots'"
        to="/bots/new"
        class="bot-add-btn"
        :title="t('bots.createLabel')"
        :aria-label="t('bots.createLabel')"
      >
        <CirclePlus :size="18" color="currentColor" trigger="parent" />
      </RouterLink>
      <button
        v-else-if="mode === 'connectors'"
        type="button"
        class="bot-add-btn"
        :title="t('connectors.addCustom')"
        :aria-label="t('connectors.addCustom')"
        @click="emit('add-connector')"
      >
        <CirclePlus :size="18" color="currentColor" trigger="parent" />
      </button>
    </header>

    <template v-if="mode === 'bots'">
      <div class="bot-search-wrap">
        <input v-model="botSearch" type="search" :placeholder="t('bots.searchPlaceholder')" />
      </div>

      <div v-if="filteredBots.length > 0" class="bot-list-items">
        <button
          v-for="bot in filteredBots"
          :key="bot.id"
          type="button"
          class="bot-row"
          :class="{ 'is-active': activeBotId === bot.id }"
          @click="emit('select-bot', bot.id)"
          @pointerenter="emit('hover-bot', bot.id)"
          @pointerleave="emit('leave-bot', bot.id)"
          @focusin="emit('hover-bot', bot.id)"
          @focusout="emit('leave-bot', bot.id)"
        >
          <BotAvatar :seed="bot.avatarSeed" :size="40" />
          <div class="bot-row-body">
            <div class="bot-row-top">
              <span class="bot-row-name">{{ bot.name }}</span>
              <span v-if="bot.lastChatAt" class="bot-row-time">
                {{ formatRelativeTime(bot.lastChatAt) }}
              </span>
            </div>
            <div class="bot-row-preview">
              {{ bot.lastChatPreview ? stripMarkdown(bot.lastChatPreview) : bot.roleSummary }}
            </div>
          </div>
        </button>
      </div>

      <div v-else class="pane-empty-wrap">
        <div class="pane-empty-card">
          <p class="pane-empty-title">{{ t('bots.noBotsTitle') }}</p>
          <p class="pane-empty-desc">{{ t('bots.noBotsDesc') }}</p>
          <RouterLink to="/bots/new" class="pane-empty-cta">{{ t('bots.createLabel') }}</RouterLink>
        </div>
      </div>
    </template>

    <template v-else-if="mode === 'skills'">
      <div class="bot-search-wrap">
        <input
          v-model="skillSearch"
          type="search"
          :placeholder="t('skillPacks.searchPlaceholder')"
        />
        <button
          v-if="connectedSkillCount > 0"
          type="button"
          class="skill-filter-chip"
          :class="{ 'is-active': connectedOnly }"
          @click="connectedOnly = !connectedOnly"
        >
          {{ t('skillPacks.connectedCount', { count: connectedSkillCount }) }}
        </button>
      </div>

      <div v-if="skillsLoading" class="pane-empty-wrap">
        <div class="pane-empty-card" aria-busy="true">{{ t('skillPacks.loading') }}</div>
      </div>

      <div v-else-if="skillsError" class="pane-empty-wrap">
        <div class="pane-empty-card is-error" role="alert">
          <p class="pane-empty-desc">{{ skillsError }}</p>
          <button type="button" class="pane-retry-btn" @click="emit('retry-skills')">
            {{ t('skillPacks.retry') }}
          </button>
        </div>
      </div>

      <div v-else-if="filteredSkillPacks.length > 0" class="bot-list-items">
        <button
          v-for="pack in filteredSkillPacks"
          :key="pack.name"
          type="button"
          class="bot-row"
          :class="{ 'is-active': activePackName === pack.name }"
          @click="emit('select-pack', pack.name)"
        >
          <span class="skill-row-icon">
            <BookOpen :size="18" color="currentColor" trigger="none" />
          </span>
          <div class="bot-row-body">
            <div class="bot-row-top">
              <span class="bot-row-name">{{ pack.name }}</span>
              <span
                v-if="pack.connection"
                class="skill-status-dot"
                :class="pack.usable ? 'is-live' : 'is-muted'"
                :title="pack.usable ? t('skillPacks.connected') : t('skillPacks.unavailable')"
              />
            </div>
            <div class="bot-row-preview">
              {{ pack.description || t('skillPacks.skillCount', { count: pack.skillCount }) }}
            </div>
          </div>
        </button>
      </div>

      <div v-else class="pane-empty-wrap">
        <div class="pane-empty-card">
          <p class="pane-empty-desc">
            {{ skillSearch ? t('skillPacks.noMatch') : t('skillPacks.empty') }}
          </p>
        </div>
      </div>
    </template>

    <template v-else>
      <div class="bot-search-wrap">
        <input
          v-model="connectorSearch"
          type="search"
          :placeholder="t('connectors.searchPlaceholder')"
        />
        <button
          v-if="connectedConnectorCount > 0"
          type="button"
          class="skill-filter-chip"
          :class="{ 'is-active': connectorsConnectedOnly }"
          @click="connectorsConnectedOnly = !connectorsConnectedOnly"
        >
          {{ t('connectors.connectedCount', { count: connectedConnectorCount }) }}
        </button>
      </div>

      <div v-if="connectorsLoading" class="pane-empty-wrap">
        <div class="pane-empty-card" aria-busy="true">{{ t('connectors.loading') }}</div>
      </div>

      <div v-else-if="connectorsError" class="pane-empty-wrap">
        <div class="pane-empty-card is-error" role="alert">
          <p class="pane-empty-desc">{{ connectorsError }}</p>
          <button type="button" class="pane-retry-btn" @click="emit('retry-connectors')">
            {{ t('connectors.retry') }}
          </button>
        </div>
      </div>

      <div v-else-if="filteredConnectors.length > 0" class="bot-list-items">
        <button
          v-for="conn in filteredConnectors"
          :key="conn.id"
          type="button"
          class="bot-row"
          :class="{ 'is-active': activeConnectorId === conn.id }"
          @click="emit('select-connector', conn.id)"
        >
          <span class="skill-row-icon" aria-hidden="true">
            <img v-if="conn.iconUrl" :src="conn.iconUrl" alt="" class="conn-mini-img" />
            <span v-else class="conn-mini-glyph">{{ conn.name.slice(0, 1).toUpperCase() }}</span>
          </span>
          <div class="bot-row-body">
            <div class="bot-row-top">
              <span class="bot-row-name">{{ conn.name }}</span>
              <span
                v-if="conn.connected"
                class="skill-status-dot"
                :class="conn.needsReauth ? 'is-muted' : 'is-live'"
              />
            </div>
            <div class="bot-row-preview">
              {{
                conn.connected
                  ? conn.needsReauth
                    ? t('connectors.reauthRequired')
                    : t('connectors.connected')
                  : t('connectors.notConnected')
              }}
            </div>
          </div>
        </button>
      </div>
      <div v-else class="pane-empty-wrap">
        <div class="pane-empty-card">
          <p class="pane-empty-desc">
            {{ connectorSearch ? t('connectors.noMatch') : t('connectors.empty') }}
          </p>
        </div>
      </div>
    </template>
  </aside>
</template>

<style scoped>
.bot-list-pane {
  width: 264px;
  flex-shrink: 0;
  border-right: 1px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  min-height: 0;
}

.bot-list-head {
  height: 54px;
  padding: 0 14px 0 16px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: stretch;
  justify-content: space-between;
  gap: 8px;
  flex-shrink: 0;
}

.pane-tabs {
  display: flex;
  align-items: stretch;
  gap: 14px;
  min-width: 0;
}

.conn-mini-img {
  width: 20px;
  height: 20px;
  border-radius: 5px;
  object-fit: cover;
}

.conn-mini-glyph {
  font-size: 12px;
  font-weight: 600;
}

.pane-tab {
  position: relative;
  border: none;
  background: transparent;
  color: var(--agora-text-muted);
  font: inherit;
  font-size: 14.5px;
  font-weight: 500;
  cursor: pointer;
  display: inline-flex;
  align-items: center;
  white-space: nowrap;
  padding: 0;
  transition: color 125ms ease;
}

.pane-tab:hover {
  color: var(--astryx-color-text-primary);
}

.pane-tab.is-active {
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.pane-tab-indicator {
  position: absolute;
  left: 0;
  right: 0;
  bottom: 0;
  height: 2px;
  border-radius: 2px;
  background: var(--astryx-color-accent);
}

.bot-add-btn {
  align-self: center;
  width: 32px;
  height: 32px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  display: grid;
  place-items: center;
  text-decoration: none;
  flex-shrink: 0;
  cursor: pointer;
  transition: background-color 140ms ease;
}

.bot-add-btn:hover {
  background: var(--agora-overlay-hover);
}

.bot-search-wrap {
  padding: 10px 12px 6px;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bot-search-wrap input {
  width: 100%;
  height: 34px;
  padding: 0 12px;
  border: none;
  outline: none;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
}

.skill-filter-chip {
  align-self: flex-start;
  height: 26px;
  padding: 0 10px;
  border: 1px solid var(--agora-border);
  border-radius: 999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.skill-filter-chip.is-active {
  background: var(--agora-neutral);
  border-color: transparent;
  color: var(--astryx-color-text-primary);
  font-weight: 500;
}

.bot-list-items {
  flex: 1;
  overflow-y: auto;
  padding: 4px 8px 12px;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bot-row {
  display: flex;
  align-items: center;
  gap: 10px;
  width: 100%;
  padding: 10px;
  border: none;
  border-radius: var(--astryx-radius-container);
  background: transparent;
  color: inherit;
  text-align: left;
  cursor: pointer;
  font: inherit;
}

.bot-row:hover {
  background: var(--astryx-color-overlay-hover);
}

.bot-row.is-active {
  background: var(--astryx-color-neutral);
}

.skill-row-icon {
  width: 38px;
  height: 38px;
  border-radius: 10px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  flex-shrink: 0;
}

.bot-row-body {
  min-width: 0;
  flex: 1;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.bot-row-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 6px;
}

.bot-row-name {
  font-size: 14px;
  font-weight: 600;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.bot-row-time {
  font-size: 11px;
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
}

.skill-status-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.skill-status-dot.is-live {
  background: var(--astryx-color-success);
}

.skill-status-dot.is-muted {
  background: var(--astryx-color-text-disabled);
}

.bot-row-preview {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.pane-empty-wrap {
  padding: 12px;
}

.pane-empty-card {
  padding: 28px 14px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.pane-empty-card.is-error {
  color: var(--astryx-color-text-error, #ef4444);
}

.pane-empty-title {
  margin: 0;
  font-size: 14px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.pane-empty-desc {
  margin: 0;
  line-height: 1.5;
  text-wrap: balance;
}

.pane-empty-cta {
  margin-top: 4px;
  padding: 6px 14px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  text-decoration: none;
  font-size: 12.5px;
  font-weight: 600;
}

.pane-retry-btn {
  padding: 5px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font-size: 12.5px;
  cursor: pointer;
}

@media (min-width: 768px) {
  .pane-empty-card {
    padding: 24px 8px;
  }

  .pane-empty-title,
  .pane-empty-cta {
    display: none;
  }
}

@media (max-width: 1023px) {
  .bot-list-pane {
    width: 224px;
  }
}

@media (max-width: 767px) {
  .bot-list-pane {
    width: 100%;
    border-right: none;
  }
}
</style>
