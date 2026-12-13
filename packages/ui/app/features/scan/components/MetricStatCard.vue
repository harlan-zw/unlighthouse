<script setup lang="ts">
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import { metricStats } from '~/features/scan/metric-stats'
import { formatRouteCount } from '~/features/scan/pack-presentation'

const props = defineProps<{
  label: string
  hint?: string
  values: Array<number | null | undefined>
  thresholds: readonly [number, number]
  format: (v: number) => string
}>()

const stats = computed(() => metricStats(props.values))

const distributionSegments = computed<SegmentedBarItem[]>(() => {
  const counts = { good: 0, average: 0, poor: 0 }
  for (const v of props.values) {
    const band = bandFromBounds(v ?? null, props.thresholds[0], props.thresholds[1])
    if (band)
      counts[band]++
  }
  return [
    {
      key: 'good',
      label: 'Good',
      value: counts.good,
      color: semanticColors.success.color,
    },
    {
      key: 'needs',
      label: 'Needs improvement',
      value: counts.average,
      color: semanticColors.warning.color,
    },
    {
      key: 'poor',
      label: 'Poor',
      value: counts.poor,
      color: semanticColors.error.color,
    },
  ]
})

function zoneText(v: number | null): string {
  switch (bandFromBounds(v, props.thresholds[0], props.thresholds[1])) {
    case 'good': return 'text-success'
    case 'average': return 'text-warning'
    case 'poor': return 'text-error'
    default: return 'text-muted'
  }
}

const statCols = computed(() => {
  const s = stats.value
  if (!s)
    return []
  return [
    {
      label: 'Median',
      val: props.format(s.median),
    },
    {
      label: 'Avg',
      val: props.format(s.avg),
    },
    {
      label: 'Min',
      val: props.format(s.min),
    },
    {
      label: 'Max',
      val: props.format(s.max),
    },
    {
      label: 'P75',
      val: props.format(s.p75),
    },
    {
      label: 'P95',
      val: props.format(s.p95),
    },
  ]
})
</script>

<template>
  <UiCard size="sm" class="@container">
    <div class="flex items-center justify-between">
      <span class="text-label text-muted">{{ label }}</span>
      <span v-if="stats" class="text-xs text-muted tabular-nums">{{ formatRouteCount(stats.count) }}</span>
    </div>

    <template v-if="stats">
      <div class="mt-1 flex items-baseline gap-2">
        <span class="numerals-display text-2xl" :class="zoneText(stats.p75)">{{ format(stats.p75) }}</span>
        <span class="text-label text-muted">p75</span>
      </div>

      <UiSegmentedBar class="mt-3" height="xs" :segments="distributionSegments" :label="`${label} distribution`" />

      <div class="mt-3 grid grid-cols-3 gap-2 border-t border-default pt-2 @min-[24rem]:grid-cols-6">
        <div v-for="c in statCols" :key="c.label" class="min-w-0 text-center">
          <div class="text-xs text-muted">
            {{ c.label }}
          </div>
          <div class="numerals-display text-xs mt-0.5 break-words">
            {{ c.val }}
          </div>
        </div>
      </div>
    </template>

    <div v-else class="py-6 text-center text-xs text-muted">
      No data
    </div>
  </UiCard>
</template>
