<script setup lang="ts">
import type { VizColor } from '../../composables/dataVizColors'
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { metricIcon, vizBgColor, vizColorMap } from '../../composables/dataVizColors'
import { usePortfolioChartSync } from '../../composables/usePortfolioChartSync'

export interface MetricToggleOption {
  key: string
  label: string
  color: string
  icon?: string
  /** What this metric means, shown on hover/focus. Icon-only toggles are unreadable without it. */
  tooltip?: string
  special?: boolean
}

const { options, iconOnly = false, chip = false, allowEmpty = false, colors, compare = false } = defineProps<{
  options: MetricToggleOption[]
  /** Render icons only (no labels) in a tighter bordered segment. Label moves to a tooltip/aria. */
  iconOnly?: boolean
  /**
   * Labelled chips that double as the chart legend. A selected chip takes its
   * metric identity colour and a solid swatch; an unselected chip is neutral
   * with its icon and label. At least one chip stays selected unless `allowEmpty`.
   */
  chip?: boolean
  /** Allow toggling every chip off (for facet filters that support an empty selection). */
  allowEmpty?: boolean
  /**
   * Metric identity map for `chip` (`gscMetricColors`, `analyticsMetricColors`,
   * `cwvMetricColors`, `indexingVizColors`). A key outside the map is not a
   * chart series: it selects neutrally and keeps its icon.
   */
  colors?: Record<string, VizColor>
  /** A comparison period is drawn: selected chips add the dashed tail. */
  compare?: boolean
}>()

const emit = defineEmits<{
  toggle: [key: string]
}>()

const modelValue = defineModel<string[]>({ required: true })
const portfolioSync = usePortfolioChartSync()

function onChipHighlight(opt: MetricToggleOption, active: boolean) {
  if (!chip || !portfolioSync)
    return
  if (active && isActive(opt.key) && identity(opt))
    portfolioSync.setIsolatedSeries(opt.key)
  else if (!active && portfolioSync.isolatedSeries.value === opt.key)
    portfolioSync.setIsolatedSeries(null)
}

function onUpdate(value: unknown) {
  const next = Array.isArray(value)
    ? value.filter(v => typeof v === 'string')
    : []
  // A chip row is the legend: an empty one would leave the chart with no series.
  if (chip && !allowEmpty && next.length === 0)
    return
  // Surface the single key that flipped so consumers can react per-metric.
  const changed = next.find(k => !modelValue.value.includes(k))
    ?? modelValue.value.find(k => !next.includes(k))
  if (changed)
    emit('toggle', changed)
  modelValue.value = next
}

function isActive(key: string) {
  return modelValue.value.includes(key)
}

// One glyph per metric everywhere: the identity map wins over an option's own
// (often raw upstream) icon id.
function iconFor(opt: MetricToggleOption) {
  return metricIcon(opt.key) ?? opt.icon
}

function identity(opt: MetricToggleOption): VizColor | undefined {
  return colors ? colors[opt.key] : vizColorMap[opt.color]
}

function chipClass(opt: MetricToggleOption) {
  if (!isActive(opt.key))
    return 'border-default text-muted hover:text-default hover:border-accented'
  return [
    'border-accented text-default',
    identity(opt)
      ? ''
      : 'bg-elevated',
  ]
}

// The chip is the chart's legend, so it paints from the same `color` field the
// chart lines draw with. The Tailwind `dot`/`bg` classes resolve to a
// slightly different shade, which made a chip and its line disagree.
function swatchStyle(opt: MetricToggleOption) {
  const id = identity(opt)
  return id
    ? { backgroundColor: id.color }
    : undefined
}
function chipStyle(opt: MetricToggleOption) {
  const id = identity(opt)
  return chip && id && isActive(opt.key)
    ? { backgroundColor: `color-mix(in oklab, ${id.color} 15%, transparent)` }
    : undefined
}

