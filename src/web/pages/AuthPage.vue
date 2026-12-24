<script setup lang="ts">
import { ref } from 'vue'
import { useRouter } from 'vue-router'
import AgoraLogo from '../components/AgoraLogo.vue'
import { authClient } from '../composables/useAuth'

const router = useRouter()

const mode = ref<'signin' | 'signup'>('signin')
const name = ref('')
const email = ref('')
const password = ref('')
const errorMsg = ref('')
const submitting = ref(false)

async function handleSubmit() {
  errorMsg.value = ''
  const cleanEmail = email.value.trim()
  if (!cleanEmail || !password.value) {
    errorMsg.value = '请输入邮箱与密码'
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
        errorMsg.value = res.error.message || '注册失败，请检查邮箱或密码长度（至少 6 位）'
        return
      }
    } else {
      const res = await authClient.signIn.email({
        email: cleanEmail,
        password: password.value,
      })
      if (res.error) {
        errorMsg.value = res.error.message || '邮箱或密码错误'
        return
      }
    }
    router.replace('/')
  } finally {
    submitting.value = false
  }
}
</script>

<template>
  <main class="auth-stage">
    <form class="auth-card" @submit.prevent="handleSubmit">
      <div class="auth-brand">
        <AgoraLogo :size="36" />
        <h1>Agora</h1>
        <p>Keep your daily energy focused on an AGC Feeds stream you control.</p>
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
              errorMsg = ''
            }
          "
        >
          登录
        </button>
        <button
          type="button"
          role="tab"
          class="auth-tab"
          :class="{ 'is-active': mode === 'signup' }"
          @click="
            () => {
              mode = 'signup'
              errorMsg = ''
            }
          "
        >
          注册新账号
        </button>
      </div>

      <div v-if="mode === 'signup'" class="auth-field">
        <label for="auth-name">昵称</label>
        <input
          id="auth-name"
          v-model="name"
          type="text"
          placeholder="例如：Qingchuan"
          autocomplete="name"
        />
      </div>

      <div class="auth-field">
        <label for="auth-email">邮箱</label>
        <input
          id="auth-email"
          v-model="email"
          type="email"
          placeholder="you@dokduk.cc"
          autocomplete="email"
          required
        />
      </div>

      <div class="auth-field">
        <label for="auth-password">密码</label>
        <input
          id="auth-password"
          v-model="password"
          type="password"
          placeholder="至少 6 位"
          :autocomplete="mode === 'signup' ? 'new-password' : 'current-password'"
          minlength="6"
          required
        />
      </div>

      <p v-if="errorMsg" class="auth-error" role="alert">{{ errorMsg }}</p>

      <button type="submit" class="auth-submit" :disabled="submitting">
        {{ submitting ? '处理中…' : mode === 'signup' ? '创建账号并进入' : '登录 Agora' }}
      </button>
    </form>
  </main>
</template>

<style scoped>
.auth-stage {
  min-height: 100vh;
  display: grid;
  place-items: center;
  padding: 24px;
  background: var(--agora-bg);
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
  background: var(--agora-bg);
  color: var(--astryx-color-text-primary);
  font-weight: 600;
  box-shadow: var(--astryx-shadow-low);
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
