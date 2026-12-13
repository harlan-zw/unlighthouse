<script setup lang="ts">
import type { UiStatProps } from '#layers/design-system/app/shared/stat'
import { AgenticBrowsingReportSchema } from '@unlighthouse/contracts/packs'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'

const props = defineProps<{ report: unknown, scanBase?: string }>()
const route = useRoute()
const { openInspect } = useRouteInspector()
const { affectedRouteLink, linksPending, linksError, refreshLinks } = useAffectedRouteLinks(() => props.scanBase)
const fallbackScanId = computed(() => routeParamString(route.params.scanId))

const report = computed(() => AgenticBrowsingReportSchema.parse(props.report))
const expandedRouteAudits = ref(new Set<string>())
const INITIAL_ROUTE_CAP = 10

const hasApplicableChecks = computed(() => {
  const r = report.value
  return (r.findings?.some(f => f.auditId !== 'cumulative-layout-shift' && f.routeCount > 0) ?? false)
    || (r.llmsTxt != null && r.llmsTxt.status !== 'unknown')
    || Boolean(r.webmcp?.hasRegisteredTools)
})

function severityIcon(severity: string) {
  if (severity === 'pass')
    return 'success'
  if (severity === 'warn')
    return 'warning'
  return 'error'
}

function severityColor(severity: string) {
  if (severity === 'pass')
    return 'text-muted'
  if (severity === 'warn')
    return 'text-warning'
  return 'text-error'
}

const findingItems = computed(() =>
  (report.value?.findings ?? []).map(f => ({
    ...f,
    value: f.auditId,
    disabled: f.routeCount === 0,
    ui: f.routeCount === 0
      ? { trailingIcon: 'hidden', trigger: 'cursor-default opacity-75' }
      : undefined,
  })),
)

function visibleFailingRoutes(finding: { auditId: string, failingRoutes: string[] }): string[] {
  if (expandedRouteAudits.value.has(finding.auditId))
    return finding.failingRoutes
  return finding.failingRoutes.slice(0, INITIAL_ROUTE_CAP)
}

function resolveRouteTarget(affected: string) {
  const link = affectedRouteLink(affected)
  return link
    ? targetFromScanRouteLink(link, fallbackScanId.value)
    : null
}

