<script setup lang="ts">
import type { MetricDelta } from '../../utils/metric-delta'
import { computed } from 'vue'
import { readDesignSystemConfig } from '../../composables/design-system-config'
import { metricDeltaText } from '../../utils/metric-delta'
import { clamp } from '../../utils/number'

const {
  delta = undefined,
  value: valueProp = 0,
  size = 'xs',
  iconOnly = false,
  format: formatProp = 'number',
  showSign = false,
  inverted = false,
  colored: coloredProp = undefined,
  isNew: isNewProp = false,
  isLost = false,
  autoLost: autoLostProp = true,
  clamp: shouldClamp = true,
  precision: precisionProp = 1,
  formatter = undefined,
  note = undefined,
} = defineProps<{
  /**
   * A resolved Delta (`resolveMetricDelta`). It sets the value, the unit and
   * the "new" badge, and a move inside the noise band never takes colour.
   * `none` renders nothing. Overrides `value`, `format`, `isNew` and `precision`.
   */
  delta?: MetricDelta
  value?: number | string
  size?: keyof typeof sizes
  iconOnly?: boolean
  /**
   * 'points' names an absolute rate difference; 'percent' names a relative
   * change; 'positions' names a rank move, positive for a better rank ("up 2.3").
   */
  format?: 'number' | 'percent' | 'points' | 'positions'
  /** Show +/- sign before value (auto-enabled for percent and points formats) */
  showSign?: boolean
  /** Invert color logic — positive value shows red, negative shows green (e.g. position where lower is better) */
  inverted?: boolean
  /**
   * Trend color budget (DESIGN.md Composition): colored success/error trends
   * belong to the hero zone only. Default renders neutral (sign + value);
   * hero components (UiMetricsRow, UiMetricStat, hero cards) opt in. A site
   * that colours every trend sets `designSystem.trend.colored` in app.config.
   */
  colored?: boolean
  /** Show a "NEW" badge instead of trend value */
  isNew?: boolean
  /** Show a "LOST" badge instead of trend value */
  isLost?: boolean
  /**
   * Show "LOST" when a percent change reaches -100%. Default: true. Set false
   * for a rate metric, where falling to zero is a value, not a lost row.
   */
  autoLost?: boolean
  /**
   * Clamp a percent change past ±999 to a fun label, with the full value in the
   * title. Only `format="percent"` clamps: +1,500 clicks is a count, not a
   * "10x+" ratio. Set false to always show the full value. Default: true
   */
  clamp?: boolean
  /** Max decimal places for non-integer values. Use 'auto' to scale precision based on magnitude (1dp ≥10, 2dp ≥1, 3dp ≥0.1, 4dp smaller). Default: 1 */
  precision?: number | 'auto'
  /** Formats the absolute value of a `number` trend, such as a compact "1.2K". */
  formatter?: (abs: number) => string
  /** A sentence added to the hover and spoken text, such as why a move stays neutral. */
  note?: string
}>()

const value = computed(() => delta && delta._tag !== 'none' && delta._tag !== 'new'
  ? delta.value
  : valueProp)
const format = computed(() => delta && delta._tag !== 'none' && delta._tag !== 'new'
  ? (delta._tag === 'amount'
      ? 'number'
      : delta._tag)
  : formatProp)
// An amount keeps its metric's sign (+120 ms is slower) and its own unit.
const amount = computed(() => delta?._tag === 'amount'
  ? delta
  : null)
const isInverted = computed(() => amount.value ? amount.value.lowerIsBetter : inverted)
const showsSign = computed(() => showSign || !!amount.value || format.value !== 'number')
const unitSuffix = computed(() => amount.value?.unit
  ? ` ${amount.value.unit}`
  : '')
const isNew = computed(() => delta
  ? delta._tag === 'new'
  : isNewProp)
const autoLost = computed(() => !delta && autoLostProp)
const precision = computed(() => delta?._tag === 'points' || delta?._tag === 'amount'
  ? 'auto'
  : precisionProp)
const deltaText = computed(() => delta
  ? metricDeltaText(delta)
  : null)

// `2xs` and `xs` read the type seam (`--ui-trend-2xs-size`, `--ui-trend-xs-size`).
const sizes = {
  '2xs': 'ui-trend-2xs',
  'xs': 'ui-trend-xs',
  'sm': 'text-sm',
  'md': 'text-base',
  'lg': 'text-lg',
  'xl': 'text-xl',
} as const

// An unset prop takes the site's default. Nuxt SEO's app.config sets none, so
// its trends stay neutral (DESIGN.md, trend colour budget).
const siteColored = readDesignSystemConfig().trend?.colored ?? false
// A Delta inside its noise band stays neutral, even in the hero.
const isColored = computed(() => (coloredProp ?? siteColored) && !(delta && 'significant' in delta && !delta.significant))

const numericValue = computed(() => typeof value.value === 'string'
  ? Number.parseFloat(value.value)
  : value.value)

// Auto-detect "lost" state: percent format and value <= -100 means went to zero
const detectedLost = computed(() => autoLost.value && !isNew.value && !isLost && !isInverted.value && format.value === 'percent' && numericValue.value <= -100)

// The sign of the value as DISPLAYED. A change that rounds to zero at the
// display precision (0.04% at 1dp) is no change: a green "+0.0%" claimed one.
const trend = computed<-1 | 0 | 1>(() => {
  const v = numericValue.value
  if (!Number.isFinite(v) || Number(formatNum(Math.abs(v))) === 0)
    return 0
  return v > 0
    ? 1
    : -1
})

