<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  BotConnectorView,
  CreateCustomConnectorInput,
  ImportCustomConnectorsInput,
  UpdateCustomConnectorInput,
} from '../../../core/connectors/types'
import { botConnectorsQuery, useConnectors } from '../../composables/useConnectors'
import { pushToast } from '../../composables/useToast'
import ConnectorCustomForm from './ConnectorCustomForm.vue'
import ConnectorManagePanel from './ConnectorManagePanel.vue'
import ConnectorModalShell from './ConnectorModalShell.vue'

const props = withDefaults(
  defineProps<{
    botId: string
    isOwner?: boolean
  }>(),
  {
    isOwner: true,
  },
)

const { t } = useI18n()
const addOpen = shallowRef(false)
const copySource = shallowRef<BotConnectorView>()
const managingId = shallowRef('')
const editingInModal = shallowRef(false)

const overviewQuery = useQuery(() => botConnectorsQuery(props.botId))
const {
  catalogQuery,
  busyId,
  actionError,
  authorize,
  connect,
  disconnect,
  createCustom,
  importCustom,
  updateCustom,
  deleteCustom,
  toggleBotBinding,
} = useConnectors()

const toggledIds = shallowRef<ReadonlySet<string>>(new Set())

const scopedPersonal = computed(() =>
  (overviewQuery.data.value?.personal ?? []).filter(
    (item) => item.scope !== 'global' && (item.appliesToBot || toggledIds.value.has(item.id)),
  ),
)

const globalCount = computed(
  () =>
    (overviewQuery.data.value?.personal ?? []).filter(
      (item) => item.scope === 'global' && item.connected,
    ).length,
)

const sharedList = computed(() => overviewQuery.data.value?.shared ?? [])
const loading = computed(
  () => overviewQuery.asyncStatus.value === 'loading' && !overviewQuery.data.value,
)

const managingConnector = computed(() =>
  managingId.value
    ? (catalogQuery.data.value ?? []).find((c) => c.id === managingId.value)
    : undefined,
)

async function toggle(connector: BotConnectorView, enabled: boolean) {
  toggledIds.value = new Set([...toggledIds.value, connector.id])
  await toggleBotBinding(connector.id, props.botId, enabled)
}

async function handleCreate(input: CreateCustomConnectorInput) {
  const created = await createCustom(input)
  if (!created) return
  closeForm()
  if (created.connectMode === 'oauth') {
    await authorize(created.id)
  } else {
    pushToast({ message: t('connectors.connectedToast', { name: created.name }), tone: 'success' })
  }
}

async function handleImport(input: ImportCustomConnectorsInput) {
  const res = await importCustom(input)
  if (!res) return
  if (res.failedCount === 0) {
    closeForm()
    pushToast({
      message: t('connectors.importSummary', { imported: res.importedCount, failed: 0 }),
      tone: 'success',
    })
  } else {
    actionError.value = res.results
      .filter((r) => !r.ok)
      .map((r) => `${r.name}: ${r.error}`)
      .join('；')
  }
}

async function handleEnable(connectorIds: string[]) {
  for (const id of connectorIds) {
    await toggleBotBinding(id, props.botId, true)
  }
  if (!actionError.value) closeForm()
}

async function handleEdit(connectorId: string, input: UpdateCustomConnectorInput) {
  const updated = await updateCustom(connectorId, input)
  if (!updated) return
  editingInModal.value = false
  pushToast({ message: t('connectors.savedToast'), tone: 'success' })
}

async function handleDelete(connectorId: string) {
  if (await deleteCustom(connectorId)) {
    closeManageModal()
    pushToast({ message: t('connectors.deletedToast'), tone: 'success' })
  }
}

function rowStatusText(item: BotConnectorView) {
  if (!item.connected) return t('connectors.botSectionDisconnected')
  if (!item.appliesToBot) return t('connectors.botSectionPaused')
  return item.scope === 'bot_shared'
    ? t('connectors.botSectionSharedActive')
    : t('connectors.botSectionPersonalActive')
}

