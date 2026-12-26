<script setup lang="ts">
import { BookOpen, Search } from 'kubai-icons-vue/duotone'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type { SkillPackScope, SkillPackVisibility } from '../../../core/skills/types'
import {
  useSkillPackActions,
  useSkillPackCatalogQuery,
  useSkillPackDetailQuery,
} from '../../composables/useSkillPacks'
import SkillFileView from '../skills/SkillFileView.vue'
import SkillPackDetail from '../skills/SkillPackDetail.vue'

const { t } = useI18n()

const search = shallowRef('')
const connectedOnly = shallowRef(false)
const activeName = shallowRef('')
const activeSkill = shallowRef('')
const busy = shallowRef('')
const error = shallowRef('')

watch(activeName, () => {
  activeSkill.value = ''
  error.value = ''
})

const catalogQuery = useSkillPackCatalogQuery()
const detailQuery = useSkillPackDetailQuery(activeName)
const actions = useSkillPackActions()

const catalog = computed(() => catalogQuery.data.value ?? [])
const connectedCount = computed(() => catalog.value.filter((p) => Boolean(p.connection)).length)
const visible = computed(() => {
  const keyword = search.value.trim().toLocaleLowerCase()
  return catalog.value.filter((pack) => {
    if (connectedOnly.value && !pack.connection) return false
    if (!keyword) return true
    return `${pack.name} ${pack.description} ${pack.ownerName}`
      .toLocaleLowerCase()
      .includes(keyword)
  })
})
const loading = computed(
  () => catalogQuery.asyncStatus.value === 'loading' && !catalogQuery.data.value,
)
const detail = computed(() =>
  detailQuery.data.value?.name === activeName.value ? detailQuery.data.value : undefined,
)

async function runAction(key: string, fn: () => Promise<unknown>) {
  busy.value = key
  error.value = ''
  try {
    await fn()
  } catch (err) {
    error.value = err instanceof Error ? err.message : String(err)
  } finally {
    busy.value = ''
  }
}

function onConnect(scope: SkillPackScope) {
  if (!detail.value) return
  void runAction(`connect:${detail.value.name}`, () => actions.connect(detail.value!.name, scope))
}

function onDisconnect() {
  if (!detail.value) return
  void runAction(`disconnect:${detail.value.name}`, async () => {
    await actions.disconnect(detail.value!.name)
    await detailQuery.refetch()
  })
}

function onSetVisibility(visibility: SkillPackVisibility) {
  if (!detail.value) return
  void runAction(`visibility:${detail.value.name}`, () =>
    actions.setVisibility(detail.value!.name, visibility),
  )
}

function onSetListing(listed: boolean) {
  if (!detail.value) return
  void runAction(`listing:${detail.value.name}`, () =>
    actions.setListing(detail.value!.name, listed),
  )
}
</script>

<template>
  <h1 class="settings-title">{{ t('settings.navSkills') }}</h1>

  <template v-if="activeName">
    <SkillFileView
      v-if="detail && activeSkill"
      :pack="detail.name"
      :skill="activeSkill"
      @back="activeSkill = ''"
    />
    <SkillPackDetail
      v-else-if="detail"
      :pack="detail"
      :busy="busy"
      :error="error"
      @back="activeName = ''"
      @connect="onConnect"
      @disconnect="onDisconnect"
      @set-visibility="onSetVisibility"
      @set-listing="onSetListing"
      @open-skill="(skill) => (activeSkill = skill)"
    />
    <div v-else-if="detailQuery.error.value" class="skills-state is-error" role="alert">
      <span>{{ detailQuery.error.value.message }}</span>
      <button type="button" class="skills-retry" @click="activeName = ''">
        {{ t('skillPacks.back') }}
      </button>
    </div>
    <div v-else class="skills-state" aria-busy="true">
      {{ t('skillPacks.loading') }}
    </div>
  </template>

  <template v-else>
    <div class="skills-toolbar">
      <div class="skills-search-wrap">
        <Search class="skills-search-icon" :size="15" color="currentColor" trigger="none" />
        <input
          v-model="search"
          type="search"
          class="skills-search"
          :placeholder="t('skillPacks.searchPlaceholder')"
        />
      </div>
      <button
        v-if="connectedCount > 0"
        type="button"
        class="skills-filter-btn"
        :class="{ 'is-active': connectedOnly }"
        @click="connectedOnly = !connectedOnly"
      >
        {{ t('skillPacks.connectedCount', { count: connectedCount }) }}
      </button>
    </div>

    <div v-if="loading" class="skills-state" aria-busy="true">
      {{ t('skillPacks.loading') }}
    </div>

    <div v-else-if="catalogQuery.error.value" class="skills-state is-error" role="alert">
      <span>{{ catalogQuery.error.value.message }}</span>
      <button type="button" class="skills-retry" @click="catalogQuery.refetch()">
        {{ t('skillPacks.retry') }}
      </button>
    </div>

    <div v-else-if="visible.length > 0" class="skills-list">
      <article v-for="pack in visible" :key="pack.name" class="pack-card">
        <button type="button" class="pack-card-main" @click="activeName = pack.name">
          <span class="pack-card-icon">
            <BookOpen :size="18" color="currentColor" trigger="none" />
          </span>
          <div class="pack-card-copy">
            <div class="pack-card-title-row">
              <span class="pack-card-name">{{ pack.name }}</span>
              <span class="pack-card-count">
                {{ t('skillPacks.skillCount', { count: pack.skillCount }) }}
              </span>
            </div>
            <p class="pack-card-desc">{{ pack.description }}</p>
          </div>
        </button>
        <button
          type="button"
          class="pack-card-btn"
          :class="{ 'is-connected': Boolean(pack.connection) }"
          @click="activeName = pack.name"
        >
          {{
            pack.connection
              ? pack.usable
                ? t('skillPacks.connected')
                : t('skillPacks.unavailable')
              : t('skillPacks.open')
          }}
        </button>
      </article>
    </div>

    <div v-else class="skills-empty">
      <p>{{ search ? t('skillPacks.noMatch') : t('skillPacks.empty') }}</p>
    </div>
  </template>