function itemClass(opt: MetricToggleOption) {
  if (iconOnly) {
    return [
      'justify-center size-[36px] sm:size-[26px] rounded-[6px]',
      isActive(opt.key)
        ? 'bg-default text-highlighted shadow-sm'
        : 'text-dimmed hover:text-default',
    ]
  }
  if (chip) {
    return [
      'shrink-0 gap-1.5 px-2.5 min-h-11 sm:min-h-0 sm:h-7 text-xs rounded-lg border whitespace-nowrap',
      chipClass(opt),
    ]
  }
  return [
    'gap-1.5 px-2 py-1 min-h-11 sm:min-h-0 text-mini rounded-md border',
    isActive(opt.key)
      ? 'border-accented bg-elevated text-default'
      : 'border-transparent text-dimmed hover:text-muted hover:bg-accented',
  ]
}
</script>

<template>
  <ToggleGroupRoot
    :model-value="modelValue"
    type="multiple"
    :class="iconOnly ? 'flex items-center gap-0.5 p-[3px] rounded-lg bg-[var(--ui-bg-elevated)]/60 border border-default' : (chip ? 'flex items-center gap-1.5' : 'flex gap-1')"
    @update:model-value="onUpdate"
  >
    <!-- `triggerAs="child"` keeps the toggle itself the trigger — an extra
         wrapper span would break the segment's flex row and the hit area.
         A chip already shows its label, so it only tooltips a description. -->
    <UiTooltip
      v-for="opt in options"
      :key="opt.key"
      :title="opt.label"
      :description="opt.tooltip"
      :text="opt.tooltip ? undefined : opt.label"
      :disabled="chip && !opt.tooltip"
      trigger-as="child"
      size="sm"
    >
      <ToggleGroupItem
        :value="opt.key"
        as-child
      >
        <button
          type="button"
          class="cursor-pointer inline-flex items-center font-medium transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :class="[itemClass(opt), opt.special && !isActive(opt.key) && 'ring-1 ring-[var(--ui-primary)]/50']"
          :style="chipStyle(opt)"
          :aria-label="`Toggle ${opt.label}`"
          @pointerenter="onChipHighlight(opt, true)"
          @pointerleave="onChipHighlight(opt, false)"
          @focus="onChipHighlight(opt, true)"
          @blur="onChipHighlight(opt, false)"
        >
          <!-- Consumer-rendered glyph (e.g. `UiSeverityMarker`) takes priority
               even in `chip` mode so facet chips keep their semantic marker. -->
          <slot v-if="$slots.icon" name="icon" :option="opt" :active="isActive(opt.key)" />
          <!-- Chip legend swatch: the series stroke, plus the dashed previous
               period tail while a comparison is drawn. -->
          <span
            v-else-if="chip && isActive(opt.key) && identity(opt)"
            class="flex items-center gap-0.5 shrink-0"
            aria-hidden="true"
          >
            <span class="h-0.5 w-2.5 rounded-full" :style="swatchStyle(opt)" />
            <template v-if="compare">
              <span class="h-0.5 w-1 rounded-full opacity-60" :style="swatchStyle(opt)" />
              <span class="h-0.5 w-1 rounded-full opacity-60" :style="swatchStyle(opt)" />
            </template>
          </span>
          <template v-else>
            <UiIcon v-if="iconFor(opt)" :name="iconFor(opt)!" class="size-3.5 shrink-0" aria-hidden="true" />
            <span
              v-else
              class="size-1.5 rounded-full shrink-0 transition-colors duration-150"
              :class="isActive(opt.key) ? vizBgColor(opt.color) : 'bg-muted'"
            />
          </template>
          <template v-if="!iconOnly">
            <slot name="label" :option="opt" :active="isActive(opt.key)">
              {{ opt.label }}
            </slot>
          </template>
        </button>
      </ToggleGroupItem>
    </UiTooltip>
  </ToggleGroupRoot>
</template>
