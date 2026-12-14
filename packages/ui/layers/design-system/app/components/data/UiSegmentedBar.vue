<script lang="ts" setup>
import { useElementSize } from '@vueuse/core'
import { computed, ref, useTemplateRef } from 'vue'
import { formatGroupedNumber } from '../../composables/formatting'
import { roundedShareLabel, roundedShares } from '../../utils/number'

export interface SegmentedBarItem {
  key: string
  label: string
  value: number
  /** Optional pre-formatted value string (e.g. "33.7k"). */
  formattedValue?: string
  /** CSS color string (e.g. `gscDeviceColors.desktop.color` or `var(--ui-success)`). */
  color: string
  /** Optional Tailwind dot class matching `color`. */
  dotClass?: string
}

const {
  segments,
  height = 'sm',
  showLegend = true,
  interactive = true,
  selectable = false,
  loading = false,
  label = 'Distribution',
  format,
  emptyTitle = 'Not enough data to chart',
  emptyDescription,
  segmentLabel,
} = defineProps<{
  segments: readonly SegmentedBarItem[]
  /**
   * Strip track thickness. `lg` (16px) and `xl` (24px) are tall enough to
   * carry `segmentLabel` text inside a segment.
   */
  height?: 'xs' | 'sm' | 'md' | 'lg' | 'xl'
  /** Render the interactive horizontal legend below the strip. */
  showLegend?: boolean
  /** Highlight hovered segment and dim siblings. */
  interactive?: boolean
  /** Allow clicking a segment or legend chip to pin/filter it. */
  selectable?: boolean
  /** Cold-loading zero-CLS skeleton state. */
  loading?: boolean
  /** Accessible caption describing what the strip breaks down. */
  label?: string
  /** Format numeric values for tooltips and screen readers. */
  format?: (value: number) => string
  /** Title of the empty state, shown when there is nothing to draw. */
  emptyTitle?: string
  /** Optional next step under the empty title. */
  emptyDescription?: string
  /**
   * Text drawn inside each segment on an `lg` or `xl` track: its share, its
   * formatted value, or a caller's label. The tooltip and legend still carry
   * every figure, so a segment too narrow for its text simply omits it.
   */
  segmentLabel?: 'share' | 'value' | ((segment: SegmentedBarItem) => string)
}>()

const emit = defineEmits<{
  select: [key: string | null]
}>()

const selected = defineModel<string | null>('selected', { default: null })
const hovered = ref<string | null>(null)

const visibleSegments = computed(() => {
  const nonZero = segments.filter(s => Number.isFinite(s.value) && s.value > 0)
  const total = nonZero.reduce((sum, s) => sum + s.value, 0)
  if (!nonZero.length || total <= 0)
    return []
  const rounded = roundedShares(nonZero.map(s => s.value))
  return nonZero.map((s, i) => ({
    ...s,
    pct: (s.value / total) * 100,
    shareLabel: roundedShareLabel(rounded[i]!, s.value, nonZero.length > 1),
    displayValue: s.formattedValue ?? (format
      ? format(s.value)
      : formatGroupedNumber(s.value)),
  }))
})

const activeKey = computed(() => hovered.value ?? selected.value)

const trackHeightClass = computed(() => ({
  xs: 'h-1.5',
  sm: 'h-2',
  md: 'h-2.5',
  lg: 'h-4',
  xl: 'h-6',
}[height]))
// A pill shape suits a hairline strip. A tall track squares off so its
// segment text has room and the ends do not read as buttons.
const tallTrack = computed(() => height === 'lg' || height === 'xl')

// Segment text draws only where it fits whole: a clipped "410 …" reads worse
// than no text, and the tooltip and legend carry every figure. Before the
// track is measured (SSR), a segment needs 15% of the strip.
const track = useTemplateRef<HTMLElement>('track')
const { width: trackWidth } = useElementSize(track)
// 10px numerals advance about 6.2px; 8px of padding keeps text off the edges.
const GLYPH_PX = 6.2
const TEXT_PAD_PX = 8
function segmentText(seg: { pct: number, shareLabel: string, displayValue: string } & SegmentedBarItem): string {
  if (!segmentLabel || !tallTrack.value)
    return ''
  const text = segmentLabel === 'share'
    ? seg.shareLabel
    : segmentLabel === 'value'
      ? seg.displayValue
      : segmentLabel(seg)
  const fits = trackWidth.value > 0
    ? text.length * GLYPH_PX + TEXT_PAD_PX <= seg.pct / 100 * trackWidth.value
    : seg.pct >= 15
  return fits ? text : ''
}

