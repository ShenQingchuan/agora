<script setup lang="ts">
import { useQuery } from '@pinia/colada'
import { computed, reactive, shallowRef, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import type {
  ImportableConnector,
  ImportCustomConnectorsInput,
} from '../../../core/connectors/types'
import { importableConnectorsQuery } from '../../composables/useConnectors'
import {
  buildImportJson,
  canReusePrevious,
  hasMissingSecrets,
  secretHeaderNames,
  type SecretDrafts,
} from '../../utils/connectors'
import ConnectorScopePicker from './ConnectorScopePicker.vue'

const props = withDefaults(
  defineProps<{
    defaultBotId?: string
    busy?: boolean
    error?: string
  }>(),
  {
    busy: false,
  },
)

const emit = defineEmits<{
  cancel: []
  submitImport: [input: ImportCustomConnectorsInput]
  enableExisting: [connectorIds: string[]]
}>()

const { t } = useI18n()
const importableQuery = useQuery(() => importableConnectorsQuery(props.defaultBotId))

const search = shallowRef('')
const selectedBotId = shallowRef('')
const picked = reactive(new Set<string>())
const step = shallowRef<'pick' | 'fill'>('pick')
const drafts = reactive<SecretDrafts>({})
const sameAsPrevious = reactive(new Set<string>())
const scopeChoice = shallowRef<'global' | 'bots'>(props.defaultBotId ? 'bots' : 'global')
const localError = shallowRef('')

const botOptions = computed(() => importableQuery.data.value ?? [])
const matchedBots = computed(() => {
  const kw = search.value.trim().toLocaleLowerCase()
  return kw
    ? botOptions.value.filter((b) => b.botName.toLocaleLowerCase().includes(kw))
    : botOptions.value
})
const selectedBot = computed(() => botOptions.value.find((b) => b.botId === selectedBotId.value))
const pickedOwn = computed(() =>
  (selectedBot.value?.connectors ?? []).filter((c) => c.own && picked.has(c.id)),
)
const pickedShared = computed<ImportableConnector[]>(() =>
  (selectedBot.value?.connectors ?? []).filter((c) => !c.own && picked.has(c.id)),
)
const needsSecrets = computed(() => pickedShared.value.some((c) => secretHeaderNames(c).length > 0))
const displayError = computed(() => localError.value || props.error || '')

watch(selectedBotId, () => {
  picked.clear()
  step.value = 'pick'
  localError.value = ''
})

function togglePicked(connector: ImportableConnector) {
  if (connector.alreadyAdded) return
  if (picked.has(connector.id)) picked.delete(connector.id)
  else picked.add(connector.id)
}

function draftFor(connectorId: string) {
  drafts[connectorId] ??= {}
  return drafts[connectorId]
}

function toggleSame(connectorId: string, checked: boolean) {
  if (checked) sameAsPrevious.add(connectorId)
  else sameAsPrevious.delete(connectorId)
}

function isReusing(index: number) {
  const c = pickedShared.value[index]!
  return sameAsPrevious.has(c.id) && canReusePrevious(pickedShared.value, index)
}

function submit(withSecrets: boolean) {
  localError.value = ''
  if (withSecrets && hasMissingSecrets(pickedShared.value, drafts, sameAsPrevious)) {
    localError.value = t('connectors.importBotsSecretsMissing')
    return
  }
  if (pickedOwn.value.length > 0) {
    emit(
      'enableExisting',
      pickedOwn.value.map((c) => c.id),
    )
  }
  if (pickedShared.value.length === 0) return
  emit('submitImport', {
    json: buildImportJson(pickedShared.value, drafts, sameAsPrevious, withSecrets),
    scope: scopeChoice.value,
    ...(scopeChoice.value === 'bots' && props.defaultBotId ? { botIds: [props.defaultBotId] } : {}),
  })
}

function handleNext() {
  if (needsSecrets.value) step.value = 'fill'
  else submit(true)
}
</script>

<template>
  <div class="import-bots">
    <template v-if="step === 'pick'">
      <div v-if="selectedBot" class="bot-chosen">
        <span class="bot-chosen-name">{{ selectedBot.botName }}</span>
        <span v-if="selectedBot.mine" class="mini-pill">{{ t('connectors.mineTag') }}</span>
        <button type="button" class="clear-btn" @click="selectedBotId = ''">
          {{ t('connectors.changeSourceBot') }}
        </button>
      </div>

      <template v-else>
        <input
          v-model="search"
          type="search"
          class="bot-search-input"
          :placeholder="t('connectors.importBotsSearch')"
        />
        <p
          v-if="importableQuery.asyncStatus.value === 'loading' && !importableQuery.data.value"
          class="import-empty"
        >
          {{ t('connectors.loading') }}
        </p>
        <p v-else-if="botOptions.length === 0" class="import-empty">
          {{ t('connectors.importBotsEmpty') }}
        </p>
        <p v-else-if="matchedBots.length === 0" class="import-empty">
          {{ t('connectors.noMatch') }}
        </p>
        <div v-else class="bot-results">
          <button
            v-for="bot in matchedBots"
            :key="bot.botId"
            type="button"
            class="bot-result-row"
            @click="selectedBotId = bot.botId"
          >
            <span class="bot-result-name">{{ bot.botName }}</span>
            <span class="bot-result-meta">
              <span v-if="bot.mine" class="mini-pill">{{ t('connectors.mineTag') }}</span>
              <span>{{ t('connectors.importBotsCount', { count: bot.connectors.length }) }}</span>
            </span>
          </button>
        </div>
      </template>

      <div v-if="selectedBot" class="connector-picks">
        <label
          v-for="conn in selectedBot.connectors"
          :key="conn.id"
          class="pick-row"
          :class="{ 'is-disabled': conn.alreadyAdded }"
        >
          <input
            type="checkbox"
            :checked="conn.alreadyAdded || picked.has(conn.id)"
            :disabled="conn.alreadyAdded"
            @change="togglePicked(conn)"
          />
          <span class="pick-copy">
            <span class="pick-title">
              {{ conn.name }}
              <span v-if="conn.alreadyAdded" class="mini-pill">{{
                t('connectors.alreadyAdded')
              }}</span>
              <span v-else-if="conn.own?.shared" class="mini-pill">{{
                t('connectors.sharedTag')
              }}</span>
            </span>
            <span class="pick-url">{{ conn.serverUrl }}</span>
          </span>
        </label>
      </div>

      <ConnectorScopePicker
        v-if="selectedBot && pickedShared.length > 0"
        :scope-choice="scopeChoice"
        :shared-with-users="false"
        :can-share-with-users="false"
        :bot-bound="Boolean(defaultBotId)"
        @update:scope-choice="scopeChoice = $event"
      />
    </template>

    <template v-else>
      <p class="fill-hint">{{ t('connectors.importBotsFillHint') }}</p>
      <div v-for="(conn, idx) in pickedShared" :key="conn.id" class="secret-card">
        <div class="secret-head">
          <strong>{{ conn.name }}</strong>
          <label v-if="canReusePrevious(pickedShared, idx)" class="same-toggle">
            <input
              type="checkbox"
              :checked="sameAsPrevious.has(conn.id)"
              @change="toggleSame(conn.id, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ t('connectors.sameAsPrevious') }}</span>
          </label>
        </div>
        <div v-if="!isReusing(idx)" class="secret-fields">
          <label v-for="hName in secretHeaderNames(conn)" :key="hName" class="secret-field">
            <span>{{ hName }}</span>
            <input
              v-model="draftFor(conn.id)[hName]"
              type="password"
              autocomplete="off"
              class="bot-search-input"
              :placeholder="t('connectors.headerValuePlaceholder')"
            />
          </label>
        </div>
      </div>
    </template>

    <p v-if="displayError" class="import-error" role="alert">{{ displayError }}</p>

    <div class="import-actions">
      <button
        v-if="step === 'fill'"
        type="button"
        class="form-btn"
        :disabled="busy"
        @click="step = 'pick'"
      >
        {{ t('connectors.back') }}
      </button>
      <button v-else type="button" class="form-btn" :disabled="busy" @click="emit('cancel')">
        {{ t('connectors.cancel') }}
      </button>

      <template v-if="step === 'pick'">
        <button
          type="button"
          class="form-btn is-primary"
          :disabled="busy || picked.size === 0"
          @click="handleNext"
        >
          {{ needsSecrets ? t('connectors.nextStep') : t('connectors.importConfirm') }}
        </button>
      </template>
      <template v-else>
        <button type="button" class="form-btn" :disabled="busy" @click="submit(false)">
          {{ t('connectors.fillLater') }}
        </button>
        <button type="button" class="form-btn is-primary" :disabled="busy" @click="submit(true)">
          {{ t('connectors.saveAndConnect') }}
        </button>
      </template>
    </div>
  </div>
</template>

<style scoped>
.import-bots {
  display: flex;
  flex-direction: column;
  gap: 12px;
}

.bot-search-input {
  width: 100%;
  height: 36px;
  padding: 0 11px;
  border: 1px solid var(--agora-border);
  border-radius: 8px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
}

.bot-chosen {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 9px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-surface-subtle);
}