function buildSiblings(routes: readonly string[]) {
  const resolved = routes
    .map(r => resolveRouteTarget(r))
    .filter((target): target is NonNullable<typeof target> => target !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  return resolved.length ? resolved : undefined
}

function onRouteClick(event: MouseEvent, affected: string, allRoutes: readonly string[]) {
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

function showMoreRoutes(finding: { auditId: string, failingRoutes: string[] }) {
  if (finding.failingRoutes.length > INITIAL_ROUTE_CAP && !expandedRouteAudits.value.has(finding.auditId)) {
    const next = new Set(expandedRouteAudits.value)
    next.add(finding.auditId)
    expandedRouteAudits.value = next
    const firstHidden = finding.failingRoutes[INITIAL_ROUTE_CAP]
    if (firstHidden) {
      const target = resolveRouteTarget(firstHidden)
      if (target) {
        openInspect({
          ...target,
          siblings: buildSiblings(finding.failingRoutes),
        })
      }
    }
    return
  }
  const first = finding.failingRoutes[0]
  if (first) {
    const target = resolveRouteTarget(first)
    if (target) {
      openInspect({
        ...target,
        siblings: buildSiblings(finding.failingRoutes),
      })
    }
  }
}

function fractionClass(passed: number | undefined, total: number | undefined): string {
  if (!total)
    return 'text-muted'
  switch (scoreBand(passed != null
    ? passed / total
    : null)) {
    case 'good': return 'text-default'
    case 'average': return 'text-warning'
    default: return 'text-error'
  }
}

function llmsLabel(status: string | undefined): string {
  switch (status) {
    case 'present': return 'Present'
    case 'missing': return 'Missing'
    case 'invalid': return 'Invalid'
    case 'fetch-failed': return 'Fetch failed'
    default: return 'Unknown'
  }
}

const headlineStats = computed<UiStatProps[]>(() => [
  {
    title: 'Routes analysed',
    value: report.value.routesAnalysed ?? 0,
    animatedValue: false,
  },
  {
    title: 'Passed checks',
    value: report.value.totalChecks
      ? `${report.value.passedChecks ?? 0}/${report.value.totalChecks}`
      : '—',
    valueClass: fractionClass(report.value.passedChecks, report.value.totalChecks),
    animatedValue: false,
  },
  {
    title: 'llms.txt',
    value: llmsLabel(report.value.llmsTxt?.status),
    animatedValue: false,
  },
  {
    title: 'Registered tools',
    value: report.value.webmcp?.registeredToolCount ?? report.value.webmcp?.routesWithTools ?? 0,
    animatedValue: false,
  },
])
</script>

<template>
  <div class="space-y-4">
    <template v-if="!hasApplicableChecks">
      <UiEmptyState
        icon="bot"
        :title="`No agentic-browsing checks applied across ${formatRouteCount(report.routesAnalysed ?? 0)}`"
        description="This scan ran without llms.txt or WebMCP audit results."
        compact
      />
      <div v-if="findingItems.length" class="rounded-lg border border-default bg-default px-3 py-2 sm:px-4">
        <UiDisclosure label="Checked rules" :count="findingItems.length">
          <ul class="divide-y divide-default text-sm">
            <li v-for="finding in findingItems" :key="finding.auditId" class="flex items-center justify-between py-2">
              <span class="font-mono text-xs text-muted">{{ finding.title || finding.auditId }}</span>
              <span class="text-xs text-dimmed">Not applicable</span>
            </li>
          </ul>
        </UiDisclosure>
      </div>
    </template>

    <template v-else>
      <UiStats variant="card" :data="headlineStats" />

      <UiCard v-if="report.llmsTxt || report.webmcp" size="sm">
        <div class="grid gap-4 sm:grid-cols-2 sm:divide-x sm:divide-default">
          <div v-if="report.llmsTxt" class="space-y-2">
            <h3 class="text-label text-muted">
              llms.txt
            </h3>
            <dl class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Valid
                </dt>
                <dd class="tabular-nums font-medium">
                  {{ report.llmsTxt.validRoutes }}
                </dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Invalid
                </dt>
                <dd class="tabular-nums font-medium" :class="report.llmsTxt.invalidRoutes > 0 ? 'text-error' : undefined">
                  {{ report.llmsTxt.invalidRoutes }}
                </dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Missing
                </dt>
                <dd class="tabular-nums font-medium">
                  {{ report.llmsTxt.missingRoutes }}
                </dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Fetch failed
                </dt>
                <dd class="tabular-nums font-medium" :class="report.llmsTxt.fetchFailedRoutes > 0 ? 'text-error' : undefined">
                  {{ report.llmsTxt.fetchFailedRoutes }}
                </dd>
              </div>
            </dl>
          </div>

          <div v-if="report.webmcp" class="space-y-2 sm:pl-4">
            <h3 class="text-label text-muted">
              WebMCP
            </h3>
            <dl class="grid grid-cols-2 gap-x-4 gap-y-1.5 text-xs">
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Tools
                </dt>
                <dd class="font-medium">
                  {{ report.webmcp.supported === false ? 'Unsupported' : report.webmcp.hasRegisteredTools ? 'Yes' : 'None' }}
                </dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Missing annotations
                </dt>
                <dd class="tabular-nums font-medium">
                  {{ report.webmcp.routesMissingFormAnnotations ?? 0 }}
                </dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  Schema valid
                </dt>
                <dd class="font-medium">
                  {{ report.webmcp.schemaValid ? 'Yes' : report.webmcp.schemaValid === false ? 'No' : '—' }}
                </dd>
              </div>
              <div class="flex items-baseline justify-between gap-2">
                <dt class="text-muted">
                  CLS stable
                </dt>
                <dd class="tabular-nums font-medium">
                  {{ `${report.stability?.passingCount ?? 0}/${report.stability?.routeCount ?? 0}` }}
                </dd>
              </div>
            </dl>
          </div>
        </div>
      </UiCard>

      <UiCard v-if="report.findings?.length" size="sm" flush>
        <template #header>
          <h2 class="text-heading text-default flex items-center gap-2">
            Audit Findings
            <UiChip purpose="count">
              {{ report.findings.length }}
            </UiChip>
          </h2>
        </template>
        <QueryError v-if="linksError" :error="linksError" :on-retry="refreshLinks" class="px-3 pt-2 sm:px-4" />
        <p v-else-if="linksPending" role="status" class="px-3 pt-2 text-sm text-muted sm:px-4">
          Loading affected route links
        </p>
        <UAccordion
          :items="findingItems"
          type="multiple"
          class="w-full"
          :ui="{
            trigger: 'px-3 py-2.5 sm:px-4 focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented',
            content: 'px-3 pb-3 sm:px-4',
            label: 'min-w-0 flex-1',
            trailingIcon: 'shrink-0',
          }"
        >
          <template #default="{ item: finding }">
            <div class="flex items-center gap-3 text-left flex-1 min-w-0 text-sm">
              <UiIcon :name="finding.routeCount === 0 ? 'minus' : severityIcon(finding.severity)" :class="finding.routeCount === 0 ? 'text-muted' : severityColor(finding.severity)" class="size-4 shrink-0" />
              <span class="truncate">{{ finding.title || finding.auditId }}</span>
              <UiChip purpose="count" tabular class="ml-auto shrink-0">
                {{ finding.routeCount === 0 ? 'Not applicable' : `${finding.passingRouteCount}/${finding.routeCount} pass` }}
              </UiChip>
            </div>
          </template>
          <template #content="{ item: finding }">
            <div v-if="finding.failingRoutes?.length" class="text-sm text-muted">
              Failing routes:
              <ul class="mt-1 space-y-0.5 font-mono text-xs">
                <li v-for="r in visibleFailingRoutes(finding)" :key="r">
                  <NuxtLink
                    v-if="affectedRouteLink(r)"
                    :to="affectedRouteLink(r)"
                    class="flex min-h-11 items-center rounded-md px-2 py-1 break-all hover:bg-muted/50 hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-7"
                    @click="onRouteClick($event, r, finding.failingRoutes)"
                  >
                    {{ r }}
                  </NuxtLink>
                  <span v-else class="block px-2 py-1 break-all">{{ r }}</span>
                </li>
                <li v-if="(finding.routeCount - finding.passingRouteCount) > visibleFailingRoutes(finding).length">
                  <button
                    type="button"
                    class="inline-flex min-h-11 lg:min-h-7 items-center rounded-md px-2 py-1 font-sans text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
                    @click="showMoreRoutes(finding)"
                  >
                    +{{ finding.routeCount - finding.passingRouteCount - visibleFailingRoutes(finding).length }} more
                  </button>
                </li>
              </ul>
            </div>
            <div v-else class="text-xs text-muted">
              0 failing routes.
            </div>
          </template>
        </UAccordion>
      </UiCard>
    </template>
  </div>
</template>