function toggleSelect(key: string) {
  if (!selectable)
    return
  const next = selected.value === key
    ? null
    : key
  selected.value = next
  emit('select', next)
}
</script>

<template>
  <figure data-ui="UiSegmentedBar" class="min-w-0 space-y-2">
    <UiChartSkeleton v-if="loading" variant="strips" :height="68" />

    <template v-else-if="visibleSegments.length">
      <div
        ref="track"
        class="flex w-full items-stretch gap-0.5 overflow-hidden"
        :class="[trackHeightClass, tallTrack ? 'rounded-md' : 'rounded-full']"
        role="group"
        :aria-label="`${label}: ${visibleSegments.map(s => `${s.label} ${s.shareLabel}`).join(', ')}`"
      >
        <UiTooltip
          v-for="seg in visibleSegments"
          :key="seg.key"
          :title="seg.label"
          :description="`${seg.displayValue} (${seg.shareLabel})`"
          trigger-as="child"
          size="sm"
        >
          <button
            type="button"
            class="flex min-w-1 items-center justify-center overflow-hidden transition-opacity duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="[
              tallTrack ? 'rounded-[3px]' : 'rounded-full',
              selectable ? 'cursor-pointer' : 'cursor-default',
              interactive && activeKey && activeKey !== seg.key ? 'opacity-25' : '',
            ]"
            :style="{ flex: `${seg.pct} 0 0`, backgroundColor: seg.color }"
            :aria-label="`${seg.label}: ${seg.displayValue} (${seg.shareLabel})`"
            :aria-pressed="selectable ? selected === seg.key : undefined"
            @pointerenter="interactive && (hovered = seg.key)"
            @pointerleave="interactive && (hovered = null)"
            @focus="interactive && (hovered = seg.key)"
            @blur="interactive && (hovered = null)"
            @click="toggleSelect(seg.key)"
          >
            <span v-if="segmentText(seg)" class="numerals-display whitespace-nowrap text-mini font-semibold text-inverted" aria-hidden="true">{{ segmentText(seg) }}</span>
          </button>
        </UiTooltip>
      </div>

      <div v-if="showLegend" class="flex flex-wrap items-center gap-x-3 gap-y-1">
        <button
          v-for="seg in visibleSegments"
          :key="`leg-${seg.key}`"
          type="button"
          class="inline-flex items-center gap-1.5 rounded-md px-1 py-0.5 text-xs transition-opacity duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :class="[
            selectable ? 'cursor-pointer hover:bg-elevated' : 'cursor-default',
            interactive && activeKey && activeKey !== seg.key ? 'opacity-40' : '',
            interactive && activeKey === seg.key ? 'text-highlighted' : 'text-muted',
          ]"
          :aria-pressed="selectable ? selected === seg.key : undefined"
          @pointerenter="interactive && (hovered = seg.key)"
          @pointerleave="interactive && (hovered = null)"
          @focus="interactive && (hovered = seg.key)"
          @blur="interactive && (hovered = null)"
          @click="toggleSelect(seg.key)"
        >
          <span
            class="size-1.5 shrink-0 rounded-full"
            :class="seg.dotClass"
            :style="seg.dotClass ? undefined : { backgroundColor: seg.color }"
            aria-hidden="true"
          />
          <span class="truncate">{{ seg.label }}</span>
          <span class="font-medium tabular-nums text-highlighted">{{ seg.shareLabel }}</span>
        </button>
      </div>
    </template>

    <!-- No observation renders hollow: the strip keeps its height. -->
    <template v-else>
      <div class="w-full border border-dashed border-accented" :class="[trackHeightClass, tallTrack ? 'rounded-md' : 'rounded-full']" aria-hidden="true" />
      <p class="text-xs text-muted">
        {{ emptyTitle }}<span v-if="emptyDescription" class="text-dimmed"> {{ emptyDescription }}</span>
      </p>
    </template>

    <figcaption class="sr-only">
      {{ label }}
    </figcaption>
  </figure>
</template>
