<script setup lang="ts">
import { IconButton } from '@astryx-vue/core'
import { CircleCheck, Copy } from 'kubai-icons-vue/duotone'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { useI18n } from 'vue-i18n'
import { asFiniteNumber, asText, parseChartSpec, type NormalizedChartSpec } from './parse'
import './genui.css'

const props = withDefaults(
  defineProps<{
    spec?: NormalizedChartSpec
    source?: string
    closed?: boolean
    aspectRatio?: string
    embedded?: boolean
  }>(),
  {
    closed: true,
    embedded: false,
  },
)

const { t } = useI18n()

const SERIES_VARS = [
  'var(--agora-chart-s0)',
  'var(--agora-chart-s1)',
  'var(--agora-chart-s2)',
  'var(--agora-chart-s3)',
]

const resolvedSpec = computed<NormalizedChartSpec | undefined>(() => {
  if (props.spec) return props.spec
  if (!props.closed || !props.source) return undefined
  return parseChartSpec(props.source)
})

const chartHeight = computed(() => {
  const ratio = resolvedSpec.value?.aspectRatio ?? props.aspectRatio ?? '16:9'
  if (ratio === '2:1') return 190
  if (ratio === '1:1') return 260
  return 220
})

const containerRef = ref<HTMLElement | null>(null)
const width = ref(460)
let resizeObserver: ResizeObserver | null = null

function updateWidth() {
  const el = containerRef.value
  if (!el) return
  const next = Math.floor(el.clientWidth)
  if (next > 0) width.value = next
}

onMounted(() => {
  updateWidth()
  if (typeof ResizeObserver !== 'undefined' && containerRef.value) {
    resizeObserver = new ResizeObserver(updateWidth)
    resizeObserver.observe(containerRef.value)
  }
})

watch(containerRef, (el, prev) => {
  if (prev) resizeObserver?.unobserve(prev)
  if (el && resizeObserver) {
    updateWidth()
    resizeObserver.observe(el)
  }
})

onBeforeUnmount(() => {
  resizeObserver?.disconnect()
})

// Copy fallback source
const copied = ref(false)
let copyTimer: ReturnType<typeof setTimeout> | null = null

async function copySource() {
  if (!props.source) return
  try {
    await navigator.clipboard.writeText(props.source)
    copied.value = true
    if (copyTimer) clearTimeout(copyTimer)
    copyTimer = setTimeout(() => {
      copied.value = false
    }, 1500)
  } catch {
    // ignore clipboard errors
  }
}

onBeforeUnmount(() => {
  if (copyTimer) clearTimeout(copyTimer)
})

// Tooltip state
const hovered = ref<{
  label: string
  series?: string
  value: number
  x: number
  y: number
  color: string
} | null>(null)

function clearHover() {
  hovered.value = null
}

function formatAxisNumber(value: number): string {
  const abs = Math.abs(value)
  if (abs >= 1_000_000) return `${(value / 1_000_000).toFixed(1).replace(/\.0$/, '')}M`
  if (abs >= 1_000) return `${(value / 1_000).toFixed(1).replace(/\.0$/, '')}k`
  if (Number.isInteger(value)) return String(value)
  return value.toFixed(1)
}

function formatTooltipNumber(value: number): string {
  return value.toLocaleString(undefined, { maximumFractionDigits: 2 })
}

function seriesColor(index: number): string {
  return SERIES_VARS[index % SERIES_VARS.length]!
}

interface CartesianSeries {
  name: string
  color: string
  values: (number | null)[]
}

