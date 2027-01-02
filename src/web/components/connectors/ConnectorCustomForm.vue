<script setup lang="ts">
import { Button, SegmentedControl, SegmentedControlItem } from '@astryx-vue/core'
import { computed, reactive, ref, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  ConnectorView,
  CreateCustomConnectorInput,
  CustomConnectorAuthType,
  CustomConnectorScope,
  ImportCustomConnectorsInput,
  UpdateCustomConnectorInput,
} from '../../../core/connectors/types'
import { isSecretHeader, stripSecretHeadersForDuplicate } from '../../utils/connectorHeaderPresets'
import { isCustomAuthType, previewMcpServersJson } from '../../utils/connectors'
import ConnectorHeadersEditor, { type EditableHeaderRow } from './ConnectorHeadersEditor.vue'
import ConnectorImportFromBots from './ConnectorImportFromBots.vue'
import ConnectorJsonImportField from './ConnectorJsonImportField.vue'
import ConnectorScopePicker from './ConnectorScopePicker.vue'

const props = withDefaults(
  defineProps<{
    mode: 'create' | 'edit'
    initialConnector?: ConnectorView
    copyFrom?: ConnectorView
    defaultBotId?: string
    defaultBotOwned?: boolean
    busy?: boolean
    error?: string
  }>(),
  {
    busy: false,
    defaultBotOwned: false,
  },
)

const emit = defineEmits<{
  cancel: []
  submitCreate: [input: CreateCustomConnectorInput]
  submitImport: [input: ImportCustomConnectorsInput]
  submitEnable: [connectorIds: string[]]
  submitEdit: [connectorId: string, input: UpdateCustomConnectorInput]
}>()

const { t } = useI18n()

let nextRowId = 1
const entryMode = shallowRef<'json' | 'manual' | 'bots'>('json')
const jsonText = shallowRef('')
const name = shallowRef('')
const serverUrl = shallowRef('')
const description = shallowRef('')
const authType = shallowRef<CustomConnectorAuthType>('none')
const clientName = shallowRef('Agora')
const oauthScope = shallowRef('')
const headerRows = ref<EditableHeaderRow[]>([])
const scopeChoice = shallowRef<'global' | 'bots'>('global')
const sharedWithUsers = shallowRef(false)
const sharedTouched = shallowRef(false)
const localError = shallowRef('')
const showOptionalHeaders = shallowRef(false)

function addHeaderRow() {
  headerRows.value.push(reactive({ id: nextRowId++, name: '', value: '' }))
}

function removeHeaderRow(id: number) {
  headerRows.value = headerRows.value.filter((row) => row.id !== id)
}

function resetFromProps() {
  localError.value = ''
  const source = props.mode === 'edit' ? props.initialConnector : props.copyFrom
  if (source) {
    entryMode.value = 'manual'
    name.value =
      props.mode === 'edit' ? source.name : t('connectors.copyName', { name: source.name })
    serverUrl.value = source.serverUrl || ''
    description.value = source.description || ''
    authType.value = isCustomAuthType(source.authType) ? source.authType : 'none'
    clientName.value = source.clientName || 'Agora'
    oauthScope.value = source.oauthScope || ''
    const isCopy = props.mode === 'create' && Boolean(props.copyFrom)
    const rawHeaders = isCopy
      ? stripSecretHeadersForDuplicate(source.headers)
      : (source.headers ?? [])
    headerRows.value = rawHeaders.map((h) =>
      reactive({
        id: nextRowId++,
        name: h.name,
        value: h.value,
        ...(isCopy && isSecretHeader(h.name) ? { secretCleared: true } : {}),
      }),
    )
    if (authType.value === 'headers' && headerRows.value.length === 0) addHeaderRow()
    showOptionalHeaders.value = authType.value !== 'headers' && headerRows.value.length > 0
    scopeChoice.value = source.scope === 'global' ? 'global' : 'bots'
    sharedWithUsers.value = source.scope === 'bot_shared'
    sharedTouched.value = props.mode === 'create'
    return
  }

  entryMode.value = 'json'
  jsonText.value = ''
  name.value = ''
  serverUrl.value = ''
  description.value = ''
  authType.value = 'none'
  clientName.value = 'Agora'
  oauthScope.value = ''
  headerRows.value = []
  showOptionalHeaders.value = false
  scopeChoice.value = props.defaultBotId ? 'bots' : 'global'
  sharedTouched.value = false
  sharedWithUsers.value = false
}

