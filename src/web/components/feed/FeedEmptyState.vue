<script setup lang="ts">
import { useI18n } from 'vue-i18n'
import { RouterLink } from 'vue-router'

defineProps<{
  loading: boolean
}>()

const { t } = useI18n()
</script>

<template>
  <div v-if="loading" class="feed-empty">
    <p>{{ t('feed.loading') }}</p>
  </div>

  <div v-else class="feed-empty">
    <h3>{{ t('feed.emptyTitle') }}</h3>
    <p>{{ t('feed.emptyDesc') }}</p>
    <div class="feed-empty-actions">
      <RouterLink to="/discover" class="empty-btn is-secondary">
        {{ t('feed.emptyDiscover') }}
      </RouterLink>
      <RouterLink to="/bots/new" class="empty-btn is-primary">
        {{ t('feed.emptyCreate') }}
      </RouterLink>
    </div>
  </div>
</template>

<style scoped>
.feed-empty {
  padding: 56px 24px;
  text-align: center;
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 10px;
  color: var(--astryx-color-text-secondary);
}

.feed-empty h3 {
  margin: 0;
  font-size: 16.5px;
  color: var(--astryx-color-text-primary);
}

.feed-empty p {
  margin: 0;
  font-size: 14px;
  line-height: 1.6;
  max-width: 380px;
  white-space: pre-line;
}

.feed-empty-actions {
  display: flex;
  gap: 10px;
  margin-top: 8px;
}

.empty-btn {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  height: 36px;
  padding: 0 16px;
  border-radius: var(--astryx-radius-full);
  text-decoration: none;
  font-size: 13.5px;
  font-weight: 600;
}

.empty-btn.is-primary {
  background: var(--astryx-color-accent);
  color: var(--astryx-color-on-accent);
}

.empty-btn.is-secondary {
  background: var(--astryx-color-neutral);
  color: var(--astryx-color-text-primary);
}
</style>
