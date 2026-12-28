<script setup lang="ts">
import { BookOpen, CircleArrowLeft } from 'kubai-icons-vue/duotone'
import { computed, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type { SkillPackScope, SkillPackVisibility } from '../../../core/skills/types'
import { useSkillPackActions, useSkillPackDetailQuery } from '../../composables/useSkillPacks'
import SkillFileView from '../skills/SkillFileView.vue'
import SkillPackDetail from '../skills/SkillPackDetail.vue'

const props = defineProps<{
  packName?: string
}>()

const emit = defineEmits<{
  back: []
}>()

const { t } = useI18n()

const activePackRef = computed(() => props.packName ?? '')
const activeSkill = shallowRef('')
const busy = shallowRef('')
const error = shallowRef('')

watch(activePackRef, () => {
  activeSkill.value = ''
  error.value = ''
})

const detailQuery = useSkillPackDetailQuery(activePackRef)
const actions = useSkillPackActions()

const detail = computed(() =>
  activePackRef.value && detailQuery.data.value?.name === activePackRef.value
    ? detailQuery.data.value
    : undefined,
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
  <section class="skills-detail-pane" :aria-label="t('bots.tabSkills')">
    <header class="skills-detail-header">
      <RouterLink to="/bots/skills" class="mobile-back-btn" :aria-label="t('skillPacks.back')">
        <CircleArrowLeft :size="20" color="currentColor" trigger="parent" />
      </RouterLink>
      <div class="skills-header-copy">
        <div class="skills-header-title">{{ activePackRef || t('bots.tabSkills') }}</div>
        <div v-if="detail" class="skills-header-sub">
          v{{ detail.version }} · {{ t('skillPacks.skillCount', { count: detail.skills.length }) }}
        </div>
      </div>
    </header>

    <div class="skills-detail-scroll">
      <div v-if="activePackRef" class="skills-detail-inner">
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
          hide-back
          @back="emit('back')"
          @connect="onConnect"
          @disconnect="onDisconnect"
          @set-visibility="onSetVisibility"
          @set-listing="onSetListing"
          @open-skill="(skill) => (activeSkill = skill)"
        />
        <div v-else-if="detailQuery.error.value" class="skills-state is-error" role="alert">
          <span>{{ detailQuery.error.value.message }}</span>
          <button type="button" class="skills-retry" @click="detailQuery.refetch()">
            {{ t('skillPacks.retry') }}
          </button>
        </div>
        <div v-else class="skills-state" aria-busy="true">
          {{ t('skillPacks.loading') }}
        </div>
      </div>

      <div v-else class="skills-empty-pane">
        <span class="skills-empty-icon">
          <BookOpen :size="24" color="currentColor" trigger="none" />
        </span>
        <h2>{{ t('skillPacks.emptyTitle') }}</h2>
        <RouterLink to="/bots" class="skills-empty-cta">{{
          t('skillPacks.backToBots')
        }}</RouterLink>
      </div>
    </div>
  </section>
</template>

<style scoped>
.skills-detail-pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--agora-bg);
}

.skills-detail-header {
  height: 54px;
  padding: 0 20px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  gap: 10px;
  flex-shrink: 0;
}

.mobile-back-btn {
  display: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin-left: -6px;
  border-radius: 8px;
  color: var(--astryx-color-text-secondary);
  text-decoration: none;
  flex-shrink: 0;
}

.skills-header-copy {
  min-width: 0;
  flex: 1;
}

.skills-header-title {
  font-size: 14.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skills-header-sub {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.skills-detail-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 24px 28px 40px;
}

.skills-detail-inner {
  width: 100%;
  max-width: 720px;
  margin: 0 auto;
}

.skills-state {
  padding: 40px 16px;
  text-align: center;
  font-size: 13.5px;
  color: var(--astryx-color-text-secondary);
}

.skills-state.is-error {
  color: var(--astryx-color-text-error, #ef4444);
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
}

.skills-retry {
  padding: 6px 14px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font-size: 12.5px;
  cursor: pointer;
}

.skills-empty-pane {
  height: 100%;
  min-height: 320px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  max-width: 360px;
  margin: 0 auto;
  color: var(--astryx-color-text-secondary);
}

.skills-empty-icon {
  width: 48px;
  height: 48px;
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  margin-bottom: 4px;
}

.skills-empty-pane h2 {
  margin: 0;
  font-size: 16.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.skills-empty-cta {
  margin-top: 6px;
  padding: 8px 18px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  text-decoration: none;
  font-size: 13.5px;
  font-weight: 600;
}

@media (max-width: 767px) {
  .mobile-back-btn {
    display: inline-flex;
  }

  .skills-detail-header {
    padding: 0 12px;
  }

  .skills-detail-scroll {
    padding: 16px 14px 32px;
  }
}
</style>