const jsonPreview = computed(() => previewMcpServersJson(jsonText.value))
const copyBots = computed(() =>
  props.copyFrom && props.copyFrom.scope !== 'global' ? (props.copyFrom.bots ?? []) : [],
)

const canShareWithBotUsers = computed(() => {
  if (scopeChoice.value !== 'bots') return false
  const hasOwnerTarget =
    Boolean(props.defaultBotId && props.defaultBotOwned) ||
    Boolean(props.mode === 'edit' && props.initialConnector?.scope === 'bot_shared') ||
    props.copyFrom?.scope === 'bot_shared'
  if (!hasOwnerTarget) return false
  if (props.mode === 'create' && entryMode.value === 'json') {
    return jsonPreview.value.entries.every((e) => e.authType !== 'mcp-oauth')
  }
  return authType.value !== 'mcp-oauth'
})

watch(authType, (next) => {
  if (next === 'headers' && headerRows.value.length === 0) addHeaderRow()
  if (next === 'mcp-oauth') sharedWithUsers.value = false
})

watch(canShareWithBotUsers, (allowed) => {
  if (!allowed) sharedWithUsers.value = false
  else if (props.mode === 'create' && !sharedTouched.value) sharedWithUsers.value = true
})

watch(
  () => [props.mode, props.initialConnector?.id, props.copyFrom?.id, props.defaultBotId] as const,
  () => {
    resetFromProps()
    if (props.mode === 'create' && !props.copyFrom && canShareWithBotUsers.value) {
      sharedWithUsers.value = true
    }
  },
  { immediate: true },
)

const resolvedScope = computed<CustomConnectorScope>(() => {
  if (scopeChoice.value === 'global') return 'global'
  return sharedWithUsers.value && canShareWithBotUsers.value ? 'bot_shared' : 'bots'
})

const headersVisible = computed(() => authType.value === 'headers' || showOptionalHeaders.value)
const displayError = computed(() => localError.value || props.error || '')

function toggleOptionalHeaders() {
  showOptionalHeaders.value = !showOptionalHeaders.value
  if (showOptionalHeaders.value && headerRows.value.length === 0) addHeaderRow()
}

function handleSubmit() {
  localError.value = ''
  if (entryMode.value === 'bots') return

  const botIds =
    scopeChoice.value === 'bots'
      ? [
          ...new Set([
            ...copyBots.value.map((b) => b.id),
            ...(props.defaultBotId ? [props.defaultBotId] : []),
          ]),
        ]
      : []
  const targetBotIds = botIds.length > 0 ? botIds : undefined

  if (props.mode === 'create' && entryMode.value === 'json') {
    if (!jsonText.value.trim()) {
      localError.value = t('connectors.jsonRequired')
      return
    }
    if (jsonPreview.value.error) {
      localError.value = t(`connectors.jsonErrors.${jsonPreview.value.error}`)
      return
    }
    const bad = jsonPreview.value.entries.find((e) => e.error)
    if (bad) {
      localError.value = `${bad.name}: ${t(`connectors.jsonErrors.${bad.error}`)}`
      return
    }
    emit('submitImport', {
      json: jsonText.value,
      scope: resolvedScope.value,
      ...(targetBotIds ? { botIds: targetBotIds } : {}),
    })
    return
  }

  if (!name.value.trim()) {
    localError.value = t('connectors.nameRequired')
    return
  }
  if (!serverUrl.value.trim()) {
    localError.value = t('connectors.urlRequired')
    return
  }

  const headers: Record<string, string> = {}
  if (headersVisible.value) {
    for (const row of headerRows.value) {
      const k = row.name.trim()
      const v = row.value.trim()
      if (!k && !v) continue
      if (!k || !v) {
        localError.value = t('connectors.headerIncomplete')
        return
      }
      headers[k] = v
    }
    if (authType.value === 'headers' && Object.keys(headers).length === 0) {
      localError.value = t('connectors.headersRequired')
      return
    }
  }

  const effectiveAuth: CustomConnectorAuthType =
    authType.value === 'none' && Object.keys(headers).length > 0 ? 'headers' : authType.value

  if (props.mode === 'edit' && props.initialConnector) {
    emit('submitEdit', props.initialConnector.id, {
      name: name.value.trim(),
      description: description.value.trim(),
      serverUrl: serverUrl.value.trim(),
      authType: effectiveAuth,
      headers,
      scope: resolvedScope.value,
      ...(effectiveAuth === 'mcp-oauth'
        ? { clientName: clientName.value.trim() || 'Agora', oauthScope: oauthScope.value.trim() }
        : {}),
    })
    return
  }

  emit('submitCreate', {
    name: name.value.trim(),
    description: description.value.trim() || undefined,
    serverUrl: serverUrl.value.trim(),
    authType: effectiveAuth,
    ...(Object.keys(headers).length > 0 ? { headers } : {}),
    scope: resolvedScope.value,
    ...(targetBotIds ? { botIds: targetBotIds } : {}),
    ...(effectiveAuth === 'mcp-oauth'
      ? {
          clientName: clientName.value.trim() || 'Agora',
          oauthScope: oauthScope.value.trim() || undefined,
        }
      : {}),
  })
}
</script>

