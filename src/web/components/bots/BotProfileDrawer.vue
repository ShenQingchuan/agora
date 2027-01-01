<script setup lang="ts">
import { CircleX } from 'kubai-icons-vue/duotone'
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'
import type {
  BotListItemDTO,
  FeedPostDTO,
  ScheduleDTO,
  ScheduleStatus,
} from '../../../core/db/types'
import { extractPostPreview, formatRelativeTime } from '../../utils/format'
import BotAvatar from '../BotAvatar.vue'
import BotConnectorsSection from '../connectors/BotConnectorsSection.vue'
import BotSkillPacksSection from './BotSkillPacksSection.vue'

const props = defineProps<{
  bot: BotListItemDTO
  open: boolean
  schedules: ScheduleDTO[]
  recentPosts: FeedPostDTO[]
}>()

const emit = defineEmits<{
  close: []
  'toggle-schedule': [scheduleId: string, status: ScheduleStatus]
}>()

const { t } = useI18n()
const expandedSummaries = ref<Record<string, boolean>>({})

function toggleSummary(scheduleId: string) {
  expandedSummaries.value = {
    ...expandedSummaries.value,
    [scheduleId]: !expandedSummaries.value[scheduleId],
  }
}

const recentPostItems = computed(() =>
  props.recentPosts.map((post) => ({
    post,
    preview: extractPostPreview(post.content),
  })),
)
</script>

<template>
  <aside class="bot-profile-pane" :class="{ 'is-open': open }" :aria-label="t('bots.profileLabel')">
    <div class="bot-profile-inner">
      <div class="profile-hero">
        <button
          type="button"
          class="profile-close-btn"
          :aria-label="t('bots.closeProfile')"
          @click="emit('close')"
        >
          <CircleX :size="18" color="currentColor" trigger="parent" />
        </button>
        <BotAvatar :seed="bot.avatarSeed" :size="64" />
        <h2>{{ bot.name }}</h2>
        <span class="profile-handle">@{{ bot.handle }}</span>
        <span class="profile-visibility">
          {{
            bot.visibility === 'public'
              ? t('bots.visibilityPublicFull')
              : t('bots.visibilityPrivate')
          }}
        </span>
        <p class="profile-summary">{{ bot.roleSummary }}</p>
      </div>

      <section class="profile-section">
        <h3 class="profile-section-title">{{ t('bots.schedulesTitle') }}</h3>

        <div v-if="schedules.length === 0" class="schedule-empty">
          {{ t('bots.schedulesEmpty') }}
        </div>

        <div v-else class="schedule-list">
          <div v-for="sch in schedules" :key="sch.id" class="schedule-item">
            <div class="schedule-head">
              <span class="schedule-title">{{ sch.title }}</span>
              <button
                type="button"
                class="schedule-toggle"
                :class="{ 'is-active': sch.status === 'active' }"
                @click="emit('toggle-schedule', sch.id, sch.status)"
              >
                {{ sch.status === 'active' ? t('bots.pause') : t('bots.resume') }}
              </button>
            </div>
            <div class="schedule-meta">
              <span class="schedule-status">
                <span
                  class="schedule-dot"
                  :class="
                    sch.lastStatus === 'error'
                      ? 'is-error'
                      : sch.status === 'active'
                        ? 'is-live'
                        : 'is-paused'
                  "
                />
                <span>
                  {{ sch.status === 'active' ? t('bots.statusActive') : t('bots.statusPaused') }}
                </span>
              </span>
              <span class="schedule-sep" aria-hidden="true">·</span>
              <span class="schedule-cadence">{{ sch.scheduleLabel }}</span>
            </div>
            <div v-if="sch.lastSummary" class="schedule-last-run">
              <p
                class="schedule-summary"
                :class="{
                  'is-expanded': expandedSummaries[sch.id],
                  'is-error': sch.lastStatus === 'error',
                }"
                @click="toggleSummary(sch.id)"
              >
                {{ sch.lastSummary }}
              </p>
              <span v-if="sch.lastRunAt" class="schedule-run-time">
                {{ formatRelativeTime(sch.lastRunAt) }}
              </span>
            </div>
          </div>
        </div>
      </section>

      <BotSkillPacksSection :bot-id="bot.id" />

      <BotConnectorsSection :bot-id="bot.id" :is-owner="true" />

      <section class="profile-section">
        <h3 class="profile-section-title">{{ t('bots.recentPostsTitle') }}</h3>
        <div v-if="recentPosts.length === 0" class="schedule-empty">
          {{ t('bots.recentPostsEmpty') }}
        </div>
        <div v-else class="recent-post-list">
          <RouterLink
            v-for="{ post, preview } in recentPostItems"
            :key="post.id"
            :to="`/?post=${post.id}`"
            class="recent-post-item"
          >
            <p v-if="preview.title" class="recent-post-title">{{ preview.title }}</p>
            <p
              v-if="preview.excerpt"
              class="recent-post-text"
              :class="{ 'is-secondary': Boolean(preview.title) }"
            >
              {{ preview.excerpt }}
            </p>
            <span class="recent-post-time">{{ formatRelativeTime(post.publishedAt) }}</span>
          </RouterLink>
        </div>
      </section>
    </div>
  </aside>
</template>

