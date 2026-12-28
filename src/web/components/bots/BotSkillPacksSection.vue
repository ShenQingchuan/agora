<script setup lang="ts">
import { BookOpen } from 'kubai-icons-vue/duotone'
import { shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { BotSkillPackDTO } from '../../../core/skills/types'
import { useBotSkillPacksQuery, useSkillPackActions } from '../../composables/useSkillPacks'

/** Per-bot toggle list for skill packs configured with scope = "bots"; hidden when empty. */
const props = defineProps<{ botId: string }>()
const { t } = useI18n()

const packsQuery = useBotSkillPacksQuery(() => props.botId)
const actions = useSkillPackActions()
const busyName = shallowRef('')
const actionError = shallowRef('')

async function toggle(pack: BotSkillPackDTO) {
  busyName.value = pack.name
  actionError.value = ''
  try {
    await actions.setBotEnabled(pack.name, props.botId, !pack.enabled)
  } catch (err) {
    actionError.value = err instanceof Error ? err.message : String(err)
  } finally {
    busyName.value = ''
  }
}
</script>

<template>
  <section v-if="packsQuery.data.value?.length" class="profile-section">
    <div class="profile-section-head">
      <h3 class="profile-section-title">{{ t('skillPacks.botSection') }}</h3>
      <RouterLink to="/bots/skills" class="profile-section-link">
        {{ t('skillPacks.manage') }}
      </RouterLink>
    </div>
    <ul class="bot-skill-list">
      <li v-for="pack in packsQuery.data.value" :key="pack.name" class="bot-skill-row">
        <BookOpen class="bot-skill-icon" :size="15" color="currentColor" trigger="none" />
        <div class="bot-skill-copy">
          <span class="bot-skill-name" :title="pack.name">{{ pack.name }}</span>
          <span class="bot-skill-meta">
            {{ pack.usable ? pack.description : t('skillPacks.delisted') }}
          </span>
        </div>
        <button
          type="button"
          class="bot-skill-toggle"
          :class="{ 'is-active': pack.enabled }"
          :disabled="busyName === pack.name"
          @click="toggle(pack)"
        >
          {{ pack.enabled ? t('skillPacks.enabled') : t('skillPacks.enable') }}
        </button>
      </li>
    </ul>
    <p v-if="actionError" class="bot-skill-error" role="alert">{{ actionError }}</p>
  </section>
</template>

<style scoped>
.profile-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
  padding-top: 16px;
  border-top: 1px solid var(--agora-border);
}

.profile-section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.profile-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
}

.profile-section-link {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  text-decoration: none;
}

.profile-section-link:hover {
  color: var(--astryx-color-text-primary);
}

.bot-skill-list {
  margin: 0;
  padding: 0;
  list-style: none;
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.bot-skill-row {
  display: flex;
  align-items: center;
  gap: 10px;
}

.bot-skill-icon {
  flex-shrink: 0;
  color: var(--astryx-color-text-secondary);
}

.bot-skill-copy {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
}

.bot-skill-name,
.bot-skill-meta {
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.bot-skill-name {
  font-size: 13px;
  font-weight: 500;
}

.bot-skill-meta {
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
}

.bot-skill-toggle {
  flex-shrink: 0;
  padding: 4px 10px;
  border: 1px solid var(--agora-border);
  border-radius: 999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 12px;
  white-space: nowrap;
  cursor: pointer;
}

.bot-skill-toggle.is-active {
  background: var(--agora-neutral);
  border-color: transparent;
  color: var(--astryx-color-text-primary);
}

.bot-skill-error {
  margin: 0;
  font-size: 11.5px;
  color: var(--astryx-color-text-error, #ef4444);
}
</style>
