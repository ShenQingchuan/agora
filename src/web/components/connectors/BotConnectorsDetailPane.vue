<script setup lang="ts">
import { Button, IconButton } from '@astryx-vue/core'
import { CircleArrowLeft } from 'kubai-icons-vue/duotone'
import { computed, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  ConnectorView,
  CreateCustomConnectorInput,
  ImportCustomConnectorsInput,
  ImportCustomConnectorsResult,
  UpdateCustomConnectorInput,
} from '../../../core/connectors/types'
import { useConnectors } from '../../composables/useConnectors'
import { pushToast } from '../../composables/useToast'
import { stripSecretHeadersForDuplicate } from '../../utils/connectorHeaderPresets'
import { belongsToGlobalCatalog, isUnboundBotConnector } from '../../utils/connectors'
import ConnectorCard from './ConnectorCard.vue'
import ConnectorCustomForm from './ConnectorCustomForm.vue'
import ConnectorManagePanel from './ConnectorManagePanel.vue'
import ConnectorModalShell from './ConnectorModalShell.vue'

const props = defineProps<{
  connectorId?: string
  usableBotIds?: ReadonlySet<string>
}>()

const emit = defineEmits<{
  back: []
  select: [connectorId: string]
}>()

const { t } = useI18n()
const search = shallowRef('')
const formMode = shallowRef<'none' | 'create' | 'edit'>('none')
const copySource = shallowRef<ConnectorView>()
const importSummary = shallowRef<ImportCustomConnectorsResult>()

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
} = useConnectors()

const catalog = computed(() => catalogQuery.data.value ?? [])
const globalCatalog = computed(() =>
  catalog.value.filter((c) => belongsToGlobalCatalog(c, props.usableBotIds)),
)
const connectedCatalog = computed(() => globalCatalog.value.filter((c) => c.connected))
const visibleCatalog = computed(() => {
  const kw = search.value.trim().toLocaleLowerCase()
  if (!kw) return globalCatalog.value
  return globalCatalog.value.filter((c) =>
    `${c.name} ${c.description} ${c.serverUrl ?? ''}`.toLocaleLowerCase().includes(kw),
  )
})
const activeConnector = computed(() =>
  props.connectorId ? catalog.value.find((c) => c.id === props.connectorId) : undefined,
)
const loading = computed(
  () => catalogQuery.asyncStatus.value === 'loading' && !catalogQuery.data.value,
)

async function onConnect(connector: ConnectorView) {
  importSummary.value = undefined
  if (await connect(connector)) {
    emit('select', connector.id)
    pushToast({
      message: t('connectors.connectedToast', { name: connector.name }),
      tone: 'success',
    })
  }
}

async function onDisconnect(connectorId: string) {
  if (await disconnect(connectorId)) {
    pushToast({ message: t('connectors.disconnectedToast'), tone: 'info' })
    if (!activeConnector.value?.isCustom) emit('back')
  }
}

function openCreateForm() {
  actionError.value = ''
  importSummary.value = undefined
  copySource.value = undefined
  formMode.value = 'create'
}

defineExpose({ openCreateForm })

function openCopyForm(connector: ConnectorView) {
  actionError.value = ''
  copySource.value = {
    ...connector,
    headers: stripSecretHeadersForDuplicate(connector.headers),
  }
  formMode.value = 'create'
}

function closeForm() {
  formMode.value = 'none'
  copySource.value = undefined
  actionError.value = ''
}

async function handleCreate(input: CreateCustomConnectorInput) {
  const created = await createCustom(input)
  if (!created) return
  closeForm()
  emit('select', created.id)
  if (created.connectMode === 'oauth') {
    await authorize(created.id)
  } else {
    pushToast({ message: t('connectors.connectedToast', { name: created.name }), tone: 'success' })
  }
}

async function handleImport(input: ImportCustomConnectorsInput) {
  const res = await importCustom(input)
  if (!res) return
  importSummary.value = res
  if (res.failedCount === 0) closeForm()
}

async function handleEdit(connectorId: string, input: UpdateCustomConnectorInput) {
  const updated = await updateCustom(connectorId, input)
  if (!updated) return
  closeForm()
  emit('select', updated.id)
  pushToast({ message: t('connectors.savedToast'), tone: 'success' })
}

