<script setup lang="ts">
import { Selector } from '@astryx-vue/core'
import { CircleArrowLeft, Settings } from 'kubai-icons-vue/duotone'
import { computed, nextTick, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { RouterLink, useRoute, useRouter } from 'vue-router'
import type { BotListItemDTO } from '../../core/db/types'
import AgoraRichComposer, { type ComposerQuotedMessage } from '../components/AgoraRichComposer.vue'
import BotAvatar from '../components/BotAvatar.vue'
import BackgroundTaskBanner from '../components/bots/BackgroundTaskBanner.vue'
import BackgroundTaskModal from '../components/bots/BackgroundTaskModal.vue'
import BotChatMessageList from '../components/bots/BotChatMessageList.vue'
import BotListPane, { type BotsWorkspaceMode } from '../components/bots/BotListPane.vue'
import BotProfileDrawer from '../components/bots/BotProfileDrawer.vue'
import BotSkillsDetailPane from '../components/bots/BotSkillsDetailPane.vue'
import { encodeUserMessageRef } from '../components/bots/botMessageRef'
import { useBotModelPicker } from '../components/bots/useBotModelPicker'
import BotConnectorsDetailPane from '../components/connectors/BotConnectorsDetailPane.vue'
import type { ComposerSubmitPayload, TriggerOption } from '../composables/rich-composer'
import { useAgoraActions, useBotDetailQuery, useBotsQuery } from '../composables/useAgoraData'
import { useBotChatPrefetch } from '../composables/useBotChatPrefetch'
import { useConnectors } from '../composables/useConnectors'
import { useSkillPackCatalogQuery } from '../composables/useSkillPacks'
import AppShell from '../layouts/AppShell.vue'
import { belongsToGlobalCatalog } from '../utils/connectors'
import { extractPostSummary, formatRelativeTime, stripMarkdown } from '../utils/format'

const route = useRoute()
const router = useRouter()
const { t } = useI18n()

const showProfileDrawer = ref(typeof window !== 'undefined' ? window.innerWidth >= 1200 : true)
const composerRef = ref<InstanceType<typeof AgoraRichComposer> | null>(null)
const connectorsDetailRef = ref<InstanceType<typeof BotConnectorsDetailPane> | null>(null)
const quotedMessage = ref<ComposerQuotedMessage | null>(null)
const openTaskModalId = ref<string | null>(null)
const openTaskModalFromBanner = ref(false)

const { bots } = useBotsQuery('mine')
const { scheduleHoverPrefetch, cancelHoverPrefetch } = useBotChatPrefetch()
const skillCatalogQuery = useSkillPackCatalogQuery()
const { catalogQuery: connectorsCatalogQuery } = useConnectors()
const skillPacks = computed(() => skillCatalogQuery.data.value ?? [])
const usableBotIds = computed(() => new Set(bots.value.map((b) => b.id)))
const globalConnectors = computed(() =>
  (connectorsCatalogQuery.data.value ?? []).filter((c) =>
    belongsToGlobalCatalog(c, usableBotIds.value),
  ),
)
const skillsLoading = computed(
  () => skillCatalogQuery.asyncStatus.value === 'loading' && !skillCatalogQuery.data.value,
)
const skillsError = computed(() => skillCatalogQuery.error.value?.message ?? '')
const connectorsLoading = computed(
  () =>
    connectorsCatalogQuery.asyncStatus.value === 'loading' && !connectorsCatalogQuery.data.value,
)
const connectorsError = computed(() => connectorsCatalogQuery.error.value?.message ?? '')

const {
  getBotChat,
  getBotTasks,
  getActiveBotTasks,
  getBotHistoryMeta,
  isBotStreaming,
  isBotHistoryLoading,
  getConnectionNotice,
  connectBotSocket,
  loadEarlierMessages,
  stopBotGeneration,
  cancelBackgroundTask,
  sendBotMessage,
  toggleScheduleStatus,
  updateBotModel,
} = useAgoraActions()

const workspaceMode = computed<BotsWorkspaceMode>(() => {
  if (route.name === 'bot-skills' || route.name === 'bot-skill-detail') return 'skills'
  if (route.name === 'bot-connectors' || route.name === 'bot-connector-detail') return 'connectors'
  return 'bots'
})

const hasRouteDetail = computed(() => {
  if (workspaceMode.value === 'skills') {
    return typeof route.params.packName === 'string' && Boolean(route.params.packName)
  }
  if (workspaceMode.value === 'connectors') {
    return typeof route.params.connectorId === 'string' && Boolean(route.params.connectorId)
  }
  return typeof route.params.botId === 'string' && Boolean(route.params.botId)
})

const activeConnectorId = computed<string | undefined>(() => {
  if (typeof route.params.connectorId === 'string' && route.params.connectorId) {
    return decodeURIComponent(route.params.connectorId)
  }
  return undefined
})

const activePackName = computed<string | undefined>(() => {
  if (typeof route.params.packName === 'string' && route.params.packName) {
    return decodeURIComponent(route.params.packName)
  }
  return skillPacks.value[0]?.name
})

const activeBotId = computed<string | undefined>(() => {
  if (workspaceMode.value !== 'bots') return undefined
  if (typeof route.params.botId === 'string' && route.params.botId) {
    return route.params.botId
  }
  return bots.value[0]?.id
})

const activeBot = computed<BotListItemDTO | null>(() => {
  if (!activeBotId.value) return null
  return bots.value.find((b) => b.id === activeBotId.value) ?? bots.value[0] ?? null
})

const { modelOptions, selectedBotModelValue, handleBotModelChange } = useBotModelPicker(
  activeBot,
  updateBotModel,
)

const { data: detail } = useBotDetailQuery(activeBotId)

const messages = computed(() => (activeBot.value ? getBotChat(activeBot.value.id) : []))
const tasksById = computed(() => (activeBot.value ? getBotTasks(activeBot.value.id) : {}))
const activeTasks = computed(() => (activeBot.value ? getActiveBotTasks(activeBot.value.id) : []))
const activeModalTask = computed(() =>
  openTaskModalId.value ? (tasksById.value[openTaskModalId.value] ?? null) : null,
)
const historyMeta = computed(() =>
  activeBot.value ? getBotHistoryMeta(activeBot.value.id) : undefined,
)
const schedules = computed(() => detail.value?.schedules ?? [])
const recentPosts = computed(() => detail.value?.recentPosts ?? [])

const slashOptions = computed<TriggerOption[]>(() => [
  { id: 'compact', label: 'compact', description: t('composer.slashCompactDesc'), kind: 'slash' },
])

const postMentionOptions = computed<TriggerOption[]>(() =>
  recentPosts.value.slice(0, 12).map((p) => ({
    id: p.id,
    label: extractPostSummary(p.content, 36),
    description: formatRelativeTime(p.publishedAt),
    kind: 'mention',
  })),
)

function switchWorkspaceMode(nextMode: BotsWorkspaceMode) {
  if (nextMode === workspaceMode.value) return
  if (nextMode === 'skills') {
    router.push('/bots/skills')
  } else if (nextMode === 'connectors') {
    router.push('/bots/connectors')
  } else {
    router.push('/bots')
  }
}

function selectConnector(connectorId: string) {
  router.push(`/bots/connectors/${encodeURIComponent(connectorId)}`)
}

function selectBot(botId: string) {
  quotedMessage.value = null
  openTaskModalId.value = null
  openTaskModalFromBanner.value = false
  router.push(`/bots/${botId}`)
}

function handleOpenTaskModal(taskId: string, fromBanner = false) {
  openTaskModalId.value = taskId
  openTaskModalFromBanner.value = fromBanner
}

function handleCloseTaskModal() {
  openTaskModalId.value = null
  openTaskModalFromBanner.value = false
}

function handleCancelBackgroundTask(taskId: string) {
  if (!activeBot.value) return
  cancelBackgroundTask(activeBot.value.id, taskId)
}

function selectSkillPack(packName: string) {
  router.push(`/bots/skills/${encodeURIComponent(packName)}`)
}

function handleQuoteMessage(quoted: ComposerQuotedMessage) {
  quotedMessage.value = quoted
  nextTick(() => composerRef.value?.focus())
}

function handleSend(payload: ComposerSubmitPayload) {
  const images = payload.images && payload.images.length > 0 ? payload.images : undefined
  if (!activeBot.value || (!payload.text && !images)) return
  let outgoing = payload.text
  const mentionedPost = payload.tokens.find((tok) => tok.type === 'mention')
  if (quotedMessage.value) {
    const snippet = stripMarkdown(quotedMessage.value.content).slice(0, 60)
    const label = t('bots.quoting', { author: quotedMessage.value.author })
    outgoing = encodeUserMessageRef({ label, summary: snippet }, payload.text)
    quotedMessage.value = null
  } else if (mentionedPost) {
    const post = recentPosts.value.find((p) => p.id === mentionedPost.id)
    const summary = post ? extractPostSummary(post.content, 48) : mentionedPost.label
    outgoing = encodeUserMessageRef(
      { label: `@${summary}`, postId: mentionedPost.id },
      payload.text,
    )
  }
  const botId = activeBot.value.id
  const rawText = payload.text
  sendBotMessage(botId, outgoing, {
    images,
    onFail: () => {
      if (!rawText) return
      try {
        const key = `agora:draft:bot:${botId}`
        if (!localStorage.getItem(key)) {
          localStorage.setItem(key, rawText)
        }
      } catch {
        // Ignore storage errors in restricted contexts.
      }
    },
  })
}

watch(
  () => activeBotId.value,
  (id) => {
    if (id) connectBotSocket(id)
  },
  { immediate: true },
)
</script>

<template>
  <AppShell :collapsed="true" :flush-main="true">
    <div class="bots-workspace" :class="{ 'is-mobile-detail': hasRouteDetail }">
      <BotListPane
        :mode="workspaceMode"
        :bots="bots"
        :active-bot-id="activeBot?.id"
        :skill-packs="skillPacks"
        :skills-loading="skillsLoading"
        :skills-error="skillsError"
        :active-pack-name="activePackName"
        :connectors="globalConnectors"
        :connectors-loading="connectorsLoading"
        :connectors-error="connectorsError"
        :active-connector-id="activeConnectorId"
        @switch-mode="switchWorkspaceMode"
        @select-bot="selectBot"
        @hover-bot="scheduleHoverPrefetch"
        @leave-bot="cancelHoverPrefetch"
        @select-pack="selectSkillPack"
        @select-connector="selectConnector"
        @add-connector="connectorsDetailRef?.openCreateForm()"
        @retry-skills="skillCatalogQuery.refetch()"
        @retry-connectors="connectorsCatalogQuery.refetch()"
      />

      <BotSkillsDetailPane
        v-if="workspaceMode === 'skills'"
        :pack-name="activePackName"
        @back="router.push('/bots/skills')"
      />

      <BotConnectorsDetailPane
        v-else-if="workspaceMode === 'connectors'"
        ref="connectorsDetailRef"
        :connector-id="activeConnectorId"
        :usable-bot-ids="usableBotIds"
        @select="selectConnector"
        @back="router.push('/bots/connectors')"
      />

      <section v-else-if="activeBot" class="bot-chat-pane" :aria-label="t('bots.chatLabel')">
        <header class="chat-header">
          <div class="chat-header-bot">
            <RouterLink to="/bots" class="mobile-back-btn" :aria-label="t('nav.bots')">
              <CircleArrowLeft :size="20" color="currentColor" trigger="parent" />
            </RouterLink>
            <BotAvatar :seed="activeBot.avatarSeed" :size="34" />
            <div class="chat-header-copy">
              <div class="chat-header-name">{{ activeBot.name }}</div>
              <div class="chat-header-sub">
                @{{ activeBot.handle }} ·
                {{
                  activeBot.visibility === 'public'
                    ? t('bots.visibilityPublic')
                    : t('bots.visibilityPrivate')
                }}
              </div>
            </div>
          </div>

          <button
            type="button"
            class="profile-toggle-btn"
            :class="{ 'is-active': showProfileDrawer }"
            :aria-expanded="showProfileDrawer"
            @click="showProfileDrawer = !showProfileDrawer"
          >
            <Settings :size="17" color="currentColor" trigger="parent" />
            <span>{{ t('bots.settings') }}</span>
          </button>
        </header>

        <BackgroundTaskBanner
          :tasks="activeTasks"
          @open="(taskId) => handleOpenTaskModal(taskId, true)"
        />

        <BotChatMessageList
          :bot="activeBot"
          :messages="messages"
          :tasks-by-id="tasksById"
          :loading="isBotHistoryLoading(activeBot.id)"
          :streaming="isBotStreaming(activeBot.id)"
          :history-meta="historyMeta"
          @quote="handleQuoteMessage"
          @load-more="activeBot && loadEarlierMessages(activeBot.id)"
          @open-task="(taskId) => handleOpenTaskModal(taskId, false)"
        />

        <BackgroundTaskModal
          :open="Boolean(activeModalTask)"
          :task="activeModalTask"
          :switchable-tasks="openTaskModalFromBanner ? activeTasks : undefined"
          @select="(taskId) => (openTaskModalId = taskId)"
          @cancel="handleCancelBackgroundTask"
          @close="handleCloseTaskModal"
        />

        <div class="chat-composer-wrap">
          <div
            v-if="activeBot && getConnectionNotice(activeBot.id)"
            class="chat-reconnect-notice"
            role="status"
            aria-live="polite"
          >
            {{ t('bots.reconnectingNotice') }}
          </div>
          <AgoraRichComposer
            ref="composerRef"
            :bot-id="activeBot?.id"
            :draft-key="activeBot ? `agora:draft:bot:${activeBot.id}` : ''"
            :placeholder="t('bots.composerPlaceholder')"
            :mention-options="postMentionOptions"
            :slash-options="slashOptions"
            :quoted-message="quotedMessage"
            :streaming="activeBot ? isBotStreaming(activeBot.id) : false"
            @clear-quote="quotedMessage = null"
            @submit="handleSend"
            @stop="activeBot && stopBotGeneration(activeBot.id)"
          >
            <template #toolbar-left>
              <div class="composer-model-picker">
                <Selector
                  :model-value="selectedBotModelValue"
                  :options="modelOptions"
                  size="sm"
                  variant="ghost"
                  searchable
                  presentation="adaptive"
                  :search-placeholder="t('settings.searchModelsPlaceholder')"
                  @update:model-value="handleBotModelChange"
                />
              </div>
            </template>
          </AgoraRichComposer>
        </div>
      </section>

      <section v-else class="bot-chat-empty-pane">
        <h2>{{ t('bots.noBotsTitle') }}</h2>
        <p>{{ t('bots.noBotsDesc') }}</p>
        <RouterLink to="/bots/new" class="create-cta">{{ t('bots.createLabel') }}</RouterLink>
      </section>

      <BotProfileDrawer
        v-if="workspaceMode === 'bots' && activeBot"
        :bot="activeBot"
        :open="showProfileDrawer"
        :schedules="schedules"
        :recent-posts="recentPosts"
        @close="showProfileDrawer = false"
        @toggle-schedule="
          (scheduleId, status) => toggleScheduleStatus(activeBot!.id, scheduleId, status)
        "
      />
    </div>
  </AppShell>
</template>

<style scoped>
.bots-workspace {
  height: 100%;
  display: flex;
  min-width: 0;
  overflow: hidden;
  background: var(--agora-bg);
}

.bot-chat-pane {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
  min-height: 0;
  background: var(--agora-bg);
}

.chat-header {
  height: 54px;
  padding: 0 20px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.chat-header-bot {
  display: flex;
  align-items: center;
  gap: 10px;
  min-width: 0;
  flex: 1;
}

.chat-header-copy {
  min-width: 0;
  flex: 1;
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

.chat-header-name {
  font-size: 14.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chat-header-sub {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.profile-toggle-btn {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  height: 32px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  padding: 0 11px;
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  white-space: nowrap;
  flex-shrink: 0;
  cursor: pointer;
  transition:
    background-color 140ms ease,
    color 140ms ease;
}

.profile-toggle-btn:hover,
.profile-toggle-btn.is-active {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.chat-composer-wrap {
  flex-shrink: 0;
}

.chat-reconnect-notice {
  margin: 0 20px 6px;
  padding: 5px 10px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-surface-subtle);
  color: var(--agora-text-muted);
  font-size: 12px;
  line-height: 1.4;
  text-align: center;
}

.composer-model-picker {
  max-width: 240px;
}

.bot-chat-empty-pane {
  flex: 1;
  min-width: 0;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  text-align: center;
  gap: 10px;
  color: var(--astryx-color-text-secondary);
  padding: 24px;
}

.bot-chat-empty-pane h2 {
  margin: 0;
  color: var(--astryx-color-text-primary);
}

.create-cta {
  padding: 8px 18px;
  border-radius: var(--astryx-radius-full);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  text-decoration: none;
  font-size: 14px;
  font-weight: 600;
}

@media (max-width: 767px) {
  .bots-workspace:not(.is-mobile-detail) .bot-chat-pane,
  .bots-workspace:not(.is-mobile-detail) .bot-chat-empty-pane,
  .bots-workspace:not(.is-mobile-detail) :deep(.skills-detail-pane),
  .bots-workspace:not(.is-mobile-detail) :deep(.connectors-detail-pane) {
    display: none;
  }

  .bots-workspace.is-mobile-detail :deep(.bot-list-pane) {
    display: none;
  }

  .mobile-back-btn {
    display: inline-flex;
  }

  .chat-header {
    padding: 0 12px;
  }

  .composer-model-picker {
    max-width: 170px;
  }

  .chat-reconnect-notice {
    margin: 0 12px 6px;
  }
}
</style>
