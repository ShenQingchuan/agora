<script setup lang="ts">
import { BookOpen, CircleArrowLeft } from 'kubai-icons-vue/duotone'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  SkillPackDetailDTO,
  SkillPackScope,
  SkillPackVisibility,
} from '../../../core/skills/types'

const props = defineProps<{
  pack: SkillPackDetailDTO
  busy: string
  error: string
  hideBack?: boolean
}>()

const emit = defineEmits<{
  back: []
  connect: [scope: SkillPackScope]
  disconnect: []
  setVisibility: [visibility: SkillPackVisibility]
  setListing: [listed: boolean]
  openSkill: [skill: string]
}>()

const { t } = useI18n()
const scopeChoice = shallowRef<SkillPackScope>('global')
const visibilityChoice = shallowRef<SkillPackVisibility>('self')

watch(
  () => props.pack.connection?.scope,
  (scope) => {
    scopeChoice.value = scope ?? 'global'
  },
  { immediate: true },
)

watch(
  () => props.pack.sharing?.visibility,
  (vis) => {
    if (vis) visibilityChoice.value = vis
  },
  { immediate: true },
)

watch(scopeChoice, (scope) => {
  if (props.pack.connection && props.pack.connection.scope !== scope) {
    emit('connect', scope)
  }
})

watch(
  () => props.error,
  (message) => {
    if (message && props.pack.connection) {
      scopeChoice.value = props.pack.connection.scope
    }
  },
)

const canToggle = computed(() => Boolean(props.pack.connection || props.pack.usable))
const statusHint = computed(() => {
  if (!props.pack.listed) {
    return props.pack.isOwner ? t('skillPacks.delistedOwnerHint') : t('skillPacks.delistedHint')
  }
  if (!props.pack.usable) return t('skillPacks.unavailableHint')
  return ''
})

type DetailTab = 'skills' | 'usage' | 'visibility'
const tabs = computed(() => {
  const list: { id: DetailTab; label: string }[] = [
    { id: 'skills', label: `${t('skillPacks.skills')} (${props.pack.skills.length})` },
  ]
  if (props.pack.usable) {
    list.push({ id: 'usage', label: t('skillPacks.usageTab') })
  }
  if (props.pack.sharing) {
    list.push({ id: 'visibility', label: t('skillPacks.sharingTab') })
  }
  return list
})

const selectedTab = shallowRef<DetailTab>('skills')
const activeTab = computed<DetailTab>({
  get: () =>
    tabs.value.some((tab) => tab.id === selectedTab.value) ? selectedTab.value : 'skills',
  set: (tab) => {
    selectedTab.value = tab
  },
})

watch(
  () => props.pack.name,
  () => {
    selectedTab.value = 'skills'
  },
)

function toggleEnabled() {
  if (props.pack.connection) emit('disconnect')
  else emit('connect', scopeChoice.value)
}

function selectVisibility(vis: SkillPackVisibility) {
  visibilityChoice.value = vis
  if (props.pack.sharing && props.pack.sharing.visibility !== vis) {
    emit('setVisibility', vis)
  }
}
</script>

<template>
  <section class="pack-detail">
    <button v-if="!props.hideBack" type="button" class="back-btn" @click="emit('back')">
      <CircleArrowLeft :size="16" color="currentColor" trigger="parent" />
      <span>{{ t('skillPacks.back') }}</span>
    </button>

    <div class="pack-hero">
      <span class="pack-icon">
        <BookOpen :size="20" color="currentColor" trigger="none" />
      </span>
      <div class="pack-hero-copy">
        <div class="pack-title-row">
          <h2>{{ props.pack.name }}</h2>
          <span class="pack-version">v{{ props.pack.version }}</span>
        </div>
        <p class="pack-desc">{{ props.pack.description }}</p>
      </div>
      <button
        v-if="canToggle"
        type="button"
        class="pack-action-btn"
        :class="{ 'is-secondary': Boolean(props.pack.connection) }"
        :disabled="Boolean(props.busy)"
        @click="toggleEnabled"
      >
        {{ props.pack.connection ? t('skillPacks.disable') : t('skillPacks.enable') }}
      </button>
    </div>

    <p v-if="statusHint" class="pack-hint" role="status">{{ statusHint }}</p>

    <div v-if="tabs.length > 1" class="pack-tabs" role="tablist">
      <button
        v-for="tab in tabs"
        :key="tab.id"
        type="button"
        role="tab"
        class="pack-tab"
        :class="{ 'is-active': activeTab === tab.id }"
        :aria-selected="activeTab === tab.id"
        @click="activeTab = tab.id"
      >
        {{ tab.label }}
      </button>
    </div>

    <div v-if="activeTab === 'skills'" class="skill-list">
      <button
        v-for="skill in props.pack.skills"
        :key="skill.name"
        type="button"
        class="skill-row"
        @click="emit('openSkill', skill.name)"
      >
        <div class="skill-row-main">
          <span class="skill-row-name">{{ skill.name }}</span>
          <span class="skill-row-desc">{{ skill.description }}</span>
        </div>
        <span class="skill-row-arrow" aria-hidden="true">→</span>
      </button>
    </div>

    <div v-else-if="activeTab === 'usage'" class="option-card">
      <label class="radio-row">
        <input v-model="scopeChoice" type="radio" value="global" :disabled="Boolean(props.busy)" />
        <div>
          <div class="radio-title">{{ t('skillPacks.scopeGlobal') }}</div>
          <div class="radio-desc">{{ t('skillPacks.scopeGlobalHint') }}</div>
        </div>
      </label>
      <div class="option-divider" />
      <label class="radio-row">
        <input v-model="scopeChoice" type="radio" value="bots" :disabled="Boolean(props.busy)" />
        <div>
          <div class="radio-title">{{ t('skillPacks.scopeBots') }}</div>
          <div class="radio-desc">{{ t('skillPacks.scopeBotsHint') }}</div>
        </div>
      </label>
    </div>

    <div v-else-if="props.pack.sharing" class="owner-settings">
      <div class="option-card">
        <label class="radio-row">
          <input
            type="radio"
            :checked="visibilityChoice === 'self'"
            :disabled="Boolean(props.busy)"
            @change="selectVisibility('self')"
          />
          <div>
            <div class="radio-title">{{ t('skillPacks.visibilitySelf') }}</div>
            <div class="radio-desc">{{ t('skillPacks.visibilitySelfHint') }}</div>
          </div>
        </label>
        <div class="option-divider" />
        <label class="radio-row">
          <input
            type="radio"
            :checked="visibilityChoice === 'public'"
            :disabled="Boolean(props.busy)"
            @change="selectVisibility('public')"
          />
          <div>
            <div class="radio-title">{{ t('skillPacks.visibilityPublic') }}</div>
            <div class="radio-desc">{{ t('skillPacks.visibilityPublicHint') }}</div>
          </div>
        </label>
      </div>

      <div class="listing-row">
        <span class="listing-copy">
          {{ props.pack.listed ? t('skillPacks.delistDesc') : t('skillPacks.relistDesc') }}
        </span>
        <button
          type="button"
          class="pack-action-btn is-secondary"
          :disabled="Boolean(props.busy)"
          @click="emit('setListing', !props.pack.listed)"
        >
          {{ props.pack.listed ? t('skillPacks.delist') : t('skillPacks.relist') }}
        </button>
      </div>
    </div>

    <p v-if="props.error" class="pack-error" role="alert">{{ props.error }}</p>
  </section>
