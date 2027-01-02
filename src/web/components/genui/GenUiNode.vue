<script setup lang="ts">
import { Button } from '@astryx-vue/core'
import { computed, defineAsyncComponent, inject, provide, shallowRef } from 'vue'
import { useI18n } from 'vue-i18n'
import ChartBlock from './ChartBlock.vue'
import {
  GENUI_ICONS,
  LAYOUT_TYPES,
  VALID_ALIGNS,
  VALID_BOX_PADS,
  VALID_BOX_VARIANTS,
  VALID_BUTTON_VARIANTS,
  VALID_GAPS,
  VALID_GRID_MINS,
  VALID_IMAGE_RATIOS,
  VALID_JUSTIFIES,
  VALID_PLACES,
  VALID_TEXT_SIZES,
  VALID_TEXT_WEIGHTS,
  VALID_TONES,
} from './catalog'
import { GENUI_ACTION, GENUI_CHOSEN, GENUI_INTERACTIVE } from './context'
import {
  asEnum,
  asFiniteNumber,
  asText,
  isSafeImageUrl,
  parseChartSpec,
  type GenUiNode,
} from './parse'

defineOptions({ name: 'GenUiNode' })

const AsyncMarkdown = defineAsyncComponent(() => import('../ChatMarkdownContent.vue'))

const props = defineProps<{ node: GenUiNode }>()
const { t } = useI18n()

const onAction = inject(GENUI_ACTION, undefined)
const chosen = inject(GENUI_CHOSEN, undefined)
const interactive = inject(GENUI_INTERACTIVE, undefined)

const type = computed(() => props.node.type)
const placement = computed(() => ({
  'data-type': type.value,
  'data-grow': props.node.grow ? '' : undefined,
  'data-place': asEnum(props.node.place, VALID_PLACES),
}))

const chartSpec = computed(() => (type.value === 'chart' ? parseChartSpec(props.node) : undefined))
const columns = computed(() =>
  Array.isArray(props.node.columns) ? props.node.columns.map(String) : [],
)
const rows = computed(() =>
  Array.isArray(props.node.rows) ? (props.node.rows.filter(Array.isArray) as unknown[][]) : [],
)
const progress = computed(() => Math.min(100, Math.max(0, asFiniteNumber(props.node.value) ?? 0)))
const iconComponent = computed(() => GENUI_ICONS[asText(props.node.name).trim()])
const safeImageSrc = computed(() =>
  isSafeImageUrl(props.node.src) ? asText(props.node.src).trim() : '',
)

/** Group adjacent buttons in an hstack so the whole group wraps together on narrow widths. */
const slots = computed(() => {
  const result: { key: number; node?: GenUiNode; buttons?: GenUiNode[] }[] = []
  for (const [index, child] of (props.node.children ?? []).entries()) {
    const last = result.at(-1)
    if (type.value !== 'hstack' || child.type !== 'button') {
      result.push({ key: index, node: child })
    } else if (last?.buttons) {
      last.buttons.push(child)
    } else {
      result.push({ key: index, buttons: [child] })
    }
  }
  return result
})

// Each row of buttons answers one prompt: isolate chosen state per row.
if (props.node.type === 'hstack' && props.node.children?.some((child) => child.type === 'button')) {
  provide(GENUI_CHOSEN, shallowRef<string>())
}

const actionValue = computed(() => asText(props.node.value) || asText(props.node.label))
const locked = computed(() => !onAction || !interactive?.value || Boolean(chosen?.value))
const buttonVariant = computed(() => {
  const raw = asEnum(props.node.variant, VALID_BUTTON_VARIANTS)
  if (chosen?.value === actionValue.value) return 'primary'
  return raw === 'primary' ? 'primary' : 'secondary'
})

function act() {
  if (!chosen || locked.value) return
  chosen.value = actionValue.value
  onAction?.({ label: asText(props.node.label), value: actionValue.value })
}
</script>

