<script setup lang="ts">
import { InsightsReportSchema } from '@unlighthouse/contracts/packs'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { formatInsightSavings, formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'

const props = defineProps<{ report: unknown, scanBase?: string }>()
const route = useRoute()
const { openInspect } = useRouteInspector()
const { affectedRouteLink, linksPending, linksError, refreshLinks } = useAffectedRouteLinks(() => props.scanBase)
const fallbackScanId = computed(() => routeParamString(route.params.scanId))

const report = computed(() => InsightsReportSchema.parse(props.report))
const expandedMetrics = ref(new Set<string>())
const INITIAL_METRIC_ROUTE_CAP = 3

const insightItems = computed(() =>
  (report.value.insights ?? []).map(insight => ({
    ...insight,
    value: insight.id,
    label: insight.title || insight.id,
  })),
)

function visibleSavings(totalSavings: Record<string, number | null | undefined>) {
  const entries = Object.entries(totalSavings)
  const nonZero = entries.filter(([, val]) => typeof val === 'number' && val > 0)
  return nonZero.length ? nonZero : entries
}

function metricGroupKey(insightId: string, metric: string): string {
  return `${insightId}:${metric}`
}

function visibleWorstRoutes(insightId: string, metric: string, routes: ReadonlyArray<{ url: string, savings: number }>) {
  if (expandedMetrics.value.has(metricGroupKey(insightId, metric)))
    return routes
  return routes.slice(0, INITIAL_METRIC_ROUTE_CAP)
}

function resolveRouteTarget(affected: string) {
  const link = affectedRouteLink(affected)
  return link
    ? targetFromScanRouteLink(link, fallbackScanId.value)
    : null
}

function buildSiblings(routes: ReadonlyArray<{ url: string }>) {
  const resolved = routes
    .map(item => resolveRouteTarget(item.url))
    .filter((target): target is NonNullable<typeof target> => target !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  return resolved.length ? resolved : undefined
}

function onRouteClick(event: MouseEvent, affected: string, allRoutes: ReadonlyArray<{ url: string }>) {
  if (!shouldOpenInSlideover(event))
    return
  const target = resolveRouteTarget(affected)
  if (!target)
    return
  event.preventDefault()
  openInspect({
    ...target,
    siblings: buildSiblings(allRoutes),
  })
}

function showMoreMetricRoutes(insightId: string, metric: string, routes: ReadonlyArray<{ url: string, savings: number }>) {
  const key = metricGroupKey(insightId, metric)
  const next = new Set(expandedMetrics.value)
  next.add(key)
  expandedMetrics.value = next

  const firstHidden = routes[INITIAL_METRIC_ROUTE_CAP]
  if (firstHidden) {
    const target = resolveRouteTarget(firstHidden.url)
    if (target) {
      openInspect({
        ...target,
        siblings: buildSiblings(routes),
      })
    }
  }
}
</script>

<template>
  <div class="space-y-4">
    <template v-if="report.insights?.length">
      <div class="text-xs text-muted tabular-nums">
        {{ report.insights.length }} insight{{ report.insights.length === 1 ? '' : 's' }}
      </div>

      <UiCard size="sm" flush>
        <QueryError v-if="linksError" :error="linksError" :on-retry="refreshLinks" class="px-3 pt-2 sm:px-4" />
        <p v-else-if="linksPending" role="status" class="px-3 pt-2 text-sm text-muted sm:px-4">
          Loading affected route links
        </p>
        <UAccordion
          :items="insightItems"
          type="multiple"
          class="w-full"
          :ui="{
            trigger: 'px-3 py-2.5 sm:px-4 focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented',
            content: 'px-3 pb-3 sm:px-4',
            label: 'min-w-0 flex-1',
            trailingIcon: 'shrink-0',
          }"
        >
          <template #default="{ item: insight }">
            <div class="flex flex-wrap items-center gap-2 text-left flex-1 min-w-0">
              <span class="text-sm font-medium truncate">{{ insight.title || insight.id }}</span>
              <div class="flex flex-wrap items-center gap-1">
                <UiChip v-for="[key, val] in visibleSavings(insight.totalSavings)" :key="key" purpose="tag" tabular>
                  {{ key }}: {{ formatInsightSavings(key, val) }}
                </UiChip>
              </div>
              <span class="text-xs text-muted shrink-0 ml-auto tabular-nums">
                {{ formatRouteCount(insight.routeCount) }}
              </span>
            </div>
          </template>
          <template #content="{ item: insight }">
            <div class="space-y-2 text-sm text-muted">
              <div v-for="(routes, metric) in insight.worstRoutesByMetric" v-show="routes?.length" :key="metric">
                <span class="text-xs font-medium text-default">{{ metric }}</span>
                <ul class="mt-0.5 font-mono text-xs space-y-0.5">
                  <li v-for="wr in visibleWorstRoutes(insight.id, String(metric), routes ?? [])" :key="wr.url">
                    <NuxtLink
                      v-if="affectedRouteLink(wr.url)"
                      :to="affectedRouteLink(wr.url)"
                      class="inline-flex min-h-11 items-center rounded-md px-2 py-1 break-all hover:bg-muted/50 hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-7"
                      @click="onRouteClick($event, wr.url, routes ?? [])"
                    >
                      {{ wr.url }}<span v-if="wr.savings && wr.savings > 0" class="ml-1.5 text-dimmed tabular-nums">· {{ formatInsightSavings(String(metric), wr.savings) }}</span>
                    </NuxtLink>
                    <span v-else class="block px-2 py-1 break-all">{{ wr.url }}<span v-if="wr.savings && wr.savings > 0" class="tabular-nums"> · {{ formatInsightSavings(String(metric), wr.savings) }}</span></span>
                  </li>
                  <li v-if="routes && routes.length > visibleWorstRoutes(insight.id, String(metric), routes).length">
                    <button
                      type="button"
                      class="inline-flex min-h-11 lg:min-h-7 items-center rounded-md px-2 py-1 font-sans text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
                      @click="showMoreMetricRoutes(insight.id, String(metric), routes)"
                    >
                      +{{ routes.length - visibleWorstRoutes(insight.id, String(metric), routes).length }} more
                    </button>
                  </li>
                </ul>
              </div>
            </div>
          </template>
        </UAccordion>
      </UiCard>
    </template>

    <UiEmptyState
      v-else
      icon="zap"
      title="0 performance insights across audited routes"
      description="No findings in available reports"
      compact
    />
  </div>
</template>