</template>

<style scoped>
.pack-detail {
  display: flex;
  flex-direction: column;
  gap: 16px;
}

.back-btn {
  align-self: flex-start;
  display: inline-flex;
  align-items: center;
  gap: 6px;
  padding: 5px 8px;
  margin-left: -8px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 13px;
  cursor: pointer;
}

.back-btn:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.pack-hero {
  display: flex;
  align-items: flex-start;
  gap: 14px;
  padding: 16px;
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-surface-subtle);
}

.pack-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 40px;
  height: 40px;
  border-radius: 10px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  flex-shrink: 0;
}

.pack-hero-copy {
  flex: 1;
  min-width: 0;
}

.pack-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
  flex-wrap: wrap;
}

.pack-title-row h2 {
  margin: 0;
  font-size: 16px;
  font-weight: 600;
}

.pack-version {
  font-family: var(--agora-font-mono);
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.pack-desc {
  margin: 4px 0 0;
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.5;
}

.pack-action-btn {
  flex-shrink: 0;
  height: 32px;
  padding: 0 14px;
  border: none;
  border-radius: 999px;
  background: var(--astryx-color-text-primary);
  color: var(--agora-bg);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  white-space: nowrap;
}

.pack-action-btn.is-secondary {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  border: 1px solid var(--agora-border);
}

.pack-action-btn:disabled {
  opacity: 0.55;
  cursor: default;
}

.pack-hint {
  margin: 0;
  padding: 10px 12px;
  border-radius: 10px;
  background: var(--agora-surface-subtle);
  border: 1px solid var(--agora-border);
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
}

.pack-tabs {
  display: flex;
  gap: 6px;
  border-bottom: 1px solid var(--agora-border);
  padding-bottom: 8px;
}

.pack-tab {
  padding: 6px 12px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.pack-tab:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.pack-tab.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.skill-list {
  display: flex;
  flex-direction: column;
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
}

.skill-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 12px 16px;
  border: none;
  border-bottom: 1px solid var(--agora-border);
  background: transparent;
  text-align: left;
  cursor: pointer;
  color: inherit;
}

.skill-row:last-child {
  border-bottom: none;
}

.skill-row:hover {
  background: var(--agora-overlay-hover);
}

.skill-row-main {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.skill-row-name {
  font-size: 13.5px;
  font-weight: 600;
}

.skill-row-desc {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.45;
}

.skill-row-arrow {
  color: var(--astryx-color-text-secondary);
  flex-shrink: 0;
}

.option-card {
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
}

.radio-row {
  display: flex;
  align-items: flex-start;
  gap: 10px;
  padding: 14px 16px;
  cursor: pointer;
}

.radio-row input {
  margin-top: 3px;
}

.radio-title {
  font-size: 13.5px;
  font-weight: 500;
}

.radio-desc {
  margin-top: 2px;
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
}

.option-divider {
  height: 1px;
  background: var(--agora-border);
}

.owner-settings {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.listing-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  padding: 14px 16px;
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-surface-subtle);
}

.listing-copy {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
}

.pack-error {
  margin: 0;
  font-size: 12.5px;
  color: var(--astryx-color-text-error, #ef4444);
}
</style>