async function handleDelete(connectorId: string) {
  if (await deleteCustom(connectorId)) {
    emit('back')
    pushToast({ message: t('connectors.deletedToast'), tone: 'success' })
  }
}
</script>

<template>
  <section class="connectors-detail-pane" :aria-label="t('connectors.title')">
    <header class="pane-header">
      <div class="header-left">
        <button
          type="button"
          class="mobile-back-btn"
          :aria-label="t('connectors.back')"
          @click="emit('back')"
        >
          <CircleArrowLeft :size="20" color="currentColor" trigger="parent" />
        </button>
        <h2 class="pane-title">
          {{ activeConnector ? t('connectors.manage') : t('connectors.title') }}
        </h2>
      </div>

      <span v-if="!activeConnector && connectedCatalog.length > 0" class="connected-overview">
        <span class="connected-logos">
          <img
            v-for="item in connectedCatalog.filter((c) => c.iconUrl).slice(0, 3)"
            :key="item.id"
            :src="item.iconUrl"
            alt=""
          />
        </span>
        <span>{{ t('connectors.connectedCount', { count: connectedCatalog.length }) }}</span>
      </span>
    </header>

    <div class="pane-scroll">
      <p v-if="actionError && formMode === 'none'" class="pane-error" role="alert">
        {{ actionError }}
      </p>

      <div v-if="loading" class="connector-grid" aria-busy="true">
        <div v-for="idx in 4" :key="idx" class="connector-skeleton" />
      </div>

      <div v-else-if="catalogQuery.error.value" class="pane-state" role="alert">
        <span>{{ catalogQuery.error.value.message }}</span>
        <Button
          variant="secondary"
          size="sm"
          :label="t('connectors.retry')"
          @click="catalogQuery.refetch()"
        />
      </div>

      <ConnectorManagePanel
        v-else-if="activeConnector"
        :connector="activeConnector"
        :busy="busyId === activeConnector.id"
        @back="emit('back')"
        @connect="onConnect(activeConnector)"
        @reauthorize="authorize(activeConnector.id)"
        @disconnect="onDisconnect(activeConnector.id)"
        @edit="
          formMode = 'edit';
          actionError = ''
        "
        @duplicate="openCopyForm(activeConnector)"
        @delete-custom="handleDelete(activeConnector.id)"
      />

      <template v-else>
        <div class="catalog-toolbar">
          <label class="search-wrap">
            <span class="icon-wrap" aria-hidden="true">
              <svg width="15" height="15" viewBox="0 0 16 16" fill="none">
                <circle cx="7.2" cy="7.2" r="4.8" stroke="currentColor" stroke-width="1.5" />
                <path
                  d="M11 11l3 3"
                  stroke="currentColor"
                  stroke-width="1.5"
                  stroke-linecap="round"
                />
              </svg>
            </span>
            <input
              v-model="search"
              type="search"
              :placeholder="t('connectors.searchPlaceholder')"
            />
          </label>
          <Button
            variant="secondary"
            size="md"
            :label="t('connectors.addCustom')"
            @click="openCreateForm"
          >
            <template #icon>
              <span class="icon-wrap" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M8 3v10M3 8h10"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                  />
                </svg>
              </span>
            </template>
          </Button>
        </div>

        <div v-if="importSummary" class="import-summary" role="status">
          <div class="import-summary-head">
            <span>
              {{
                t('connectors.importSummary', {
                  imported: importSummary.importedCount,
                  failed: importSummary.failedCount,
                })
              }}
            </span>
            <IconButton
              variant="ghost"
              size="sm"
              :label="t('connectors.close')"
              @click="importSummary = undefined"
            >
              <span class="icon-wrap" aria-hidden="true">
                <svg width="14" height="14" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M4 4l8 8M12 4l-8 8"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                  />
                </svg>
              </span>
            </IconButton>
          </div>
          <ul v-if="importSummary.failedCount > 0" class="import-failures">
            <li v-for="entry in importSummary.results.filter((r) => !r.ok)" :key="entry.name">
              <strong>{{ entry.name }}</strong>：{{ entry.error }}
            </li>
          </ul>
        </div>

        <div v-if="visibleCatalog.length > 0" class="connector-grid">
          <ConnectorCard
            v-for="connector in visibleCatalog"
            :key="connector.id"
            :connector="connector"
            :busy="busyId === connector.id"
            :unbound="isUnboundBotConnector(connector, usableBotIds)"
            @connect="onConnect(connector)"
            @manage="
              emit('select', connector.id);
              actionError = ''
            "
          />
        </div>

        <div v-else class="pane-state">
          {{ search ? t('connectors.noMatch') : t('connectors.empty') }}
        </div>
      </template>
    </div>

    <ConnectorModalShell
      :open="formMode === 'create' || (formMode === 'edit' && Boolean(activeConnector))"
      :title="
        formMode === 'edit'
          ? t('connectors.editTitle')
          : copySource
            ? t('connectors.copyTitle')
            : t('connectors.addTitle')
      "
      @close="closeForm"
    >
      <ConnectorCustomForm
        v-if="formMode === 'create' || (formMode === 'edit' && activeConnector)"
        :mode="formMode === 'edit' ? 'edit' : 'create'"
        :initial-connector="formMode === 'edit' ? activeConnector : undefined"
        :copy-from="formMode === 'create' ? copySource : undefined"
        :busy="
          busyId === '__create__' ||
          busyId === '__import__' ||
          (activeConnector ? busyId === activeConnector.id : false)
        "
        :error="actionError"
        @cancel="closeForm"
        @submit-create="handleCreate"
        @submit-import="handleImport"
        @submit-edit="handleEdit"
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

