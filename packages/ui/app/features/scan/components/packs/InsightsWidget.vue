<script setup lang="ts">
import { InsightsReportSchema } from '@unlighthouse/contracts/packs'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { formatInsightSavings, formatRouteCount } from '~/features/scan/pack-presentation'

const props = defineProps<{ report: unknown, scanBase?: string }>()
const { affectedRouteLink, linksPending, linksError, refreshLinks } = useAffectedRouteLinks(() => props.scanBase)

const report = computed(() => InsightsReportSchema.parse(props.report))

function visibleSavings(totalSavings: Record<string, number | null | undefined>) {
  const entries = Object.entries(totalSavings)
  const nonZero = entries.filter(([, val]) => typeof val === 'number' && val > 0)
  return nonZero.length ? nonZero : entries
}
</script>

<template>
  <div class="space-y-6">
    <UiCard v-if="report.insights?.length" size="sm">
      <QueryError v-if="linksError" :error="linksError" :on-retry="refreshLinks" />
      <p v-else-if="linksPending" role="status" class="pb-2 text-sm text-muted">
        Loading affected route links
      </p>
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-heading text-default flex items-center gap-2">
            Insights
            <UiChip purpose="count">
              {{ report.insights.length }}
            </UiChip>
          </h2>
          <UiHelpLabel
            text="Estimated savings"
            tooltip="Totals add estimates across URLs. Estimates across metrics are not additive."
          />
        </div>
      </template>
      <div class="space-y-3">
        <div v-for="insight in report.insights" :key="insight.id" class="p-3 border border-default rounded-lg">
          <div class="flex items-center justify-between gap-2">
            <div class="text-sm font-medium">
              {{ insight.title || insight.id }}
            </div>
            <UiChip purpose="count">
              {{ formatRouteCount(insight.routeCount) }}
            </UiChip>
          </div>
          <div class="flex gap-1 mt-2 flex-wrap">
            <UiChip v-for="[key, val] in visibleSavings(insight.totalSavings)" :key="key" purpose="tag">
              {{ key }}: {{ formatInsightSavings(key, val) }}
            </UiChip>
          </div>
          <div v-for="(routes, metric) in insight.worstRoutesByMetric" v-show="routes?.length" :key="metric" class="mt-2 text-sm text-muted">
            <span class="text-xs font-medium">{{ metric }}</span>
            <ul class="font-mono text-xs">
              <li v-for="wr in routes?.slice(0, 3)" :key="wr.url">
                <NuxtLink v-if="affectedRouteLink(wr.url)" :to="affectedRouteLink(wr.url)" class="inline-flex min-h-11 items-center break-all hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:min-h-6">
                  {{ wr.url }}
                </NuxtLink>
                <span v-else class="break-all">{{ wr.url }}</span>
                <span v-if="wr.savings && wr.savings > 0" class="tabular-nums"> · {{ formatInsightSavings(metric, wr.savings) }}</span>
              </li>
              <li v-if="routes && routes.length > 3">
                +{{ routes.length - 3 }} more
              </li>
            </ul>
          </div>
        </div>
      </div>
    </UiCard>

    <UiEmptyState
      v-else
      icon="zap"
      title="0 performance insights across audited routes"
      description="No findings in available reports"
      compact
    />
  </div>
</template>