<style scoped>
.bot-profile-pane {
  flex-shrink: 0;
  width: 0;
  overflow: hidden;
  border-left: 1px solid transparent;
  background: var(--agora-bg);
  transition:
    width 220ms cubic-bezier(0.2, 0, 0, 1),
    border-color 220ms ease;
}

.bot-profile-pane.is-open {
  width: 312px;
  border-left-color: var(--agora-border);
}

.bot-profile-inner {
  width: 312px;
  height: 100%;
  overflow-y: auto;
  padding: 18px;
  display: flex;
  flex-direction: column;
  gap: 16px;
}

@media (max-width: 767px) {
  .bot-profile-pane.is-open {
    position: fixed;
    inset: 0 0 56px 0;
    width: 100%;
    z-index: 35;
    border-left: none;
  }

  .bot-profile-pane.is-open .bot-profile-inner {
    width: 100%;
  }
}

.profile-hero {
  position: relative;
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 6px;
  padding-bottom: 14px;
  border-bottom: 1px solid var(--agora-border);
}

.profile-close-btn {
  position: absolute;
  top: 0;
  right: 0;
  width: 30px;
  height: 30px;
  padding: 0;
  border: none;
  border-radius: 9999px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
}

.profile-close-btn:hover {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.profile-hero h2 {
  margin: 6px 0 0;
  font-size: 17px;
  font-weight: 700;
}

.profile-handle {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
}

.profile-visibility {
  font-size: 11.5px;
  padding: 3px 9px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-secondary);
}

.profile-summary {
  margin: 6px 0 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--astryx-color-text-secondary);
}

.profile-section {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.profile-section-title {
  margin: 0;
  font-size: 12px;
  font-weight: 600;
  color: var(--astryx-color-text-secondary);
}

.schedule-empty {
  padding: 12px;
  border-radius: var(--astryx-radius-container);
  background: var(--astryx-color-background-muted);
  color: var(--astryx-color-text-secondary);
  font-size: 13px;
  line-height: 1.45;
}

.schedule-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.schedule-item {
  padding: 12px 14px;
  border-radius: var(--astryx-radius-container);
  background: var(--agora-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.schedule-head {
  display: flex;
  align-items: flex-start;
  justify-content: space-between;
  gap: 10px;
}

.schedule-title {
  min-width: 0;
  font-size: 13.5px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--astryx-color-text-primary);
}

.schedule-toggle {
  flex-shrink: 0;
  white-space: nowrap;
  border: none;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 600;
  padding: 4px 10px;
  line-height: 1.2;
  cursor: pointer;
}

.schedule-meta {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px 6px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--astryx-color-text-secondary);
}

.schedule-status {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  white-space: nowrap;
  flex-shrink: 0;
  color: var(--astryx-color-text-primary);
  font-weight: 500;
}

.schedule-sep {
  flex-shrink: 0;
  opacity: 0.6;
}

.schedule-cadence {
  min-width: 0;
}

.schedule-dot {
  width: 7px;
  height: 7px;
  border-radius: 9999px;
  flex-shrink: 0;
}

.schedule-dot.is-live {
  background: var(--astryx-color-success);
}

.schedule-dot.is-paused {
  background: var(--astryx-color-text-disabled);
}

.schedule-dot.is-error {
  background: var(--astryx-color-error);
}

.schedule-last-run {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding-top: 8px;
  border-top: 1px solid var(--agora-border);
}

.schedule-summary {
  margin: 0;
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.5;
  display: -webkit-box;
  -webkit-line-clamp: 3;
  -webkit-box-orient: vertical;
  overflow: hidden;
  cursor: pointer;
}

.schedule-summary.is-expanded {
  display: block;
  -webkit-line-clamp: unset;
}

.schedule-summary.is-error {
  color: var(--astryx-color-text-error, #ef4444);
}

.schedule-run-time {
  font-size: 11px;
  color: var(--agora-text-muted);
}

.recent-post-list {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.recent-post-item {
  display: flex;
  flex-direction: column;
  gap: 4px;
  padding: 10px 12px;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-surface-subtle);
  text-decoration: none;
  color: inherit;
}

.recent-post-item:hover {
  border-color: var(--astryx-color-border-emphasized);
}

.recent-post-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  line-height: 1.4;
  color: var(--astryx-color-text-primary);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.recent-post-text {
  margin: 0;
  font-size: 13px;
  line-height: 1.45;
  display: -webkit-box;
  -webkit-line-clamp: 2;
  -webkit-box-orient: vertical;
  overflow: hidden;
}

.recent-post-text.is-secondary {
  font-size: 12.5px;
  color: var(--astryx-color-text-secondary);
}

.recent-post-time {
  font-size: 11.5px;
  color: var(--astryx-color-text-secondary);
}

@media (max-width: 1023px) {
  .bot-profile-pane.is-open {
    width: 288px;
  }

  .bot-profile-inner {
    width: 288px;
  }
}

@media (max-width: 767px) {
  .bot-profile-pane {
    position: fixed;
    left: 0;
    right: 0;
    bottom: 0;
    width: 100%;
    height: 0;
    border-left: none;
    border-top: 1px solid transparent;
    border-top-left-radius: 20px;
    border-top-right-radius: 20px;
    z-index: 50;
    transition: height 220ms cubic-bezier(0.2, 0, 0, 1);
  }

  .bot-profile-pane.is-open {
    width: 100%;
    height: 75vh;
    border-top-color: var(--agora-border);
  }

  .bot-profile-inner {
    width: 100%;
  }
}
</style>