.bot-chosen-name {
  font-size: 13.5px;
  font-weight: 600;
}

.clear-btn {
  margin-left: auto;
  border: none;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 12px;
  cursor: pointer;
}

.clear-btn:hover {
  color: var(--astryx-color-text-primary);
}

.bot-results,
.connector-picks {
  display: flex;
  flex-direction: column;
  gap: 6px;
  max-height: 220px;
  overflow-y: auto;
}

.bot-result-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 10px;
  padding: 9px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.bot-result-row:hover {
  background: var(--agora-overlay-hover);
}

.bot-result-name {
  font-size: 13px;
  font-weight: 500;
}

.bot-result-meta {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  color: var(--agora-text-muted);
}

.pick-row {
  display: flex;
  align-items: flex-start;
  gap: 9px;
  padding: 9px 11px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-bg);
  cursor: pointer;
}

.pick-row.is-disabled {
  opacity: 0.6;
  cursor: default;
}

.pick-copy {
  display: flex;
  flex-direction: column;
  gap: 2px;
  min-width: 0;
}

.pick-title {
  display: inline-flex;
  align-items: center;
  gap: 6px;
  font-size: 13px;
  font-weight: 500;
}

.pick-url {
  font-family: var(--agora-font-mono);
  font-size: 11px;
  color: var(--agora-text-muted);
  word-break: break-all;
}

.mini-pill {
  padding: 1px 6px;
  border-radius: 9999px;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-secondary);
  font-size: 10.5px;
  font-weight: 500;
}

.fill-hint,
.import-empty {
  margin: 0;
  font-size: 12.5px;
  color: var(--agora-text-muted);
  text-align: center;
  padding: 12px 0;
}

.fill-hint {
  text-align: left;
  padding: 0;
}

.secret-card {
  padding: 10px 12px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-surface-subtle);
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.secret-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 13px;
}

.same-toggle {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.secret-fields {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.secret-field {
  display: flex;
  flex-direction: column;
  gap: 4px;
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.import-error {
  margin: 0;
  font-size: 12px;
  color: var(--astryx-color-text-error);
}

.import-actions {
  display: flex;
  justify-content: flex-end;
  gap: 8px;
  padding-top: 8px;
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