const clampsValue = computed(() => shouldClamp && format.value === 'percent')

const trendColor = computed(() => {
  const t = trend.value
  if (t === 0 || !isColored.value)
    return 'text-muted'
  const positive = isInverted.value
    ? t === -1
    : t === 1
  return positive ? 'text-success' : 'text-error'
})

const isClamped = computed(() => clampsValue.value && Math.abs(numericValue.value) > 999)

function resolveDecimals(abs: number): number {
  if (precision.value !== 'auto')
    return precision.value
  if (abs >= 10)
    return 1
  if (abs >= 1)
    return 2
  if (abs >= 0.1)
    return 3
  return 4
}

function formatNum(n: number): string {
  // A rank move always shows one decimal, as COPY.md's "up 2.0" does.
  if (format.value === 'positions')
    return n.toFixed(1)
  if (n % 1 === 0)
    return String(n)
  const fixed = n.toFixed(resolveDecimals(Math.abs(n)))
  return precision.value === 'auto'
    ? fixed.replace(/\.?0+$/, '') || '0'
    : fixed
}

function formatAbs(abs: number): string {
  return formatter && format.value === 'number'
    ? formatter(abs)
    : formatNum(abs)
}

const fullValue = computed(() => {
  const raw = numericValue.value
  if (format.value === 'positions') {
    return `${raw > 0
      ? 'Up'
      : 'Down'} ${formatNum(Math.abs(raw))} positions`
  }
  const signed = showsSign.value
  const sign = signed && raw > 0
    ? '+'
    : signed && raw < 0
      ? '-'
      : ''
  const abs = Math.abs(raw)
  const suffix = format.value === 'percent'
    ? '%'
    : format.value === 'points'
      ? ' percentage points'
      : unitSuffix.value
  return `${sign}${formatAbs(abs)}${suffix}`
})

const displayValue = computed(() => {
  const raw = numericValue.value
  if (format.value === 'positions') {
    return `${raw > 0
      ? 'up'
      : 'down'} ${formatNum(Math.abs(raw))}`
  }
  const v = clampsValue.value
    ? clamp(raw, -999, 999)
    : raw
  const abs = Math.abs(v)
  const signed = showsSign.value
  const sign = signed && v > 0
    ? '+'
    : signed && v < 0
      ? '-'
      : ''
  const suffix = format.value === 'percent'
    ? '%'
    : format.value === 'points'
      ? ' points'
      : unitSuffix.value
  return `${signed
    ? sign
    : v < 0
      ? '-'
      : ''}${formatAbs(abs)}${suffix}`
})

// The spoken and hover text: a Delta's full sentence, else the full unit.
const accessibleText = computed(() => {
  const text = deltaText.value?.title ?? (iconOnly
    ? `${trend.value === 1
      ? 'Up'
      : 'Down'} ${fullValue.value}`
    : format.value === 'points' || format.value === 'positions'
      ? fullValue.value
      : undefined)
  return note
    ? [text, note].filter(Boolean).join('. ')
    : text
})

const trendIcon = computed(() =>
  trend.value === 1
    ? 'arrow-up-right'
    : 'arrow-down-right',
)

const classes = computed(() => {
  return [
    trendColor.value,
    sizes[size as keyof typeof sizes],
  ]
})
</script>

<template>
  <!-- No comparison: a Delta of `none` says nothing. -->
  <template v-if="delta?._tag === 'none'" />
  <!-- NEW badge mode. Green only where trends take colour. -->
  <span
    v-else-if="isNew"
    data-ui="UiTrend"
    class="inline-flex items-center font-medium [text-transform:var(--ui-trend-badge-case,uppercase)] px-1.5 py-0.5 rounded"
    :class="[sizes[size as keyof typeof sizes], isColored ? 'bg-success/10 text-success' : 'bg-muted text-muted']"
    :title="deltaText?.title"
  >
    New
  </span>
  <!-- LOST badge mode (explicit or auto-detected from -100% change) -->
  <span v-else-if="isLost || detectedLost" data-ui="UiTrend" class="inline-flex items-center font-medium [text-transform:var(--ui-trend-badge-case,uppercase)] px-1.5 py-0.5 rounded bg-error/10 text-error" :class="sizes[size as keyof typeof sizes]">
    Lost
  </span>
  <!-- Zero trend — show dash -->
  <span v-else-if="trend === 0" data-ui="UiTrend" class="text-dimmed" :class="sizes[size as keyof typeof sizes]" role="img" aria-label="No change">—</span>
  <!-- Clamped trend — fun tag with tooltip for real value -->
  <span
    v-else-if="isClamped"
    data-ui="UiTrend"
    class="inline-flex items-center whitespace-nowrap leading-none font-semibold tracking-tight px-1.5 py-0.5 ml-1 rounded cursor-default"
    :class="[classes, isColored ? (trend === 1 ? 'bg-success/10' : 'bg-error/10') : 'bg-muted']"
    :title="fullValue"
  >
    {{ trend === 1 ? '10x+' : 'oof' }}
  </span>
  <!-- Standard trend mode -->
  <span
    v-else
    data-ui="UiTrend"
    class="inline-flex gap-px items-center whitespace-nowrap leading-none tabular-nums font-semibold tracking-tight ml-1"
    :class="classes"
    :title="accessibleText"
    :role="accessibleText ? 'img' : undefined"
    :aria-label="accessibleText"
  >
    <UiIcon
      v-if="iconOnly"
      :name="trendIcon"
      class="size-3 shrink-0"
      aria-hidden="true"
    />
    <template v-else>{{ displayValue }}</template>
  </span>
</template>
