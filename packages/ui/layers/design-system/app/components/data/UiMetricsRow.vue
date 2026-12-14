<script setup lang="ts">
import type { MetricDelta } from '../../utils/metric-delta'
import { useId } from 'vue'
import { UiPopover } from '#components'
import { metricDeltaText } from '../../utils/metric-delta'

export interface MetricsRowItem {
  /** Stable id for the item. Defaults to `label`. */
  key?: string
  label: string
  /** The formatted value. `null` is unknown and renders a dash, never a zero. */
  value: string | null
  /**
   * CSS colour of the chart series this metric draws (`gscMetricColors.clicks.color`).
   * It renders the 2px line key, the same mark as the chart legend and the
   * toggle chip. Omit it for a metric that is not a chart series.
   */
  keyColor?: string
  /** A count beside the traffic metrics: one step smaller, never keyed. */
  minor?: boolean
  loading?: boolean
  /** The change against the comparison period. Absent or `none` shows nothing. */
  delta?: MetricDelta
}

/**
 * The comparison the deltas speak to. `label` is the one caption under the
 * row ("vs previous 28 days"); `since` completes each delta's spoken sentence
 * ("Down 17% from the previous 28 days").
 */
export interface MetricsRowComparison {
  label: string
  since: string
}

const { items, size = 'lg', comparison } = defineProps<{
  items: MetricsRowItem[]
  /** `md` steps the numbers down to sit level with a prominent title. */
  size?: 'md' | 'lg'
  comparison?: MetricsRowComparison
}>()

const slots = defineSlots<{
  /** Hover and focus detail for one item. Each item becomes a focusable trigger. */
  detail?: (props: { item: MetricsRowItem }) => unknown
}>()

const popoverId = useId()

// DESIGN.md hero gate: the primary zone makes at most four metric claims.
const MAX_CLAIMS = 4

function keyOf(item: MetricsRowItem) {
  return item.key ?? item.label
}

function valueClass(item: MetricsRowItem) {
  if (item.minor) {
    return size === 'md'
      ? 'text-base sm:text-lg font-semibold'
      : 'text-lg sm:text-xl font-semibold'
  }
  return size === 'md'
    ? 'text-lg sm:text-xl font-bold'
    : 'text-2xl sm:text-4xl font-bold'
}

function showsDelta(item: MetricsRowItem) {
  return !item.loading && item.value != null && !!item.delta && item.delta._tag !== 'none'
}

/** The whole claim in one name: "Clicks: 2.4K, down 17% from the previous 28 days". */
function accessibleName(item: MetricsRowItem) {
  if (item.loading)
    return `${item.label}: loading`
  if (item.value == null)
    return `${item.label}: unavailable`
  const change = showsDelta(item)
    ? metricDeltaText(item.delta!, comparison?.since)?.title
    : null
  return change
    ? `${item.label}: ${item.value}, ${change.charAt(0).toLowerCase()}${change.slice(1)}`
    : `${item.label}: ${item.value}`
}

// A detail trigger is a button, so its name must carry the whole claim and its
// text is hidden. Without one the text itself stays readable in browse mode.
function triggerAttrs(item: MetricsRowItem) {
  return slots.detail
    ? {
        'type': 'button',
        'aria-label': accessibleName(item),
        'aria-describedby': `${popoverId}-${keyOf(item)}`,
      }
    : {}
}
</script>

<template>
  <div data-testid="metrics-row" class="flex flex-col gap-2">
    <div class="grid grid-cols-2 gap-x-6 gap-y-4 sm:flex sm:flex-wrap sm:items-end sm:gap-x-10">
      <component
        :is="slots.detail ? UiPopover : 'div'"
        v-for="item in items.slice(0, MAX_CLAIMS)"
        :key="keyOf(item)"
        v-bind="slots.detail ? { mode: 'hover', role: 'tooltip', panelId: `${popoverId}-${keyOf(item)}`, content: { side: 'bottom' } } : {}"
        class="flex min-w-0"
      >
        <component
          :is="slots.detail ? 'button' : 'div'"
          v-bind="triggerAttrs(item)"
          :data-metric="keyOf(item)"
          class="flex min-w-0 flex-col gap-1 text-left tracking-data"
          :class="slots.detail && 'cursor-default rounded-sm min-h-11 sm:min-h-0 focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary'"
        >
          <span class="flex items-center gap-1.5 text-xs leading-4 text-muted whitespace-nowrap" :aria-hidden="slots.detail ? 'true' : undefined">
            <span
              v-if="item.keyColor && !item.minor"
              data-metric-key
              class="h-0.5 w-3.5 shrink-0 rounded-full"
              :style="{ backgroundColor: item.keyColor }"
            />
            {{ item.label }}
          </span>
          <span class="flex items-baseline gap-1 leading-none" :aria-hidden="slots.detail ? 'true' : undefined">
            <UiSkeleton
              v-if="item.loading"
              class="rounded"
              :class="item.minor ? 'h-6' : 'h-9'"
              :base="item.minor ? 48 : 80"
              :range="item.minor ? 20 : 40"
            />
            <span v-else-if="item.value == null" class="tracking-tight text-dimmed" :class="valueClass(item)" role="img" aria-label="Unavailable">&mdash;</span>
            <span v-else class="tracking-tight tabular-nums" :class="valueClass(item)">{{ item.value }}</span>
            <Transition
              enter-active-class="motion-safe:transition-opacity motion-safe:duration-200 ease-out"
              enter-from-class="motion-safe:opacity-0"
              leave-active-class="motion-safe:transition-opacity motion-safe:duration-150 ease-in"
              leave-to-class="motion-safe:opacity-0"
            >
              <UiTrend
                v-if="showsDelta(item)"
                :delta="item.delta"
                colored
                size="sm"
              />
            </Transition>
          </span>
        </component>
        <template v-if="slots.detail" #panel>
          <slot name="detail" :item="item" />
        </template>
      </component>
    </div>
    <p v-if="comparison && items.slice(0, MAX_CLAIMS).some(showsDelta)" data-metrics-comparison class="text-xs text-muted">
      {{ comparison.label }}
    </p>
  </div>
</template>