.connectors-detail-pane {
  flex: 1;
  min-width: 0;
  min-height: 0;
  display: flex;
  flex-direction: column;
  background: var(--agora-bg);
}

.pane-header {
  height: 54px;
  padding: 0 22px;
  border-bottom: 1px solid var(--agora-border);
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 12px;
  flex-shrink: 0;
}

.header-left {
  display: flex;
  align-items: center;
  gap: 8px;
  min-width: 0;
}

.pane-title {
  margin: 0;
  font-size: 15px;
  font-weight: 600;
}

.mobile-back-btn {
  display: none;
  align-items: center;
  justify-content: center;
  width: 32px;
  height: 32px;
  margin-left: -6px;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  cursor: pointer;
}

.connected-overview {
  display: inline-flex;
  align-items: center;
  gap: 8px;
  font-size: 12px;
  color: var(--agora-text-muted);
  white-space: nowrap;
}

.connected-logos {
  display: inline-flex;
  align-items: center;
}

.connected-logos img {
  width: 20px;
  height: 20px;
  border-radius: 6px;
  border: 2px solid var(--agora-bg);
  background: var(--agora-bg);
  object-fit: cover;
}

.connected-logos img + img {
  margin-left: -6px;
}

.pane-scroll {
  flex: 1;
  min-height: 0;
  overflow-y: auto;
  padding: 18px 22px 28px;
  max-width: 780px;
  width: 100%;
}

.catalog-toolbar {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 14px;
}

.search-wrap {
  flex: 1;
  min-width: 0;
  height: 38px;
  padding: 0 12px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  display: flex;
  align-items: center;
  gap: 8px;
  color: var(--agora-text-muted);
}

.search-wrap input {
  width: 100%;
  border: none;
  outline: none;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
}

.connector-grid {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 10px;
}

.connector-skeleton {
  height: 64px;
  border-radius: 10px;
  background: var(--agora-surface-subtle);
}

.import-summary {
  margin-bottom: 12px;
  padding: 9px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-surface-subtle);
  font-size: 12.5px;
}

.import-summary-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.import-failures {
  margin: 6px 0 0;
  padding-left: 16px;
  color: var(--astryx-color-text-error);
}

.pane-error {
  margin: 0 0 12px;
  padding: 9px 12px;
  border-radius: 8px;
  background: color-mix(in srgb, var(--astryx-color-text-error) 10%, transparent);
  color: var(--astryx-color-text-error);
  font-size: 12.5px;
}

.pane-state {
  min-height: 120px;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  gap: 10px;
  font-size: 13px;
  color: var(--agora-text-muted);
}

@media (max-width: 767px) {
  .mobile-back-btn {
    display: inline-flex;
  }

  .pane-header {
    padding: 0 14px;
  }

  .pane-scroll {
    padding: 14px 14px 24px;
  }

  .connector-grid {
    grid-template-columns: minmax(0, 1fr);
  }

  :deep(.manage-heading > :first-child) {
    display: none;
  }
}
</style>