<template>
  <div class="custom-form">
    <SegmentedControl
      v-if="mode === 'create' && !copyFrom"
      :model-value="entryMode"
      :label="t('connectors.addTitle')"
      size="sm"
      @update:model-value="
        entryMode = $event as 'json' | 'manual' | 'bots';
        localError = ''
      "
    >
      <SegmentedControlItem value="json" :label="t('connectors.tabJson')" />
      <SegmentedControlItem value="manual" :label="t('connectors.tabManual')" />
      <SegmentedControlItem value="bots" :label="t('connectors.tabBots')" />
    </SegmentedControl>

    <ConnectorImportFromBots
      v-if="mode === 'create' && entryMode === 'bots'"
      :default-bot-id="defaultBotId"
      :busy="busy"
      :error="error"
      @cancel="emit('cancel')"
      @submit-import="emit('submitImport', $event)"
      @enable-existing="emit('submitEnable', $event)"
    />

    <form v-else class="form-body" @submit.prevent="handleSubmit">
      <ConnectorJsonImportField
        v-if="mode === 'create' && entryMode === 'json'"
        v-model="jsonText"
        :preview="jsonPreview"
      />

      <template v-else>
        <label class="field">
          <span class="field-label">{{ t('connectors.nameLabel') }}</span>
          <input
            v-model="name"
            type="text"
            class="field-input"
            :placeholder="t('connectors.namePlaceholder')"
          />
        </label>

        <label class="field">
          <span class="field-label">{{ t('connectors.urlLabel') }}</span>
          <input
            v-model="serverUrl"
            type="url"
            class="field-input is-mono"
            spellcheck="false"
            :placeholder="t('connectors.urlPlaceholder')"
          />
        </label>

        <label class="field">
          <span class="field-label">{{ t('connectors.descLabel') }}</span>
          <input
            v-model="description"
            type="text"
            class="field-input"
            :placeholder="t('connectors.descPlaceholder')"
          />
        </label>

        <div class="field">
          <span class="field-label">{{ t('connectors.authLabel') }}</span>
          <SegmentedControl
            :model-value="authType"
            :label="t('connectors.authLabel')"
            size="sm"
            @update:model-value="authType = $event as CustomConnectorAuthType"
          >
            <SegmentedControlItem value="none" :label="t('connectors.authNone')" />
            <SegmentedControlItem value="headers" :label="t('connectors.authHeaders')" />
            <SegmentedControlItem value="mcp-oauth" :label="t('connectors.authOAuth')" />
          </SegmentedControl>
        </div>

        <template v-if="authType === 'mcp-oauth'">
          <label class="field">
            <span class="field-label">{{ t('connectors.oauthScopeLabel') }}</span>
            <input
              v-model="oauthScope"
              type="text"
              class="field-input is-mono"
              :placeholder="t('connectors.oauthScopePlaceholder')"
            />
          </label>
        </template>

        <template v-if="authType === 'headers'">
          <ConnectorHeadersEditor
            :rows="headerRows"
            :require-at-least-one="true"
            @add="addHeaderRow"
            @remove="removeHeaderRow"
          />
        </template>
        <div v-else class="optional-headers-section">
          <Button
            variant="ghost"
            size="sm"
            class="optional-headers-toggle"
            :label="t('connectors.headersTitle')"
            :aria-expanded="showOptionalHeaders"
            @click="toggleOptionalHeaders"
          >
            <template #icon>
              <span
                class="icon-wrap chevron-wrap"
                :class="{ 'is-open': showOptionalHeaders }"
                aria-hidden="true"
              >
                <svg width="12" height="12" viewBox="0 0 16 16" fill="none">
                  <path
                    d="M6 3.5L10.5 8 6 12.5"
                    stroke="currentColor"
                    stroke-width="1.6"
                    stroke-linecap="round"
                    stroke-linejoin="round"
                  />
                </svg>
              </span>
            </template>
          </Button>
          <div class="disclosure-panel" :class="{ 'is-open': showOptionalHeaders }">
            <div class="disclosure-inner" :inert="!showOptionalHeaders || undefined">
              <ConnectorHeadersEditor
                :rows="headerRows"
                :require-at-least-one="false"
                @add="addHeaderRow"
                @remove="removeHeaderRow"
              />
            </div>
          </div>
        </div>
      </template>

      <ConnectorScopePicker
        :scope-choice="scopeChoice"
        :shared-with-users="sharedWithUsers"
        :can-share-with-users="canShareWithBotUsers"
        :bot-bound="Boolean(defaultBotId)"
        @update:scope-choice="scopeChoice = $event"
        @update:shared-with-users="
          sharedTouched = true;
          sharedWithUsers = $event
        "
      />

      <p v-if="displayError" class="form-error" role="alert">{{ displayError }}</p>

      <div class="form-actions">
        <Button
          variant="secondary"
          size="sm"
          :is-disabled="busy"
          :label="t('connectors.cancel')"
          @click="emit('cancel')"
        />
        <Button
          type="submit"
          variant="primary"
          size="sm"
          :is-loading="busy"
          :label="
            mode === 'edit'
              ? t('connectors.saveChanges')
              : entryMode === 'json'
                ? t('connectors.importAndConnect')
                : authType === 'mcp-oauth'
                  ? t('connectors.saveAndAuthorize')
                  : t('connectors.saveAndConnect')
          "
        />
      </div>
    </form>
  </div>
