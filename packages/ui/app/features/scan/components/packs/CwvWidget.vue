<script setup lang="ts">
import type { CwvFix } from '@unlighthouse/contracts/packs'
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import { CwvReportSchema } from '@unlighthouse/contracts/packs'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { formatInsightSavings, formatRouteCount, performanceSourceDetails, performanceSourceLabel } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'

const props = defineProps<{ report: unknown, scanBase: string }>()

const route = useRoute()
const router = useRouter()
const { openInspect } = useRouteInspector()
const { affectedRouteLink } = useAffectedRouteLinks(() => props.scanBase)
const { fmtMs } = createFormatters()

const report = computed(() => CwvReportSchema.parse(props.report))
const scanId = computed(() => routeParamString(route.params.scanId) ?? '')
const activeDevice = computed(() =>
  route.query.device === 'mobile' || route.query.device === 'desktop'
    ? route.query.device
    : undefined,
)
const expandedFixes = ref(new Set<string>())

function metricRoutesTo(metric: string) {
  const query: Record<string, string> = {
    sort: `${metric}:desc`,
  }
  if (activeDevice.value)
    query.device = activeDevice.value
  return {
    path: `${props.scanBase}/routes`,
    query,
  }
}

function onMetricCardClick(event: MouseEvent, metric: string) {
  if (event.target instanceof Element && event.target.closest('button, a'))
    return
  void router.push(metricRoutesTo(metric))
}

const insightsPackTo = computed(() => ({
  path: `${props.scanBase}/packs/insights`,
  query: activeDevice.value
    ? { device: activeDevice.value }
    : {},
}))

function fixKey(fix: CwvFix): string {
  return `${fix.insight}:${fix.metric}`
}

function isFixExpanded(fix: CwvFix): boolean {
  return expandedFixes.value.has(fixKey(fix))
}

function toggleFix(fix: CwvFix) {
  if (!fix.routes.length) {
    void router.push(insightsPackTo.value)
    return
  }
  const key = fixKey(fix)
  const next = new Set(expandedFixes.value)
  if (next.has(key))
    next.delete(key)
  else
    next.add(key)
  expandedFixes.value = next
}

function fallbackPath(urlOrPath: string): string {
  try {
    return overviewRoutePath(urlOrPath)
  }
  catch {
    return urlOrPath
  }
}

function routeToLink(urlOrPath: string): string {
  return affectedRouteLink(urlOrPath) ?? scanRouteLink(
    props.scanBase,
    fallbackPath(urlOrPath),
    activeDevice.value,
    urlOrPath.startsWith('http')
      ? urlOrPath
      : undefined,
  )
}

function resolveTarget(urlOrPath: string) {
  const link = routeToLink(urlOrPath)
  const parsed = targetFromScanRouteLink(link, scanId.value)
  if (parsed)
    return parsed
  if (!scanId.value)
    return null
  return {
    scanId: scanId.value,
    path: fallbackPath(urlOrPath),
    url: urlOrPath.startsWith('http')
      ? urlOrPath
      : undefined,
    device: activeDevice.value,
  }
}

function onFixRouteClick(event: MouseEvent, urlOrPath: string, allRoutes: readonly string[]) {
  if (!shouldOpenInSlideover(event))
    return
  const target = resolveTarget(urlOrPath)
  if (!target)
    return
  event.preventDefault()
  const siblings = allRoutes
    .map(r => resolveTarget(r))
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  openInspect({
    ...target,
    siblings: siblings.length ? siblings : undefined,
  })
}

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
  <div class="space-y-4">
    <div v-if="report.metrics?.length" class="grid gap-3 grid-cols-2 lg:grid-cols-4">
      <UiCard
        v-for="m in report.metrics"
        :key="m.metric"
        size="sm"
        class="cursor-pointer transition-colors hover:border-accented"
        @click="onMetricCardClick($event, m.metric)"
      >
        <div class="space-y-2">
          <div class="flex items-center justify-between gap-2">
            <UiHelpLabel :text="m.metric?.toUpperCase() || ''" :tooltip="metricTooltip(m)" />
            <NuxtLink
              :to="metricRoutesTo(m.metric)"
              class="inline-flex items-center gap-1 text-xs text-muted tabular-nums hover:text-default hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
              :aria-label="`View routes sorted by ${m.metric.toUpperCase()}`"
            >
              {{ m.coverage.analysed }}/{{ m.coverage.eligible }}
              <UiIcon name="arrow-up-right" class="size-3" />
            </NuxtLink>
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

    <UiCard v-if="report.topFixes?.length" size="sm" flush title="Lighthouse insights" title-tag="h2">
      <div class="divide-y divide-default">
        <div
          v-for="fix in report.topFixes.slice(0, 10)"
          :key="fixKey(fix)"
          class="px-3 py-1.5 sm:px-4"
        >
          <button
            type="button"
            class="flex w-full min-h-11 lg:min-h-8 items-center justify-between gap-3 rounded-md px-1.5 -mx-1.5 py-1 text-left hover:bg-elevated/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
            :aria-expanded="fix.routes.length ? isFixExpanded(fix) : undefined"
            @click="toggleFix(fix)"
          >
            <div class="min-w-0 flex-1 flex items-center gap-2">
              <UiIcon
                v-if="fix.routes.length"
                name="chevron-right"
                class="size-3.5 shrink-0 text-muted transition-transform"
                :class="{ 'rotate-90': isFixExpanded(fix) }"
                aria-hidden="true"
              />
              <span class="text-sm font-medium truncate">{{ fix.title || fix.insight }}</span>
              <span class="text-xs text-muted shrink-0 tabular-nums">{{ formatRouteCount(fix.routeCount) }} · {{ fix.metric.toUpperCase() }}</span>
            </div>
            <UiChip purpose="count" tabular class="shrink-0">
              {{ formatInsightSavings(fix.metric, fix.maxImpactMs) }} max
            </UiChip>
          </button>

          <div v-if="isFixExpanded(fix) && fix.routes.length" class="mt-1.5 ml-6 space-y-1 pb-1">
            <ul class="space-y-0.5 font-mono text-xs text-muted">
              <li v-for="r in fix.routes" :key="r">
                <NuxtLink
                  :to="routeToLink(r)"
                  class="inline-flex min-h-11 items-center break-all hover:text-default hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:min-h-6"
                  @click="onFixRouteClick($event, r, fix.routes)"
                >
                  {{ fallbackPath(r) }}
                </NuxtLink>
              </li>
            </ul>
            <div class="flex items-center justify-between gap-2 text-xs">
              <span v-if="fix.routeCount > fix.routes.length" class="text-dimmed tabular-nums">
                +{{ fix.routeCount - fix.routes.length }} more
              </span>
              <NuxtLink :to="insightsPackTo" class="inline-flex items-center gap-1 text-muted hover:text-default hover:underline ml-auto">
                Open Insights pack
                <UiIcon name="arrow-up-right" class="size-3" />
              </NuxtLink>
            </div>
          </div>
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
