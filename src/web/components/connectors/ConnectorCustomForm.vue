<script setup lang="ts">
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
    headerRows.value = (source.headers ?? []).map((h) =>
      reactive({ id: nextRowId++, name: h.name, value: h.value }),
    )
    if (authType.value === 'headers' && headerRows.value.length === 0) addHeaderRow()
    showOptionalHeaders.value = authType.value === 'mcp-oauth' && headerRows.value.length > 0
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

function enableOptionalHeaders() {
  showOptionalHeaders.value = true
  if (headerRows.value.length === 0) addHeaderRow()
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
    <div v-if="mode === 'create' && !copyFrom" class="seg-tabs" role="tablist">
      <button
        type="button"
        role="tab"
        :aria-selected="entryMode === 'json'"
        :class="{ active: entryMode === 'json' }"
        @click="
          entryMode = 'json';
          localError = ''
        "
      >
        {{ t('connectors.tabJson') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="entryMode === 'manual'"
        :class="{ active: entryMode === 'manual' }"
        @click="
          entryMode = 'manual';
          localError = ''
        "
      >
        {{ t('connectors.tabManual') }}
      </button>
      <button
        type="button"
        role="tab"
        :aria-selected="entryMode === 'bots'"
        :class="{ active: entryMode === 'bots' }"
        @click="
          entryMode = 'bots';
          localError = ''
        "
      >
        {{ t('connectors.tabBots') }}
      </button>
    </div>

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
          <div class="seg-tabs">
            <button
              type="button"
              :class="{ active: authType === 'none' }"
              @click="authType = 'none'"
            >
              {{ t('connectors.authNone') }}
            </button>
            <button
              type="button"
              :class="{ active: authType === 'headers' }"
              @click="authType = 'headers'"
            >
              {{ t('connectors.authHeaders') }}
            </button>
            <button
              type="button"
              :class="{ active: authType === 'mcp-oauth' }"
              @click="authType = 'mcp-oauth'"
            >
              {{ t('connectors.authOAuth') }}
            </button>
          </div>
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

        <ConnectorHeadersEditor
          v-if="headersVisible"
          :rows="headerRows"
          :require-at-least-one="authType === 'headers'"
          @add="addHeaderRow"
          @remove="removeHeaderRow"
        />
        <button v-else type="button" class="optional-headers-btn" @click="enableOptionalHeaders">
          {{ t('connectors.addOptionalHeaders') }}
        </button>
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
        <button type="button" class="form-btn" :disabled="busy" @click="emit('cancel')">
          {{ t('connectors.cancel') }}
        </button>
        <button type="submit" class="form-btn is-primary" :disabled="busy">
          {{
            mode === 'edit'
              ? t('connectors.saveChanges')
              : entryMode === 'json'
                ? t('connectors.importAndConnect')
                : authType === 'mcp-oauth'
                  ? t('connectors.saveAndAuthorize')
                  : t('connectors.saveAndConnect')
          }}
        </button>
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

.seg-tabs {
  display: inline-flex;
  align-items: center;
  width: fit-content;
  padding: 2px;
  border-radius: 9px;
  background: var(--agora-surface-subtle);
  border: 1px solid var(--agora-border);
}

.seg-tabs button {
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  font-weight: 500;
  padding: 5px 11px;
  border-radius: 7px;
  cursor: pointer;
}

.seg-tabs button.active {
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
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

.optional-headers-btn {
  align-self: flex-start;
  border: none;
  background: transparent;
  padding: 2px 0;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.optional-headers-btn:hover {
  color: var(--astryx-color-text-primary);
}

.form-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 10px;
  border-top: 1px solid var(--agora-border);
}

.form-btn {
  height: 34px;
  padding: 0 14px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: transparent;
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
}

.form-btn:hover:not(:disabled) {
  background: var(--agora-neutral);
}

.form-btn.is-primary {
  border-color: transparent;
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.form-btn:disabled {
  opacity: 0.5;
  cursor: not-allowed;
}
</style>
