<script setup lang="ts">
import { AgenticBrowsingReportSchema } from '@unlighthouse/contracts/packs'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'

const props = defineProps<{ report: unknown, scanBase?: string }>()
const { affectedRouteLink, linksPending, linksError, refreshLinks } = useAffectedRouteLinks(() => props.scanBase)

const report = computed(() => AgenticBrowsingReportSchema.parse(props.report))

const hasApplicableChecks = computed(() => {
  const r = report.value
  return (r.findings?.some(f => f.auditId !== 'cumulative-layout-shift' && f.routeCount > 0) ?? false)
    || (r.llmsTxt != null && r.llmsTxt.status !== 'unknown')
    || Boolean(r.webmcp?.hasRegisteredTools)
})

function severityStatus(severity: string): 'error' | 'warning' | 'neutral' {
  if (severity === 'fail')
    return 'error'
  if (severity === 'warn')
    return 'warning'
  return 'neutral'
}

function severityIcon(severity: string) {
  if (severity === 'pass')
    return 'success'
  if (severity === 'warn')
    return 'warning'
  return 'error'
}

function severityColor(severity: string) {
  if (severity === 'pass')
    return 'text-success'
  if (severity === 'warn')
    return 'text-warning'
  return 'text-error'
}

const findingItems = computed(() =>
  (report.value?.findings ?? []).map(f => ({ ...f, value: f.auditId })),
)

function fractionClass(passed: number | undefined, total: number | undefined): string {
  if (!total)
    return 'text-muted'
  switch (scoreBand(passed != null
    ? passed / total
    : null)) {
    case 'good': return 'text-success'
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
</script>

<template>
  <div class="space-y-6">
    <template v-if="!hasApplicableChecks">
      <UiEmptyState
        icon="bot"
        :title="`No agentic-browsing checks applied across ${report.routesAnalysed ?? 0} entries`"
        description="This scan ran without llms.txt or WebMCP audit results."
        compact
      />
      <UiCard v-if="findingItems.length" size="sm">
        <UiDisclosure label="Checked rules" :count="findingItems.length">
          <ul class="divide-y divide-default text-sm">
            <li v-for="finding in findingItems" :key="finding.auditId" class="flex items-center justify-between py-2">
              <span class="font-mono text-xs text-muted">{{ finding.title || finding.auditId }}</span>
              <span class="text-xs text-dimmed">Not applicable</span>
            </li>
          </ul>
        </UiDisclosure>
      </UiCard>
    </template>

    <template v-else>
      <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
        <UiStat card title="Routes analysed" :value="report.routesAnalysed ?? 0" :animated-value="false" />
        <UiStat
          card
          title="Passed checks"
          :value="report.totalChecks ? `${report.passedChecks ?? 0}/${report.totalChecks}` : '—'"
          :value-class="fractionClass(report.passedChecks, report.totalChecks)"
          :animated-value="false"
        />
        <UiStat card title="llms.txt" :value="llmsLabel(report.llmsTxt?.status)" :animated-value="false" />
        <UiStat card title="Registered tools" :value="report.webmcp?.registeredToolCount ?? report.webmcp?.routesWithTools ?? 0" :animated-value="false" />
      </div>

      <UiCard v-if="report.llmsTxt" size="sm" title="llms.txt">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <UiStat title="Valid" :value="report.llmsTxt.validRoutes" :animated-value="false" />
          <UiStat title="Invalid" :value="report.llmsTxt.invalidRoutes" :value-class="report.llmsTxt.invalidRoutes > 0 ? 'text-error' : undefined" :animated-value="false" />
          <UiStat title="Missing" :value="report.llmsTxt.missingRoutes" :animated-value="false" />
          <UiStat title="Fetch failed" :value="report.llmsTxt.fetchFailedRoutes" :value-class="report.llmsTxt.fetchFailedRoutes > 0 ? 'text-error' : undefined" :animated-value="false" />
        </div>
      </UiCard>

      <UiCard v-if="report.webmcp" size="sm" title="WebMCP">
        <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <UiStat title="Registered tools" :value="report.webmcp.supported === false ? 'Unsupported' : report.webmcp.hasRegisteredTools ? 'Yes' : 'None'" :animated-value="false" />
          <UiStat title="Missing form annotations" :value="report.webmcp.routesMissingFormAnnotations ?? 0" :animated-value="false" />
          <UiStat title="Schema valid" :value="report.webmcp.schemaValid ? 'Yes' : report.webmcp.schemaValid === false ? 'No' : '—'" :animated-value="false" />
          <UiStat title="CLS stable" :value="`${report.stability?.passingCount ?? 0}/${report.stability?.routeCount ?? 0}`" :animated-value="false" />
        </div>
      </UiCard>

      <UiCard v-if="report.findings?.length" size="sm">
        <QueryError v-if="linksError" :error="linksError" :on-retry="refreshLinks" />
        <p v-else-if="linksPending" role="status" class="pb-2 text-sm text-muted">
          Loading affected route links
        </p>
        <template #header>
          <h2 class="text-heading text-default flex items-center gap-2">
            Audit Findings
            <UiChip purpose="count">
              {{ report.findings.length }}
            </UiChip>
          </h2>
        </template>
        <UAccordion :items="findingItems" type="multiple" class="w-full">
          <template #default="{ item: finding }">
            <div class="flex items-center gap-3 text-left flex-1 min-w-0 text-sm">
              <UiIcon :name="finding.routeCount === 0 ? 'minus' : severityIcon(finding.severity)" :class="finding.routeCount === 0 ? 'text-muted' : severityColor(finding.severity)" class="size-4 shrink-0" />
              <span class="truncate">{{ finding.title || finding.auditId }}</span>
              <UiChip :purpose="finding.routeCount === 0 ? 'count' : 'status'" :status="finding.routeCount === 0 ? undefined : severityStatus(finding.severity)">
                {{ finding.routeCount === 0 ? 'Not applicable' : `${finding.passingRouteCount}/${finding.routeCount} pass` }}
              </UiChip>
            </div>
          </template>
          <template #content="{ item: finding }">
            <div v-if="finding.failingRoutes?.length" class="text-sm text-muted pb-2">
              Failing routes:
              <ul class="mt-1 space-y-0.5 font-mono">
                <li v-for="r in finding.failingRoutes.slice(0, 10)" :key="r">
                  <NuxtLink v-if="affectedRouteLink(r)" :to="affectedRouteLink(r)" class="inline-flex min-h-11 items-center break-all hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:min-h-6">
                    {{ r }}
                  </NuxtLink>
                  <span v-else class="break-all">{{ r }}</span>
                </li>
                <li v-if="finding.routeCount - finding.passingRouteCount > Math.min(finding.failingRoutes.length, 10)">
                  +{{ finding.routeCount - finding.passingRouteCount - Math.min(finding.failingRoutes.length, 10) }} more
                </li>
              </ul>
            </div>
            <div v-else class="text-xs text-muted pb-2">
              {{ finding.routeCount === 0 ? 'No applicable routes.' : '0 failing routes.' }}
            </div>
          </template>
        </UAccordion>
      </UiCard>
    </template>
  </div>
</template>