</template>

<style scoped>
.settings-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.skills-toolbar {
  display: flex;
  align-items: center;
  gap: 10px;
}

.skills-search-wrap {
  position: relative;
  flex: 1;
}

.skills-search-icon {
  position: absolute;
  left: 12px;
  top: 50%;
  transform: translateY(-50%);
  color: var(--astryx-color-text-muted);
  pointer-events: none;
}

.skills-search {
  width: 100%;
  height: 36px;
  padding: 0 12px 0 34px;
  border: 1px solid var(--agora-border);
  border-radius: 10px;
  background: var(--agora-surface);
  color: var(--astryx-color-text-primary);
  font-size: 13.5px;
  outline: none;
}

.skills-search:focus {
  border-color: var(--astryx-color-text-secondary);
}

.skills-filter-btn {
  height: 36px;
  padding: 0 12px;
  border: 1px solid var(--agora-border);
  border-radius: 10px;
  background: var(--agora-surface);
  color: var(--astryx-color-text-secondary);
  font-size: 13px;
  cursor: pointer;
  white-space: nowrap;
}

.skills-filter-btn.is-active {
  background: var(--agora-accent-soft);
  color: var(--astryx-color-text-primary);
  border-color: var(--astryx-color-text-secondary);
}

.skills-list {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.pack-card {
  display: flex;
  align-items: center;
  gap: 12px;
  padding: 12px 14px;
  border: 1px solid var(--agora-border);
  border-radius: 12px;
  background: var(--agora-surface);
}

.pack-card-main {
  flex: 1;
  min-width: 0;
  display: flex;
  align-items: center;
  gap: 12px;
  border: none;
  background: transparent;
  padding: 0;
  text-align: left;
  color: inherit;
  cursor: pointer;
}

.pack-card-icon {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  border-radius: 9px;
  background: var(--agora-accent-soft);
  color: var(--astryx-color-text-primary);
  flex-shrink: 0;
}

.pack-card-copy {
  flex: 1;
  min-width: 0;
}

.pack-card-title-row {
  display: flex;
  align-items: baseline;
  gap: 8px;
}

.pack-card-name {
  font-size: 14px;
  font-weight: 600;
}

.pack-card-count {
  font-size: 12px;
  color: var(--astryx-color-text-muted);
}

.pack-card-desc {
  margin: 2px 0 0;
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.pack-card-btn {
  flex-shrink: 0;
  height: 30px;
  padding: 0 12px;
  border: 1px solid var(--agora-border);
  border-radius: 999px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font-size: 12.5px;
  font-weight: 500;
  cursor: pointer;
}

.pack-card-btn.is-connected {
  background: var(--agora-accent-soft);
  border-color: transparent;
}

.skills-state,
.skills-empty {
  padding: 36px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--astryx-color-text-muted);
  border: 1px dashed var(--agora-border);
  border-radius: 12px;
}

.skills-state.is-error {
  color: var(--astryx-color-danger, #ef4444);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.skills-retry {
  padding: 5px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-surface);
  color: var(--astryx-color-text-primary);
  font-size: 12.5px;
  cursor: pointer;
}
</style>