</template>

<style scoped>
.custom-form,
.form-body {
  display: flex;
  flex-direction: column;
  gap: 13px;
}

.field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.field-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
}

.field-input {
  width: 100%;
  padding: 8px 11px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
}

.field-input.is-mono {
  font-family: var(--agora-font-mono);
  font-size: 12px;
}

.form-error {
  margin: 0;
  font-size: 12px;
  color: var(--astryx-color-text-error);
}

.optional-headers-section {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.optional-headers-toggle {
  align-self: flex-start;
  margin-top: 4px;
  margin-left: -8px;
  color: var(--agora-text-muted);
}

.optional-headers-toggle:hover {
  color: var(--astryx-color-text-primary);
}

.icon-wrap {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  line-height: 0;
}

.icon-wrap svg {
  display: block;
}

.chevron-wrap {
  transition: transform 125ms cubic-bezier(0.24, 1, 0.4, 1);
}

.chevron-wrap.is-open {
  transform: rotate(90deg);
}

.disclosure-panel {
  display: grid;
  grid-template-rows: 0fr;
  transition: grid-template-rows 150ms cubic-bezier(0.24, 1, 0.4, 1);
}

.disclosure-panel.is-open {
  grid-template-rows: 1fr;
}

.disclosure-inner {
  min-height: 0;
  overflow: hidden;
}

.disclosure-panel.is-open .disclosure-inner {
  overflow: visible;
}

@media (prefers-reduced-motion: reduce) {
  .chevron-wrap,
  .disclosure-panel {
    transition: none;
  }
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--agora-border);
}
</style>