function openCopy(connector: BotConnectorView) {
  actionError.value = ''
  copySource.value = connector
  closeManageModal()
}

function closeForm() {
  addOpen.value = false
  copySource.value = undefined
  actionError.value = ''
}

function closeManageModal() {
  managingId.value = ''
  editingInModal.value = false
  actionError.value = ''
}
</script>

<template>
  <section class="profile-section bot-connectors-section">
    <div class="section-head">
      <h3 class="profile-section-title">{{ t('connectors.botSectionTitle') }}</h3>
      <button
        type="button"
        class="mini-add-btn"
        @click="
          actionError = '';
          addOpen = true
        "
      >
        <span class="icon-wrap" aria-hidden="true">
          <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
            <path
              d="M8 3v10M3 8h10"
              stroke="currentColor"
              stroke-width="1.6"
              stroke-linecap="round"
            />
          </svg>
        </span>
        <span>{{ t('connectors.botSectionAdd') }}</span>
      </button>
    </div>

    <p v-if="loading" class="hint">{{ t('connectors.loading') }}</p>
    <p v-else-if="scopedPersonal.length === 0 && sharedList.length === 0" class="hint">
      {{ t('connectors.botSectionEmpty') }}
    </p>

    <ul v-else class="connector-items">
      <li v-for="item in sharedList" :key="`shared:${item.id}`" class="connector-row">
        <div class="row-copy">
          <span class="row-name" :title="item.name">{{ item.name }}</span>
          <span class="row-meta">{{ t('connectors.sharedByOwner') }}</span>
        </div>
        <span class="shared-badge">{{ t('connectors.sharedTag') }}</span>
      </li>

      <li v-for="item in scopedPersonal" :key="item.id" class="connector-row">
        <button
          type="button"
          class="row-main"
          @click="
            actionError = '';
            managingId = item.id;
            editingInModal = false
          "
        >
          <span class="row-copy">
            <span class="row-name" :title="item.name">{{ item.name }}</span>
            <span class="row-meta">{{ rowStatusText(item) }}</span>
          </span>
        </button>

        <button
          type="button"
          class="row-icon-btn"
          :disabled="busyId === item.id"
          :title="t('connectors.duplicate')"
          :aria-label="t('connectors.duplicate')"
          @click="openCopy(item)"
        >
          <span class="icon-wrap" aria-hidden="true">
            <svg width="13.5" height="13.5" viewBox="0 0 16 16" fill="none">
              <rect
                x="5.5"
                y="5.5"
                width="7.5"
                height="7.5"
                rx="1.5"
                stroke="currentColor"
                stroke-width="1.4"
              />
              <path
                d="M3.5 10.5V4a1 1 0 0 1 1-1h6.5"
                stroke="currentColor"
                stroke-width="1.4"
                stroke-linecap="round"
              />
            </svg>
          </span>
        </button>

        <button
          type="button"
          class="mini-switch"
          role="switch"
          :class="{ on: item.appliesToBot }"
          :aria-checked="item.appliesToBot"
          :aria-label="t('connectors.toggleForBot', { name: item.name })"
          :disabled="busyId === item.id"
          @click="toggle(item, !item.appliesToBot)"
        >
          <span class="mini-switch-thumb" />
        </button>
      </li>
    </ul>

    <p v-if="globalCount > 0" class="global-note">
      {{ t('connectors.botSectionGlobalNote', { count: globalCount }) }}
    </p>

    <p v-if="actionError && !addOpen && !copySource && !managingId" class="error" role="alert">
      {{ actionError }}
    </p>

    <ConnectorModalShell
      :open="addOpen || Boolean(copySource)"
      :title="copySource ? t('connectors.copyTitle') : t('connectors.addTitle')"
      @close="closeForm"
    >
      <ConnectorCustomForm
        mode="create"
        :copy-from="copySource"
        :default-bot-id="botId"
        :default-bot-owned="isOwner"
        :busy="busyId === '__create__' || busyId === '__import__'"
        :error="actionError"
        @cancel="closeForm"
        @submit-create="handleCreate"
        @submit-import="handleImport"
        @submit-enable="handleEnable"
      />
    </ConnectorModalShell>

    <ConnectorModalShell
      :open="Boolean(managingConnector)"
      :title="editingInModal ? t('connectors.editTitle') : t('connectors.manage')"
      @close="closeManageModal"
    >
      <ConnectorCustomForm
        v-if="editingInModal && managingConnector"
        mode="edit"
        :initial-connector="managingConnector"
        :busy="busyId === managingConnector.id"
        :error="actionError"
        @cancel="editingInModal = false"
        @submit-edit="handleEdit"
      />
      <ConnectorManagePanel
        v-else-if="managingConnector"
        :connector="managingConnector"
        :busy="busyId === managingConnector.id"
        :back-label="t('connectors.backToBot')"
        @back="closeManageModal"
        @connect="connect(managingConnector)"
        @reauthorize="authorize(managingConnector.id)"
        @disconnect="disconnect(managingConnector.id)"
        @edit="
          editingInModal = true;
          actionError = ''
        "
        @duplicate="openCopy({ ...managingConnector, appliesToBot: true })"
        @delete-custom="handleDelete(managingConnector.id)"
      />
    </ConnectorModalShell>
  </section>
