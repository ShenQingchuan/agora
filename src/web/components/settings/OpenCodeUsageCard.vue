<script setup lang="ts">
import type { OpenCodeUsageDTO } from '../../composables/useModelsDev'
import { computed } from 'vue'
import { useI18n } from 'vue-i18n'

const props = defineProps<{
  usage: NonNullable<OpenCodeUsageDTO['usage']>
}>()

const { t } = useI18n()

const usageItems = computed(() => {
  const u = props.usage
  const rows: Array<{ key: string; label: string; percent: number; resetsAt?: string }> = []
  if (u.rolling && typeof u.rolling.percent === 'number') {
    rows.push({
      key: 'rolling',
      label: t('settings.usageRolling'),
      percent: Math.max(0, Math.min(100, Math.round(u.rolling.percent))),
      resetsAt: u.rolling.resetsAt,
    })
  }
  if (u.weekly && typeof u.weekly.percent === 'number') {
    rows.push({
      key: 'weekly',
      label: t('settings.usageWeekly'),
      percent: Math.max(0, Math.min(100, Math.round(u.weekly.percent))),
      resetsAt: u.weekly.resetsAt,
    })
  }
  if (u.monthly && typeof u.monthly.percent === 'number') {
    rows.push({
      key: 'monthly',
      label: t('settings.usageMonthly'),
      percent: Math.max(0, Math.min(100, Math.round(u.monthly.percent))),
      resetsAt: u.monthly.resetsAt,
    })
  }
  return rows
})

function formatResetTime(iso?: string): string {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return ''
  const mm = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  const hh = String(d.getHours()).padStart(2, '0')
  const mi = String(d.getMinutes()).padStart(2, '0')
  return `${mm}-${dd} ${hh}:${mi}`
}
</script>

<template>
  <div v-if="usageItems.length > 0" class="usage-section">
    <div class="usage-header">
      <span class="usage-title">{{ t('settings.usageTitle') }}</span>
    </div>
    <div class="usage-grid">
      <div v-for="item in usageItems" :key="item.key" class="usage-item">
        <div class="usage-item-head">
          <span class="usage-item-label">{{ item.label }}</span>
          <span class="usage-item-pct">{{ item.percent }}%</span>
        </div>
        <div class="usage-bar-track">
          <div class="usage-bar-fill" :style="{ width: `${item.percent}%` }" />
        </div>
        <span v-if="item.resetsAt" class="usage-reset">
          {{ t('settings.usageResetsAt', { time: formatResetTime(item.resetsAt) }) }}
        </span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.usage-section {
  margin-top: 4px;
  padding-top: 14px;
  border-top: 1px solid var(--agora-border);
  display: flex;
  flex-direction: column;
  gap: 10px;
}

.usage-header {
  display: flex;
  align-items: center;
  justify-content: space-between;
}

.usage-title {
  font-size: 12.5px;
  font-weight: 500;
  color: var(--astryx-color-text-secondary);
}

.usage-grid {
  display: grid;
  grid-template-columns: repeat(3, minmax(0, 1fr));
  gap: 12px;
}

.usage-item {
  display: flex;
  flex-direction: column;
  gap: 6px;
}

.usage-item-head {
  display: flex;
  align-items: baseline;
  justify-content: space-between;
  gap: 6px;
}

.usage-item-label {
  font-size: 12.5px;
  color: var(--astryx-color-text-primary);
}

.usage-item-pct {
  font-family: var(--agora-font-mono);
  font-size: 12px;
  color: var(--astryx-color-text-secondary);
}

.usage-bar-track {
  height: 5px;
  border-radius: 9999px;
  background: var(--agora-neutral);
  overflow: hidden;
}

.usage-bar-fill {
  height: 100%;
  border-radius: 9999px;
  background: var(--astryx-color-accent);
  transition: width 220ms ease;
}

.usage-reset {
  font-size: 11px;
  color: var(--agora-text-muted);
}

@media (max-width: 640px) {
  .usage-grid {
    grid-template-columns: 1fr;
  }
}
</style>
