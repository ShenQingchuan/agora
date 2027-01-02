<script setup lang="ts">
import { computed, ref } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import AgoraLogo from '../components/AgoraLogo.vue'
import { authClient, markSessionSignedIn } from '../composables/useAuth'
import { useLocale } from '../i18n'

const router = useRouter()
const { t } = useI18n()
const { toggleLocale } = useLocale()

const mode = ref<'signin' | 'signup'>('signin')
const name = ref('')
const email = ref('')
const password = ref('')
const errorState = ref<{ key?: string; raw?: string } | null>(null)
const errorMsg = computed(() => {
  if (!errorState.value) return ''
  if (errorState.value.key) return t(errorState.value.key)
  return errorState.value.raw ?? ''
})
const submitting = ref(false)

async function handleSubmit() {
  errorState.value = null
  const cleanEmail = email.value.trim()
  if (!cleanEmail || !password.value) {
    errorState.value = { key: 'auth.errorRequired' }
    return
  }

  submitting.value = true
  try {
    if (mode.value === 'signup') {
      const displayName = name.value.trim() || cleanEmail.split('@')[0] || 'Agora User'
      const res = await authClient.signUp.email({
        email: cleanEmail,
        password: password.value,
        name: displayName,
      })
      if (res.error) {
        errorState.value = res.error.message
          ? { raw: res.error.message }
          : { key: 'auth.errorSignUp' }
        return
      }
    } else {
      const res = await authClient.signIn.email({
        email: cleanEmail,
        password: password.value,
      })
      if (res.error) {
        errorState.value = res.error.message
          ? { raw: res.error.message }
          : { key: 'auth.errorSignIn' }
        return
      }
    }
    markSessionSignedIn()
    router.replace('/')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="auth-stage">
    <button
      type="button"
      class="auth-lang-toggle"
      :title="t('nav.languageToggleTitle')"
      :aria-label="t('nav.languageToggleTitle')"
      @click="toggleLocale"
    >
      {{ t('nav.languageToggle') }}
    </button>

    <form class="auth-card" @submit.prevent="handleSubmit">
      <div class="auth-brand">
        <AgoraLogo :size="36" />
        <h1>Agora</h1>
        <p>{{ t('auth.tagline') }}</p>
      </div>

      <div class="auth-tabs" role="tablist">
        <button
          type="button"
          role="tab"
          class="auth-tab"
          :class="{ 'is-active': mode === 'signin' }"
          @click="
            () => {
              mode = 'signin'
              errorState = null
            }
          "
        >
          {{ t('auth.tabSignIn') }}
        </button>
        <button
          type="button"
          role="tab"
          class="auth-tab"
          :class="{ 'is-active': mode === 'signup' }"
          @click="
            () => {
              mode = 'signup'
              errorState = null
            }
          "
        >
          {{ t('auth.tabSignUp') }}
        </button>
      </div>

      <div v-if="mode === 'signup'" class="auth-field">
        <label for="auth-name">{{ t('auth.nameLabel') }}</label>
        <input
          id="auth-name"
          v-model="name"
          type="text"
          :placeholder="t('auth.namePlaceholder')"
          autocomplete="name"
        />
      </div>

      <div class="auth-field">
        <label for="auth-email">{{ t('auth.emailLabel') }}</label>
        <input
          id="auth-email"
          v-model="email"
          type="email"
          :placeholder="t('auth.emailPlaceholder')"
          autocomplete="email"
          required
        />
      </div>

      <div class="auth-field">
        <label for="auth-password">{{ t('auth.passwordLabel') }}</label>
        <input
          id="auth-password"
          v-model="password"
          type="password"
          :placeholder="t('auth.passwordPlaceholder')"
          :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'"
          minlength="6"
          required
        />
      </div>

      <p v-if="errorMsg" class="auth-error" role="alert">{{ errorMsg }}</p>

      <button type="submit" class="auth-submit" :disabled="submitting">
        {{
          submitting
            ? t('auth.submitting')
            : mode === 'signup'
              ? t('auth.submitSignUp')
              : t('auth.submitSignIn')
        }}
      </button>
    </form>
  </main>
</template>

<style scoped>
.auth-stage {
  position: relative;
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--agora-bg);
}

.auth-lang-toggle {
  position: fixed;
  top: 20px;
  right: 24px;
  height: 30px;
  padding: 0 10px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font-family: var(--agora-font-mono);
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  transition:
    background 125ms ease,
    color 125ms ease;
}

.auth-lang-toggle:hover {
  background: var(--agora-overlay-hover);
  color: var(--astryx-color-text-primary);
}

.auth-card {
  width: 100%;
  max-width: 380px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.auth-brand {
  display: flex;
  flex-direction: column;
  align-items: center;
  text-align: center;
  gap: 8px;
  margin-bottom: 6px;
}

.auth-brand h1 {
  margin: 0;
  font-size: 24px;
  font-weight: 700;
  letter-spacing: -0.025em;
}

.auth-brand p {
  margin: 0;
  font-size: 13.5px;
  line-height: 1.5;
  color: var(--astryx-color-text-secondary);
  white-space: pre-line;
  text-wrap: balance;
}

.auth-tabs {
  display: grid;
  grid-template-columns: repeat(2, 1fr);
  gap: 6px;
  padding: 4px;
  border-radius: 12px;
  background: var(--agora-surface-subtle);
}

.auth-tab {
  height: 34px;
  border: none;
  border-radius: 9px;
  background: transparent;
  color: var(--astryx-color-text-secondary);
  font: inherit;
  font-size: 13.5px;
  font-weight: 500;
  cursor: pointer;
}

.auth-tab.is-active {
  background: light-dark(#ffffff, #343434);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
}

.auth-field {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.auth-field label {
  font-size: 13px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.auth-field input {
  height: 42px;
  padding: 0 14px;
  border: none;
  outline: none;
  border-radius: var(--astryx-radius-element);
  background: var(--agora-surface-subtle);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 14px;
}

.auth-error {
  margin: 0;
  font-size: 13px;
  color: var(--astryx-color-text-error);
}

.auth-submit {
  height: 42px;
  margin-top: 4px;
  border: none;
  border-radius: var(--astryx-radius-element);
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
  font: inherit;
  font-size: 14px;
  font-weight: 600;
  cursor: pointer;
}

.auth-submit:disabled {
  opacity: 0.6;
  cursor: not-allowed;
}
</style>