</template>

<style scoped>
.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap svg {
  display: block;
}

.section-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.profile-section-title {
  margin: 0;
  font-size: 13px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.mini-add-btn {
  display: inline-flex;
  align-items: center;
  gap: 4px;
  height: 26px;
  padding: 0 9px;
  border: 1px solid var(--agora-border);
  border-radius: 6px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 11.5px;
  font-weight: 500;
  cursor: pointer;
}

.mini-add-btn:hover {
  background: var(--agora-neutral);
}

.hint,
.global-note,
.error {
  margin: 10px 0 0;
  font-size: 12px;
  line-height: 1.45;
  color: var(--agora-text-muted);
}

.error {
  color: var(--astryx-color-text-error);
}

.connector-items {
  list-style: none;
  margin: 10px -8px 0 0;
  padding: 0 8px 0 0;
  display: flex;
  flex-direction: column;
  gap: 7px;
  max-height: 316px;
  overflow-y: auto;
  overscroll-behavior: contain;
}

.connector-row {
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 10px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-surface-subtle);
}

.row-main {
  flex: 1;
  min-width: 0;
  padding: 0;
  border: none;
  background: transparent;
  color: inherit;
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.row-main:hover .row-name {
  text-decoration: underline;
  text-underline-offset: 2px;
}

.row-copy {
  display: flex;
  flex-direction: column;
  gap: 1px;
  min-width: 0;
  flex: 1;
}

.row-name {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-meta {
  font-size: 11px;
  color: var(--agora-text-muted);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.row-icon-btn {
  width: 24px;
  height: 24px;
  border: none;
  border-radius: 6px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  display: inline-flex;
  align-items: center;
  justify-content: center;
  cursor: pointer;
  flex-shrink: 0;
}

.row-icon-btn:hover:not(:disabled) {
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
}

.mini-switch {
  width: 30px;
  height: 17px;
  border-radius: 9999px;
  border: none;
  padding: 2px;
  background: var(--agora-neutral);
  display: inline-flex;
  align-items: center;
  cursor: pointer;
  flex-shrink: 0;
  transition: background-color 140ms ease;
}

.mini-switch.on {
  background: var(--astryx-color-accent);
}

.mini-switch-thumb {
  width: 13px;
  height: 13px;
  border-radius: 9999px;
  background: var(--agora-bg);
  transition: transform 140ms ease;
}

.mini-switch.on .mini-switch-thumb {
  transform: translateX(13px);
}

.shared-badge {
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-secondary);
  font-size: 10.5px;
  flex-shrink: 0;
}
</style>
