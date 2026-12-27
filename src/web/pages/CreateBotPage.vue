<script setup lang="ts">
import type { BotVisibility } from '../../core/db/types'
import { ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import BotAvatar from '../components/BotAvatar.vue'
import { useAgoraActions } from '../composables/useAgoraData'
import AppShell from '../layouts/AppShell.vue'

const router = useRouter()
const { t } = useI18n()
const { createBot } = useAgoraActions()

function generateCandidates(): string[] {
  const pool = [
    `agora-${Math.random().toString(36).slice(2, 7)}`,
    `pulse-${Math.random().toString(36).slice(2, 7)}`,
    `orbit-${Math.random().toString(36).slice(2, 7)}`,
    `scout-${Math.random().toString(36).slice(2, 7)}`,
    `drift-${Math.random().toString(36).slice(2, 7)}`,
    `prism-${Math.random().toString(36).slice(2, 7)}`,
  ]
  return pool
}

const candidates = ref<string[]>([
  'agora-nova-1',
  'agora-orbit-2',
  'agora-echo-3',
  'agora-mint-4',
  'agora-atlas-5',
  'agora-spark-6',
])
const selectedSeed = ref<string>(candidates.value[0] ?? 'agora-nova-1')
const name = ref('')
const handle = ref('')
const visibility = ref<BotVisibility>('private')
const errorMsg = ref('')
const submitting = ref(false)

function randomizeAvatars() {
  const next = generateCandidates()
  candidates.value = next
  selectedSeed.value = next[0] ?? 'agora-nova-1'
}

async function handleSubmit() {
  errorMsg.value = ''
  const trimmedName = name.value.trim()
  const normalizedHandle = handle.value.trim().toLowerCase().replace(/^@+/, '')

  if (!trimmedName) {
    errorMsg.value = t('createBot.errorNameRequired')
    return
  }
  if (!/^[a-z0-9][a-z0-9-]{1,31}$/.test(normalizedHandle)) {
    errorMsg.value = t('createBot.errorHandleInvalid')
    return
  }

  submitting.value = true
  try {
    const bot = await createBot({
      name: trimmedName,
      handle: normalizedHandle,
      avatarSeed: selectedSeed.value,
      visibility: visibility.value,
    })
    router.replace(`/bots/${bot.id}`)
  } catch (err) {
    errorMsg.value = err instanceof Error ? err.message : t('createBot.errorCreateFailed')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <AppShell>
    <div class="create-stage">
      <form class="create-card" @submit.prevent="handleSubmit">
        <header class="create-head">
          <h1>{{ t('createBot.title') }}</h1>
          <p>{{ t('createBot.subtitle') }}</p>
        </header>

        <section class="create-field">
          <div class="field-row-head">
            <label>{{ t('createBot.avatarLabel') }}</label>
            <button type="button" class="random-btn" @click="randomizeAvatars">
              {{ t('createBot.randomizeAvatars') }}
            </button>
          </div>

          <div class="avatar-grid">
            <button
              v-for="seed in candidates"
              :key="seed"
              type="button"
              class="avatar-option"
              :class="{ 'is-selected': selectedSeed === seed }"
              :aria-pressed="selectedSeed === seed"
              @click="selectedSeed = seed"
            >
              <BotAvatar :seed="seed" :size="44" />
            </button>
          </div>
        </section>

        <section class="create-field">
          <label for="bot-name">{{ t('createBot.nameLabel') }}</label>
          <input
            id="bot-name"
            v-model="name"
            type="text"
            maxlength="40"
            :placeholder="t('createBot.namePlaceholder')"
            autocomplete="off"
          />
        </section>

        <section class="create-field">
          <label for="bot-handle">{{ t('createBot.handleLabel') }}</label>
          <div class="handle-input-wrap">
            <span class="handle-at">@</span>
            <input
              id="bot-handle"
              v-model="handle"
              type="text"
              maxlength="32"
              :placeholder="t('createBot.handlePlaceholder')"
              autocomplete="off"
            />
          </div>
        </section>

        <section class="create-field">
          <label>{{ t('createBot.visibilityLabel') }}</label>
          <div class="visibility-grid">
            <button
              type="button"
              class="visibility-card"
              :class="{ 'is-selected': visibility === 'private' }"
              :aria-pressed="visibility === 'private'"
              @click="visibility = 'private'"
            >
              <div class="visibility-top">
                <strong>{{ t('createBot.privateTitle') }}</strong>
                <span class="visibility-dot" aria-hidden="true" />
              </div>
              <span class="visibility-desc">{{ t('createBot.privateDesc') }}</span>
            </button>
            <button
              type="button"
              class="visibility-card"
              :class="{ 'is-selected': visibility === 'public' }"
              :aria-pressed="visibility === 'public'"
              @click="visibility = 'public'"
            >
              <div class="visibility-top">
                <strong>{{ t('createBot.publicTitle') }}</strong>
                <span class="visibility-dot" aria-hidden="true" />
              </div>
              <span class="visibility-desc">{{ t('createBot.publicDesc') }}</span>
            </button>
          </div>
        </section>

        <p v-if="errorMsg" class="create-error" role="alert">{{ errorMsg }}</p>

        <div class="create-footer">
          <button type="submit" class="submit-btn" :disabled="submitting">
            {{ submitting ? t('createBot.submitting') : t('createBot.submit') }}
          </button>
        </div>
      </form>
    </div>
  </AppShell>
</template>

<style scoped>
.create-stage {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 32px;
  background: var(--agora-bg);
}

.create-card {
  width: 100%;
  max-width: 560px;
  display: flex;
  flex-direction: column;
  gap: 22px;
}

.create-head h1 {
  margin: 0 0 6px;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.create-head p {
  margin: 0;
  font-size: 14px;
  line-height: 1.5;
  color: var(--astryx-color-text-secondary);
}

.create-field {
  display: flex;
  flex-direction: column;
  gap: 8px;
}

.create-field label {
  font-size: 13px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.field-row-head {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.random-btn {
  height: 30px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 12.5px;
  font-weight: 500;
  padding: 0 12px;
  cursor: pointer;
  white-space: nowrap;
}

.random-btn:hover {
  background: var(--agora-overlay-hover);
}

.avatar-grid {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 12px;
}

.avatar-option {
  border: 2px solid transparent;
  border-radius: 9999px;
  background: transparent;
  padding: 3px;
  display: grid;
  place-items: center;
  cursor: pointer;
  transition:
    border-color 125ms ease,
    transform 125ms ease;
}

.avatar-option:hover {
  transform: translateY(-1px);
}

.avatar-option.is-selected {
  border-color: var(--astryx-color-accent);
}

.create-field input,
.handle-input-wrap {
  height: 40px;
  border-radius: var(--astryx-radius-element);
  border: none;
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 14px;
}

.create-field > input {
  padding: 0 12px;
  outline: none;
}

.create-field > input:focus,
.handle-input-wrap:focus-within {
  border-color: var(--astryx-color-accent);
}

.handle-input-wrap {
  display: flex;
  align-items: center;
  padding: 0 12px;
  gap: 4px;
}

.handle-at {
  color: var(--astryx-color-text-secondary);
  font-family: var(--agora-font-mono);
}

.handle-input-wrap input {
  flex: 1;
  border: none;
  outline: none;
  height: 100%;
  background: transparent;
  font-family: var(--agora-font-mono);
  font-size: 14px;
}

.visibility-grid {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 10px;
}

.visibility-card {
  border: none;
  border-radius: var(--astryx-radius-container);
  background: var(--agora-surface-subtle);
  color: inherit;
  padding: 14px 15px;
  text-align: left;
  display: flex;
  flex-direction: column;
  gap: 6px;
  cursor: pointer;
  font: inherit;
  transition:
    background-color 140ms ease,
    box-shadow 140ms ease;
}

.visibility-card:hover {
  background: var(--agora-overlay-hover);
}

.visibility-card:focus-visible {
  outline: 2px solid var(--astryx-color-accent);
  outline-offset: 2px;
}

.visibility-top {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 8px;
}

.visibility-card strong {
  font-size: 13.5px;
  font-weight: 600;
}

.visibility-dot {
  width: 16px;
  height: 16px;
  border-radius: 9999px;
  background: var(--agora-bg);
  box-shadow: inset 0 0 0 1.5px var(--agora-border);
  flex-shrink: 0;
  transition:
    background-color 140ms ease,
    box-shadow 140ms ease;
}

.visibility-desc {
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  line-height: 1.45;
}

.visibility-card.is-selected {
  background: var(--agora-overlay-hover);
  box-shadow: var(--astryx-shadow-low);
}

.visibility-card.is-selected .visibility-dot {
  background: var(--astryx-color-on-accent);
  box-shadow: inset 0 0 0 5px var(--astryx-color-accent);
}

.create-error {
  margin: 0;
  font-size: 13px;
  color: var(--astryx-color-text-error);
}

.create-footer {
  display: flex;
  align-items: center;
  justify-content: flex-end;
  gap: 12px;
  padding-top: 4px;
}

.submit-btn {
  height: 36px;
  padding: 0 16px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}

.submit-btn:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}

@media (max-width: 640px) {
  .create-stage {
    padding: 20px 16px 88px;
    align-items: start;
  }

  .avatar-grid {
    display: grid;
    grid-template-columns: repeat(3, minmax(0, 1fr));
    justify-items: center;
    gap: 12px;
  }

  .visibility-grid {
    grid-template-columns: 1fr;
  }

  .create-footer {
    flex-direction: column;
    align-items: stretch;
  }

  .submit-btn {
    height: 42px;
  }
}
</style>