const cartesian = computed(() => {
  const spec = resolvedSpec.value
  if (!spec || spec.kind === 'pie') return null

  const categories: string[] = []
  const categorySet = new Set<string>()
  const seriesNames: string[] = []
  const seriesSet = new Set<string>()
  const valueMap = new Map<string, number>()

  for (const row of spec.data) {
    const cat = asText(row[spec.x]).trim()
    const num = asFiniteNumber(row[spec.y])
    if (!cat || num === undefined) continue
    if (!categorySet.has(cat)) {
      categorySet.add(cat)
      categories.push(cat)
    }
    const sName = spec.series ? asText(row[spec.series]).trim() || spec.y : spec.y
    if (!seriesSet.has(sName)) {
      seriesSet.add(sName)
      seriesNames.push(sName)
    }
    valueMap.set(`${sName}::${cat}`, num)
  }

  if (!categories.length || !seriesNames.length) return null

  const series: CartesianSeries[] = seriesNames.map((name, idx) => ({
    name,
    color: seriesColor(idx),
    values: categories.map((cat) => valueMap.get(`${name}::${cat}`) ?? null),
  }))

  let minVal = 0
  let maxVal = 0
  for (const s of series) {
    for (const v of s.values) {
      if (v === null) continue
      if (v < minVal) minVal = v
      if (v > maxVal) maxVal = v
    }
  }
  if (spec.kind === 'line' || spec.kind === 'area') {
    const allVals = series.flatMap((s) => s.values.filter((v): v is number => v !== null))
    const dataMin = Math.min(...allVals)
    const dataMax = Math.max(...allVals)
    if (dataMin >= 0) {
      minVal = 0
      maxVal = dataMax === 0 ? 1 : dataMax * 1.1
    } else {
      const pad = (dataMax - dataMin || 1) * 0.1
      minVal = dataMin - pad
      maxVal = dataMax + pad
    }
  } else {
    if (maxVal === minVal) maxVal = minVal + 1
    else maxVal *= 1.08
  }

  const ticks = 4
  const step = (maxVal - minVal) / ticks
  const yTicks = Array.from({ length: ticks + 1 }, (_, i) => minVal + step * i)

  const padLeft = 44
  const padRight = 14
  const padTop = series.length > 1 ? 24 : 10
  const padBottom = 26
  const innerW = Math.max(120, width.value - padLeft - padRight)
  const innerH = Math.max(100, chartHeight.value - padTop - padBottom)
  const range = maxVal - minVal || 1

  const scaleY = (v: number) => padTop + innerH - ((v - minVal) / range) * innerH
  const baselineY = scaleY(0 >= minVal && 0 <= maxVal ? 0 : minVal)

  const maxLabels = Math.max(2, Math.floor(innerW / 56))
  const labelStride = Math.max(1, Math.ceil(categories.length / maxLabels))

  const barBand = innerW / categories.length
  const barGroupW = Math.min(barBand * 0.72, 64)
  const barGap = series.length > 1 ? 3 : 0
  const barW = Math.max(4, (barGroupW - barGap * (series.length - 1)) / series.length)

  const pointX = (idx: number) =>
    categories.length === 1
      ? padLeft + innerW / 2
      : padLeft + (idx / (categories.length - 1)) * innerW

  const barCenterX = (idx: number) => padLeft + barBand * idx + barBand / 2

  const paths = series.map((s) => {
    const pts: { x: number; y: number; value: number; category: string }[] = []
    s.values.forEach((v, idx) => {
      if (v === null) return
      pts.push({
        x: pointX(idx),
        y: scaleY(v),
        value: v,
        category: categories[idx]!,
      })
    })
    const lineD = pts
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(1)},${p.y.toFixed(1)}`)
      .join(' ')
    const areaD =
      pts.length > 1
        ? `${lineD} L${pts[pts.length - 1]!.x.toFixed(1)},${baselineY.toFixed(1)} L${pts[0]!.x.toFixed(1)},${baselineY.toFixed(1)} Z`
        : ''
    return { name: s.name, color: s.color, pts, lineD, areaD }
  })

  return {
    spec,
    categories,
    series,
    yTicks,
    padLeft,
    padRight,
    padTop,
    padBottom,
    innerW,
    innerH,
    scaleY,
    baselineY,
    labelStride,
    barGroupW,
    barGap,
    barW,
    barCenterX,
    pointX,
    paths,
  }
})

const pie = computed(() => {
  const spec = resolvedSpec.value
  if (!spec || spec.kind !== 'pie') return null

  const items: { label: string; value: number; color: string }[] = []
  for (const row of spec.data) {
    const label = asText(row[spec.x]).trim()
    const value = asFiniteNumber(row[spec.y])
    if (!label || value === undefined || value <= 0) continue
    items.push({ label, value, color: seriesColor(items.length) })
  }

  const total = items.reduce((sum, item) => sum + item.value, 0)
  if (!items.length || total <= 0) return null

  const cx = 86
  const cy = 86
  const outerR = 72
  const innerR = 44
  let angle = -Math.PI / 2

  const slices = items.map((item) => {
    const fraction = item.value / total
    const start = angle
    const end = angle + fraction * Math.PI * 2
    angle = end

    const largeArc = fraction > 0.5 ? 1 : 0
    const isFull = fraction >= 0.9999

    let d: string
    if (isFull) {
      d = [
        `M ${cx} ${cy - outerR}`,
        `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy + outerR}`,
        `A ${outerR} ${outerR} 0 1 1 ${cx} ${cy - outerR}`,
        `M ${cx} ${cy - innerR}`,
        `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy + innerR}`,
        `A ${innerR} ${innerR} 0 1 0 ${cx} ${cy - innerR}`,
        'Z',
      ].join(' ')
    } else {
      const x1 = cx + outerR * Math.cos(start)
      const y1 = cy + outerR * Math.sin(start)
      const x2 = cx + outerR * Math.cos(end)
      const y2 = cy + outerR * Math.sin(end)
      const x3 = cx + innerR * Math.cos(end)
      const y3 = cy + innerR * Math.sin(end)
      const x4 = cx + innerR * Math.cos(start)
      const y4 = cy + innerR * Math.sin(start)
      d = [
        `M ${x1.toFixed(2)} ${y1.toFixed(2)}`,
        `A ${outerR} ${outerR} 0 ${largeArc} 1 ${x2.toFixed(2)} ${y2.toFixed(2)}`,
        `L ${x3.toFixed(2)} ${y3.toFixed(2)}`,
        `A ${innerR} ${innerR} 0 ${largeArc} 0 ${x4.toFixed(2)} ${y4.toFixed(2)}`,
        'Z',
      ].join(' ')
    }

    const mid = (start + end) / 2
    const tx = cx + ((outerR + innerR) / 2) * Math.cos(mid)
    const ty = cy + ((outerR + innerR) / 2) * Math.sin(mid)
    return { ...item, d, percent: Math.round(fraction * 100), tx, ty }
  })

  return { slices, total }
})

const tooltipStyle = computed(() => {
  if (!hovered.value) return undefined
  const left = Math.min(Math.max(hovered.value.x, 70), Math.max(70, width.value - 70))
  const top = Math.max(8, hovered.value.y - 10)
  return {
    left: `${left}px`,
    top: `${top}px`,
  }
})
</script>

<template>
  <div class="agora-block chart-shell" :class="{ 'is-embedded': embedded }">
    <div v-if="!closed" class="gu-pending" aria-hidden="true"><i /><i /><i /></div>

    <template v-else-if="resolvedSpec && (cartesian || pie)">
      <div v-if="resolvedSpec.title" class="agora-block-header">
        {{ resolvedSpec.title }}
      </div>

      <div ref="containerRef" class="agora-block-body chart-body" @mouseleave="clearHover">
        <div v-if="cartesian" class="chart-canvas-wrap" :style="{ height: `${chartHeight}px` }">
          <svg
            class="chart-svg"
            :viewBox="`0 0 ${width} ${chartHeight}`"
            :width="width"
            :height="chartHeight"
            role="img"
            :aria-label="resolvedSpec.title || resolvedSpec.y"
          >
            <!-- Multi-series legend -->
            <g v-if="cartesian.series.length > 1" transform="translate(44, 6)">
              <g
                v-for="(s, sIdx) in cartesian.series"
                :key="s.name"
                :transform="`translate(${sIdx * 92}, 0)`"
              >
                <rect width="8" height="8" rx="2" :fill="s.color" />
                <text x="12" y="8" class="chart-legend-text">{{ s.name }}</text>
              </g>
            </g>

            <!-- Horizontal grid lines + Y ticks -->
            <g>
              <g v-for="(tick, tIdx) in cartesian.yTicks" :key="tIdx">
                <line
                  :x1="cartesian.padLeft"
                  :x2="width - cartesian.padRight"
                  :y1="cartesian.scaleY(tick)"
                  :y2="cartesian.scaleY(tick)"
                  class="chart-grid-line"
                />
                <text
                  :x="cartesian.padLeft - 8"
                  :y="cartesian.scaleY(tick) + 3.5"
                  text-anchor="end"
                  class="chart-axis-text"
                >
                  {{ formatAxisNumber(tick) }}
                </text>
              </g>
            </g>

            <!-- X axis labels -->
            <g>
              <template v-for="(cat, idx) in cartesian.categories" :key="cat">
                <text
                  v-if="
                    idx % cartesian.labelStride === 0 || idx === cartesian.categories.length - 1
                  "
                  :x="
                    cartesian.spec.kind === 'bar'
                      ? cartesian.barCenterX(idx)
                      : cartesian.pointX(idx)
                  "
                  :y="chartHeight - 6"
                  text-anchor="middle"
                  class="chart-axis-text"
                >
                  {{ cat }}
                </text>
              </template>
            </g>

            <!-- Bar series -->
            <g v-if="cartesian.spec.kind === 'bar'">
              <template v-for="(s, sIdx) in cartesian.series" :key="s.name">
                <template v-for="(val, idx) in s.values" :key="`${s.name}-${idx}`">
                  <rect
                    v-if="val !== null"
                    :x="
                      cartesian.barCenterX(idx) -
                      cartesian.barGroupW / 2 +
                      sIdx * (cartesian.barW + cartesian.barGap)
                    "
                    :y="Math.min(cartesian.scaleY(val), cartesian.baselineY)"
                    :width="cartesian.barW"
                    :height="Math.max(1.5, Math.abs(cartesian.baselineY - cartesian.scaleY(val)))"
                    rx="3"
                    :fill="s.color"
                    class="chart-bar"
                    @mouseenter="
                      hovered = {
                        label: cartesian.categories[idx]!,
                        series: cartesian.series.length > 1 ? s.name : undefined,
                        value: val,
                        x: cartesian.barCenterX(idx),
                        y: Math.min(cartesian.scaleY(val), cartesian.baselineY),
                        color: s.color,
                      }
                    "
                  />
                </template>
              </template>
            </g>

            <!-- Area / Line series -->
            <g v-else>
              <path
                v-for="p in cartesian.paths"
                v-show="cartesian.spec.kind === 'area' && p.areaD"
                :key="`area-${p.name}`"
                :d="p.areaD"
                :fill="p.color"
                fill-opacity="0.14"
              />
              <path
                v-for="p in cartesian.paths"
                :key="`line-${p.name}`"
                :d="p.lineD"
                :stroke="p.color"
                fill="none"
                stroke-width="2"
                stroke-linecap="round"
                stroke-linejoin="round"
              />
              <template v-for="p in cartesian.paths" :key="`dots-${p.name}`">
                <circle
                  v-for="(pt, ptIdx) in p.pts"
                  :key="ptIdx"
                  :cx="pt.x"
                  :cy="pt.y"
                  r="3.5"
                  :fill="p.color"
                  class="chart-dot"
                  @mouseenter="
                    hovered = {
                      label: pt.category,
                      series: cartesian.series.length > 1 ? p.name : undefined,
                      value: pt.value,
                      x: pt.x,
                      y: pt.y,
                      color: p.color,
                    }
                  "
                />
                <circle
                  v-for="(pt, ptIdx) in p.pts"
                  :key="`hit-${ptIdx}`"
                  :cx="pt.x"
                  :cy="pt.y"
                  r="12"
                  fill="transparent"
                  @mouseenter="
                    hovered = {
                      label: pt.category,
                      series: cartesian.series.length > 1 ? p.name : undefined,
                      value: pt.value,
                      x: pt.x,
                      y: pt.y,
                      color: p.color,
                    }
                  "
                />
              </template>
            </g>
          </svg>

          <div v-if="hovered" class="chart-tooltip" :style="tooltipStyle">
            <span class="chart-tooltip-label">{{ hovered.label }}</span>
            <span class="chart-tooltip-val">
              <i class="chart-tooltip-dot" :style="{ background: hovered.color }" />
              <template v-if="hovered.series">{{ hovered.series }}: </template>
              <strong>{{ formatTooltipNumber(hovered.value) }}</strong>
            </span>
          </div>
        </div>

        <div v-else-if="pie" class="chart-pie-wrap">
          <svg
            width="172"
            height="172"
            viewBox="0 0 172 172"
            class="chart-pie-svg"
            role="img"
            :aria-label="resolvedSpec.title || resolvedSpec.y"
          >
            <path
              v-for="slice in pie.slices"
              :key="slice.label"
              :d="slice.d"
              :fill="slice.color"
              class="chart-pie-slice"
              @mouseenter="
                hovered = {
                  label: slice.label,
                  value: slice.value,
                  x: slice.tx,
                  y: slice.ty,
                  color: slice.color,
                }
              "
            />
          </svg>
          <ul class="chart-pie-legend">
            <li
              v-for="slice in pie.slices"
              :key="slice.label"
              class="chart-pie-item"
              @mouseenter="
                hovered = {
                  label: slice.label,
                  value: slice.value,
                  x: slice.tx,
                  y: slice.ty,
                  color: slice.color,
                }
              "
            >
              <i class="chart-tooltip-dot" :style="{ background: slice.color }" />
              <span class="chart-pie-label">{{ slice.label }}</span>
              <span class="chart-pie-value">{{ slice.percent }}%</span>
            </li>
          </ul>
          <div v-if="hovered" class="chart-tooltip" :style="tooltipStyle">
            <span class="chart-tooltip-label">{{ hovered.label }}</span>
            <span class="chart-tooltip-val">
              <i class="chart-tooltip-dot" :style="{ background: hovered.color }" />
              <strong>{{ formatTooltipNumber(hovered.value) }}</strong>
            </span>
          </div>
        </div>
      </div>
    </template>

    <!-- Graceful source fallback for invalid chart JSON -->
    <template v-else-if="source">
      <div class="agora-block-action">
        <IconButton
          variant="ghost"
          size="sm"
          :label="copied ? t('genui.copiedSource') : t('genui.copySource')"
          @click="copySource"
        >
          <span class="agora-block-icon-wrap" aria-hidden="true">
            <CircleCheck v-if="copied" :size="14" color="currentColor" trigger="none" />
            <Copy v-else :size="14" color="currentColor" trigger="none" />
          </span>
        </IconButton>
      </div>
      <div class="agora-block-body">
        <pre class="agora-block-source">{{ source }}</pre>
      </div>
    </template>

    <div v-else class="agora-block-body chart-unavailable">
      {{ t('genui.chartUnavailable') }}
    </div>
  </div>
</template>

<style scoped>
.chart-shell.is-embedded {
  background: var(--agora-surface-subtle);
}

.chart-body {
  position: relative;
}

.chart-canvas-wrap {
  position: relative;
  width: 100%;
  min-width: 0;
}

.chart-svg {
  display: block;
  width: 100%;
  height: 100%;
  overflow: visible;
}

.chart-grid-line {
  stroke: var(--agora-border);
  stroke-width: 1;
}

.chart-axis-text,
.chart-legend-text {
  fill: var(--agora-text-muted);
  font-size: 11px;
  font-variant-numeric: tabular-nums;
}

.chart-bar,
.chart-pie-slice {
  transition: opacity 120ms ease;
}

.chart-bar:hover,
.chart-pie-slice:hover {
  opacity: 0.82;
}

.chart-dot {
  stroke: var(--agora-bg);
  stroke-width: 1.5;
}

.chart-pie-wrap {
  position: relative;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 20px;
  flex-wrap: wrap;
  min-height: 192px;
}

.chart-pie-svg {
  display: block;
  flex-shrink: 0;
}

.chart-pie-legend {
  list-style: none;
  margin: 0;
  padding: 0;
  display: flex;
  flex-direction: column;
  gap: 6px;
  min-width: 120px;
  max-width: 220px;
}

.chart-pie-item {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 12.5px;
  color: var(--astryx-color-text-primary);
}

.chart-pie-label {
  flex: 1 1 auto;
  min-width: 0;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.chart-pie-value {
  color: var(--agora-text-muted);
  font-variant-numeric: tabular-nums;
}

.chart-tooltip {
  position: absolute;
  transform: translate(-50%, -100%);
  pointer-events: none;
  z-index: 4;
  display: flex;
  flex-direction: column;
  gap: 2px;
  padding: 6px 9px;
  border-radius: 8px;
  border: 1px solid var(--agora-border);
  background: var(--agora-bg);
  box-shadow: 0 4px 16px rgb(0 0 0 / 0.12);
  font-size: 12px;
  line-height: 1.3;
  white-space: nowrap;
}

.chart-tooltip-label {
  color: var(--agora-text-muted);
  font-size: 11px;
}

.chart-tooltip-val {
  display: inline-flex;
  align-items: center;
  gap: 5px;
  color: var(--astryx-color-text-primary);
  font-variant-numeric: tabular-nums;
}

.chart-tooltip-dot {
  display: inline-block;
  width: 7px;
  height: 7px;
  border-radius: 999px;
  flex-shrink: 0;
}

.chart-unavailable {
  color: var(--agora-text-muted);
  font-size: 12.5px;
}

@media (max-width: 600px) {
  .chart-canvas-wrap {
    max-height: 200px;
  }
}
</style>
