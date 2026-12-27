<script setup lang="ts">
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'
import { useRouter } from 'vue-router'
import { authClient, useAuthSession } from '../../composables/useAuth'

const router = useRouter()
const { t } = useI18n()
const session = useAuthSession()

const userName = computed(() => session.value.data?.user?.name || 'Agora')
const userEmail = computed(() => session.value.data?.user?.email || '')
const userInitial = computed(() => userName.value.trim().slice(0, 1).toUpperCase() || 'A')

async function handleSignOut() {
  await authClient.signOut()
  router.replace('/login')
}
</script>

<template>
  <h1 class="settings-title">{{ t('settings.navAccount') }}</h1>

  <section class="settings-group">
    <h2 class="settings-group-label">{{ t('settings.profileSection') }}</h2>
    <div class="settings-card">
      <div class="settings-card-row">
        <div class="account-profile">
          <span class="account-avatar" aria-hidden="true">{{ userInitial }}</span>
          <div class="settings-card-copy">
            <div class="settings-card-title">{{ userName }}</div>
            <div class="settings-card-sub">
              {{ t('settings.accountPersonal') }} · {{ userEmail }}
            </div>
          </div>
        </div>
        <button type="button" class="pill-btn" @click="handleSignOut">
          {{ t('nav.signOut') }}
        </button>
      </div>
    </div>
  </section>
</template>

<style scoped>
.settings-title {
  margin: 0;
  font-size: 22px;
  font-weight: 700;
  letter-spacing: -0.02em;
}

.settings-group {
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.settings-group-label {
  margin: 0;
  font-size: 13px;
  font-weight: 500;
  color: var(--astryx-color-text-secondary);
}

.settings-card {
  border: 1px solid var(--agora-border);
  border-radius: 14px;
  background: var(--agora-surface-subtle);
  overflow: hidden;
}

.settings-card-row {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  padding: 16px 18px;
}

.settings-card-copy {
  display: flex;
  flex-direction: column;
  gap: 3px;
  min-width: 0;
}

.settings-card-title {
  font-size: 14.5px;
  font-weight: 600;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.settings-card-sub {
  font-size: 13px;
  color: var(--astryx-color-text-secondary);
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.account-profile {
  display: flex;
  align-items: center;
  gap: 12px;
  min-width: 0;
  flex: 1;
}

.account-avatar {
  width: 44px;
  height: 44px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  display: grid;
  place-items: center;
  font-size: 16px;
  font-weight: 600;
  flex-shrink: 0;
}

.pill-btn {
  height: 34px;
  padding: 0 16px;
  border: none;
  border-radius: 9999px;
  background: var(--agora-neutral);
  color: var(--astryx-color-text-primary);
  font: inherit;
  font-size: 13px;
  font-weight: 500;
  cursor: pointer;
  flex-shrink: 0;
}

.pill-btn:hover {
  background: var(--agora-overlay-hover);
}
</style>
