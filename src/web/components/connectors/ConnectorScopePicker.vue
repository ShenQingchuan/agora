<script setup lang="ts">
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  scopeChoice: 'global' | 'bots'
  sharedWithUsers: boolean
  canShareWithUsers: boolean
  botBound?: boolean
  disabled?: boolean
}>()

const emit = defineEmits<{
  'update:scopeChoice': [value: 'global' | 'bots']
  'update:sharedWithUsers': [value: boolean]
}>()

const { t } = useI18n()
</script>

<template>
  <section class="scope-box">
    <span class="scope-label">{{ t('connectors.scopeLabel') }}</span>
    <div class="scope-options" role="radiogroup" :aria-label="t('connectors.scopeLabel')">
      <button
        type="button"
        role="radio"
        class="scope-card"
        :disabled="disabled"
        :aria-checked="scopeChoice === 'global'"
        :class="{ 'is-active': scopeChoice === 'global' }"
        @click="emit('update:scopeChoice', 'global')"
      >
        <strong>{{ t('connectors.scopeGlobal') }}</strong>
        <small>{{ t('connectors.scopeGlobalHint') }}</small>
      </button>
      <button
        type="button"
        role="radio"
        class="scope-card"
        :disabled="disabled"
        :aria-checked="scopeChoice === 'bots'"
        :class="{ 'is-active': scopeChoice === 'bots' }"
        @click="emit('update:scopeChoice', 'bots')"
      >
        <strong>{{ t('connectors.scopeBots') }}</strong>
        <small>
          {{ botBound ? t('connectors.scopeCurrentBotHint') : t('connectors.scopeBotsHint') }}
        </small>
      </button>
    </div>

    <label v-if="canShareWithUsers" class="share-toggle">
      <input
        type="checkbox"
        :checked="sharedWithUsers"
        @change="emit('update:sharedWithUsers', ($event.target as HTMLInputElement).checked)"
      />
      <span>{{ t('connectors.shareWithUsers') }}</span>
    </label>
  </section>
</template>

<style scoped>
.scope-box {
  display: flex;
  flex-direction: column;
  gap: 8px;
  padding-top: 12px;
  border-top: 1px solid var(--agora-border);
}

.scope-label {
  font-size: 12px;
  font-weight: 500;
  color: var(--astryx-color-text-primary);
}

.scope-options {
  display: grid;
  grid-template-columns: repeat(2, minmax(0, 1fr));
  gap: 8px;
}

.scope-card {
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 10px 11px;
  border: 1px solid var(--agora-border);
  border-radius: 9px;
  background: var(--agora-bg);
  color: var(--astryx-color-text-secondary);
  font: inherit;
  text-align: left;
  cursor: pointer;
}

.scope-card.is-active {
  border-color: var(--astryx-color-text-primary);
  background: var(--agora-surface-subtle);
}

.scope-card strong {
  font-size: 12.5px;
  font-weight: 600;
  color: var(--astryx-color-text-primary);
}

.scope-card small {
  font-size: 11px;
  line-height: 1.4;
  color: var(--agora-text-muted);
}

.share-toggle {
  display: inline-flex;
  align-items: center;
  gap: 7px;
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
  cursor: pointer;
}

@media (max-width: 640px) {
  .scope-options {
    grid-template-columns: minmax(0, 1fr);
  }
}
</style>