<template>
  <div
    v-if="LAYOUT_TYPES.has(type)"
    :class="`gu-${type}`"
    v-bind="placement"
    :data-gap="asEnum(node.gap, VALID_GAPS)"
    :data-align="asEnum(node.align, VALID_ALIGNS)"
    :data-justify="asEnum(node.justify, VALID_JUSTIFIES)"
    :data-variant="type === 'box' ? asEnum(node.variant, VALID_BOX_VARIANTS) : undefined"
    :data-tone="asEnum(node.tone, VALID_TONES)"
    :data-pad="type === 'box' ? asEnum(node.pad, VALID_BOX_PADS) : undefined"
    :data-min="type === 'grid' ? asEnum(node.min, VALID_GRID_MINS) : undefined"
  >
    <template v-for="slot in slots" :key="slot.key">
      <GenUiNode v-if="slot.node" :node="slot.node" />
      <div v-else class="gu-button-group">
        <GenUiNode v-for="(button, index) in slot.buttons" :key="index" :node="button" />
      </div>
    </template>
  </div>

  <span
    v-else-if="type === 'text'"
    class="gu-text"
    v-bind="placement"
    :data-size="asEnum(node.size, VALID_TEXT_SIZES)"
    :data-weight="asEnum(node.weight, VALID_TEXT_WEIGHTS)"
    :data-tone="asEnum(node.tone, VALID_TONES)"
  >
    {{ asText(node.value) }}
  </span>

  <div v-else-if="type === 'markdown'" class="gu-markdown" v-bind="placement">
    <AsyncMarkdown :content="asText(node.value)" />
  </div>

  <span
    v-else-if="type === 'icon' && iconComponent"
    class="gu-icon"
    v-bind="placement"
    :data-tone="asEnum(node.tone, VALID_TONES)"
    aria-hidden="true"
  >
    <component :is="iconComponent" :size="16" color="currentColor" trigger="none" />
  </span>

  <span
    v-else-if="type === 'badge'"
    class="gu-badge"
    v-bind="placement"
    :data-tone="asEnum(node.tone, VALID_TONES)"
  >
    {{ asText(node.value) }}
  </span>

  <hr v-else-if="type === 'divider'" class="gu-divider" v-bind="placement" />

  <span v-else-if="type === 'spacer'" class="gu-spacer" v-bind="placement" />

  <div
    v-else-if="type === 'progress'"
    class="gu-progress"
    v-bind="placement"
    role="progressbar"
    :aria-valuenow="progress"
    aria-valuemin="0"
    aria-valuemax="100"
  >
    <span :style="{ width: `${progress}%` }" />
  </div>

  <img
    v-else-if="type === 'image' && safeImageSrc"
    class="gu-image"
    v-bind="placement"
    :src="safeImageSrc"
    :alt="asText(node.alt)"
    :data-ratio="asEnum(node.ratio, VALID_IMAGE_RATIOS)"
    loading="lazy"
  />

  <Button
    v-else-if="type === 'button'"
    size="sm"
    :variant="buttonVariant"
    :label="asText(node.label)"
    :is-disabled="locked"
    v-bind="placement"
    @click="act"
  />

  <div v-else-if="type === 'chart'" class="gu-chart" v-bind="placement">
    <ChartBlock v-if="chartSpec" :spec="chartSpec" embedded />
  </div>

  <div v-else-if="type === 'table'" class="gu-table-wrap" v-bind="placement">
    <table class="gu-table">
      <thead>
        <tr>
          <th
            v-for="(column, index) in columns"
            :key="`${column}-${index}`"
            :data-num="typeof rows[0]?.[index] === 'number' ? '' : undefined"
          >
            {{ column }}
          </th>
        </tr>
      </thead>
      <tbody>
        <tr v-for="(row, rowIndex) in rows" :key="rowIndex">
          <td
            v-for="(cell, cellIndex) in row"
            :key="cellIndex"
            :data-num="typeof cell === 'number' ? '' : undefined"
          >
            {{ typeof cell === 'number' ? cell.toLocaleString() : asText(cell) }}
          </td>
        </tr>
      </tbody>
    </table>
  </div>

  <span v-else class="gu-unknown" v-bind="placement">
    {{ t('genui.unsupportedComponent', { type }) }}
  </span>
</template>
