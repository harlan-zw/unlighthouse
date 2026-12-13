<script setup lang="ts">
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import { CwvReportSchema } from '@unlighthouse/contracts/packs'
import { formatInsightSavings, formatRouteCount, performanceSourceDetails, performanceSourceLabel } from '~/features/scan/pack-presentation'

const props = defineProps<{ report: unknown, scanBase: string }>()

const { fmtMs } = createFormatters()

const report = computed(() => CwvReportSchema.parse(props.report))

function verdictColor(verdict: string | null) {
  if (verdict === 'good')
    return 'text-success'
  if (verdict === 'needsImprovement')
    return 'text-warning'
  if (verdict == null)
    return 'text-muted'
  return 'text-error'
}

function metricTooltip(m: ReturnType<typeof CwvReportSchema.parse>['metrics'][number]): string {
  const parts = [
    `p75 across ${m.coverage.analysed} of ${m.coverage.eligible} entries`,
    performanceSourceLabel(m.source),
  ]
  const details = m.sources.map(s => performanceSourceDetails(s).join(' · '))
  if (details.length)
    parts.push(...new Set(details))
  return parts.join('. ')
}

function metricSegments(m: ReturnType<typeof CwvReportSchema.parse>['metrics'][number]): SegmentedBarItem[] {
  return [
    {
      key: 'good',
      label: 'Good',
      value: m.distribution?.good ?? 0,
      color: semanticColors.success.color,
    },
    {
      key: 'needs',
      label: 'Needs improvement',
      value: m.distribution?.needsImprovement ?? 0,
      color: semanticColors.warning.color,
    },
    {
      key: 'poor',
      label: 'Poor',
      value: m.distribution?.poor ?? 0,
      color: semanticColors.error.color,
    },
  ]
}
</script>

<template>
  <div class="space-y-6">
    <div v-if="report.metrics?.length" class="grid gap-4 grid-cols-2 lg:grid-cols-4">
      <UiCard v-for="m in report.metrics" :key="m.metric" size="sm">
        <div class="space-y-3">
          <div class="flex items-center justify-between gap-2">
            <UiHelpLabel :text="m.metric?.toUpperCase() || ''" :tooltip="metricTooltip(m)" />
            <span class="text-xs text-muted tabular-nums">{{ m.coverage.analysed }}/{{ m.coverage.eligible }}</span>
          </div>
          <div class="flex items-baseline gap-2">
            <span class="numerals-display text-2xl" :class="verdictColor(m.verdict)">
              {{ m.metric === 'cls' ? formatMetricValue(m.p75, '') : fmtMs(m.p75) }}
            </span>
            <span class="text-xs text-muted">p75</span>
          </div>
          <UiSegmentedBar
            :segments="metricSegments(m)"
            height="xs"
            :show-legend="false"
            :label="`${m.metric?.toUpperCase()} distribution`"
            empty-title="No data"
          />
          <div v-if="m.coverage.analysed > 0" class="flex items-center justify-between text-xs text-muted tabular-nums">
            <span>{{ m.distribution?.good ?? 0 }} good</span>
            <span v-if="(m.distribution?.needsImprovement ?? 0) > 0" class="text-warning">{{ m.distribution?.needsImprovement }} warn</span>
            <span v-if="(m.distribution?.poor ?? 0) > 0" class="text-error">{{ m.distribution?.poor }} poor</span>
          </div>
        </div>
      </UiCard>
    </div>

    <UiCard v-if="report.topFixes?.length" size="sm" title="Lighthouse insights">
      <div class="space-y-3">
        <div v-for="fix in report.topFixes.slice(0, 10)" :key="`${fix.insight}:${fix.metric}`" class="flex items-start gap-3 p-3 border border-default rounded-lg">
          <div class="flex-1">
            <div class="text-sm font-medium">
              {{ fix.title || fix.insight }}
            </div>
            <div class="text-xs text-muted mt-0.5">
              {{ formatRouteCount(fix.routeCount) }} affected · {{ fix.metric.toUpperCase() }}
            </div>
          </div>
          <UiChip purpose="count">
            {{ formatInsightSavings(fix.metric, fix.maxImpactMs) }} max impact
          </UiChip>
        </div>
      </div>
    </UiCard>

    <UiEmptyState
      v-if="!report.metrics?.length && !report.topFixes?.length"
      icon="gauge"
      title="No performance metrics captured"
      description="Run another scan to collect performance metrics."
      compact
    />
  </div>
</template>
