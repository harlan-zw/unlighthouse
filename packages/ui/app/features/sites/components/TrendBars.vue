<script setup lang="ts">
import type { ObservedPoint, TrendSeries } from '~/features/sites/trend-presentation'
import { observedPoints } from '~/features/sites/trend-presentation'

// One bar per scan, one row per measure. Rows on a shared scale stay comparable.
export interface TrendBarSeries extends TrendSeries {
  format?: (value: number) => string
  isPoor?: (value: number) => boolean
}

const { series, label, max, releases } = defineProps<{
  series: TrendBarSeries[]
  /** Caption of the data table behind the bars. */
  label: string
  /** Shared top of the scale, such as 100 for scores. Each row scales alone without it. */
  max?: number
  /** Release per scan time. */
  releases?: ReadonlyMap<number, string>
}>()

const TRACK = 40
/** Few scans get wide columns, many scans get narrow ones. */
const RUN = 300
const COLUMN = { min: 9, max: 30 }
// UiSparkColumns reads anything below 1 as 1, which would flatten CLS.
const PRECISION = 1000

const { fmtTimestamp } = createFormatters()
const hovered = ref<{ row: number, index: number } | null>(null)

const rows = computed(() => series.map((item, row) => {
  const points = observedPoints(item.points)
  const peak = Math.max(...points.map(point => point.v), 0)
  const index = hovered.value?.row === row
    ? hovered.value.index
    : points.length - 1
  return {
    ...item,
    points,
    width: points.length * Math.min(COLUMN.max, Math.max(COLUMN.min, RUN / points.length)),
    height: max && peak
      ? Math.max(2, Math.round(TRACK * Math.min(1, peak / max)))
      : TRACK,
    point: points[index] as ObservedPoint | undefined,
    isHovered: hovered.value?.row === row,
    latestPoor: Boolean(points.length && item.isPoor?.(points.at(-1)!.v)),
  }
}))

const times = computed(() => [
  ...new Set(series.flatMap(item => observedPoints(item.points).map(point => point.t))),
].sort((a, b) => a - b))

function text(item: TrendBarSeries, value: number): string {
  return item.format?.(value) ?? String(Math.round(value))
}

function deltaText(item: TrendBarSeries, delta: number | null): string {
  if (delta == null)
    return 'First scan'
  if (delta === 0)
    return 'No change'
  return `${delta > 0
    ? '+'
    : '−'}${text(item, Math.abs(delta))}`
}

function onScrub(row: number, index: number | null) {
  hovered.value = index == null
    ? null
    : { row, index }
}
</script>

<template>
  <div class="relative">
    <ul class="divide-y divide-default">
      <li
        v-for="(row, i) in rows"
        :key="row.label"
        class="grid grid-cols-[1fr_auto] items-center gap-x-6 gap-y-2 py-4 first:pt-1 last:pb-1 sm:grid-cols-[11rem_1fr_auto]"
      >
        <span class="flex min-w-0 items-center gap-2 text-sm text-default">
          <CategorySpark v-if="row.category" :category="row.category" :size="14" />
          <span class="min-w-0">{{ row.label }}</span>
        </span>
        <div class="flex items-end max-sm:order-last max-sm:col-span-2" :style="{ height: `${TRACK}px` }">
          <UiSparkColumns
            :data="row.points.map(point => point.v * PRECISION)"
            :columns="row.points.length"
            :width="row.width"
            :height="row.height"
            :tone="row.latestPoor ? 'error' : 'neutral'"
            interactive
            class="max-w-full"
            @scrub="onScrub(i, $event)"
          />
        </div>
        <div v-if="row.point" class="min-w-24 text-right">
          <p class="text-site" :class="row.isPoor?.(row.point.v) ? 'text-error' : 'text-highlighted'">
            {{ text(row, row.point.v) }}
          </p>
          <p class="mt-0.5 text-xs text-muted">
            <template v-if="row.isHovered">
              {{ fmtTimestamp(row.point.t, 'short') }}<template v-if="releases?.get(row.point.t)">
                , {{ releases.get(row.point.t) }}
              </template>
            </template>
            <template v-else>
              {{ deltaText(row, row.point.delta) }}
            </template>
          </p>
        </div>
      </li>
    </ul>
    <UiChartDataReveal>
      <table>
        <caption>{{ label }}</caption>
        <thead>
          <tr>
            <th scope="col">
              Measure
            </th>
            <th v-for="t in times" :key="t" scope="col">
              {{ fmtTimestamp(t, 'short') }}<template v-if="releases?.get(t)">
                , {{ releases.get(t) }}
              </template>
            </th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="row in rows" :key="row.label">
            <th scope="row">
              {{ row.label }}
            </th>
            <td v-for="t in times" :key="t">
              {{ row.points.some(point => point.t === t) ? text(row, row.points.find(point => point.t === t)!.v) : 'No data' }}
            </td>
          </tr>
        </tbody>
      </table>
    </UiChartDataReveal>
  </div>
</template>
