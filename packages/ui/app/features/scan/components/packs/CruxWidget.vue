<script setup lang="ts">
import type { CruxFinding, GapEntry } from '@unlighthouse/contracts/packs'
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { CruxReportSchema } from '@unlighthouse/contracts/packs'
import { h } from 'vue'
import { NuxtLink, UiTableMetricCell, UiTooltip } from '#components'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'
import { cwvBand } from '~/utils/scoring'
import { formatDisplayUrl } from '~/utils/site-url'

const props = defineProps<{ report: unknown, scanBase?: string }>()

const route = useRoute()
const { openInspect } = useRouteInspector()
const { affectedRouteLink } = useAffectedRouteLinks(() => props.scanBase)
const scanId = computed(() => routeParamString(route.params.scanId) ?? '')
const activeDevice = computed(() =>
  route.query.device === 'mobile' || route.query.device === 'desktop'
    ? route.query.device
    : undefined,
)

const { fmtMs } = createFormatters()

const report = computed(() => CruxReportSchema.parse(props.report))
const fieldFindings = computed(() => report.value.findings.filter(finding =>
  finding.source !== 'none'
  && [finding.lcp_p75, finding.cls_p75, finding.inp_p75].some(value => value !== null),
))

const GAP_CAP = 20

const ratingDistribution = computed<SegmentedBarItem[]>(() => [
  {
    key: 'good',
    label: 'Good',
    value: report.value.severityCounts.good,
    color: semanticColors.success.color,
  },
  {
    key: 'needs',
    label: 'Needs improvement',
    value: report.value.severityCounts.needsImprovement,
    color: semanticColors.warning.color,
  },
  {
    key: 'poor',
    label: 'Poor',
    value: report.value.severityCounts.poor,
    color: semanticColors.error.color,
  },
  ...(report.value.severityCounts.unknown > 0
    ? [
        {
          key: 'unknown',
          label: 'Unknown',
          value: report.value.severityCounts.unknown,
          color: semanticColors.neutral.color,
        },
      ]
    : []),
])

function fmtCls(value: number | null): string {
  return formatMetricValue(value, '')
}

function severityToStatus(severity: string): 'warning' | 'error' | 'neutral' {
  switch (severity) {
    case 'needsImprovement': return 'warning'
    case 'poor': return 'error'
    default: return 'neutral'
  }
}

function severityLabel(severity: string): string {
  switch (severity) {
    case 'good': return 'Good'
    case 'needsImprovement': return 'Needs improvement'
    case 'poor': return 'Poor'
    default: return 'Unknown'
  }
}

function cwvMetricStatus(metric: 'lcp' | 'cls' | 'inp', value: number | null): 'good' | 'ni' | 'poor' | 'neutral' {
  const band = cwvBand(metric, value)
  if (band === 'good')
    return 'good'
  if (band === 'average')
    return 'ni'
  if (band === 'poor')
    return 'poor'
  return 'neutral'
}

function sourceLabel(source: string): string {
  switch (source) {
    case 'url': return 'URL'
    case 'origin': return 'Origin fallback'
    default: return 'No data'
  }
}

function deviceForFormFactor(formFactor: string): 'mobile' | 'desktop' | undefined {
  if (formFactor === 'PHONE')
    return 'mobile'
  if (formFactor === 'DESKTOP')
    return 'desktop'
  return activeDevice.value
}

function routePathFromUrl(url: string): string {
  try {
    return overviewRoutePath(url)
  }
  catch {
    return url
  }
}

function linkForCruxUrl(url: string, formFactor?: string): string | undefined {
  const device = formFactor
    ? deviceForFormFactor(formFactor)
    : activeDevice.value
  return affectedRouteLink(url) ?? (props.scanBase
    ? scanRouteLink(props.scanBase, routePathFromUrl(url), device, url.startsWith('http')
        ? url
        : undefined)
    : undefined)
}

function resolveCruxTarget(url: string, formFactor?: string) {
  const link = linkForCruxUrl(url, formFactor)
  const parsed = link
    ? targetFromScanRouteLink(link, scanId.value)
    : null
  if (parsed)
    return parsed
  if (!scanId.value)
    return null
  return {
    scanId: scanId.value,
    path: routePathFromUrl(url),
    url: url.startsWith('http')
      ? url
      : undefined,
    device: formFactor
      ? deviceForFormFactor(formFactor)
      : activeDevice.value,
  }
}

function inspectCruxRow(row: CruxFinding) {
  const target = resolveCruxTarget(row.url, row.formFactor)
  if (!target)
    return
  const siblings = fieldFindings.value
    .map(item => resolveCruxTarget(item.url, item.formFactor))
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  openInspect({
    ...target,
    siblings: siblings.length ? siblings : undefined,
  })
}

function onGapRouteClick(event: MouseEvent, entry: GapEntry, entries: readonly GapEntry[]) {
  if (!shouldOpenInSlideover(event))
    return
  const target = resolveCruxTarget(entry.url, entry.formFactor)
  if (!target)
    return
  event.preventDefault()
  const siblings = entries
    .map(item => resolveCruxTarget(item.url, item.formFactor))
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  openInspect({
    ...target,
    siblings: siblings.length ? siblings : undefined,
  })
}

const UiStatusBadgeC = resolveComponent('UiStatusBadge')

const findingColumns: UiTableColumn<CruxFinding>[] = [
  {
    accessorKey: 'severity',
    header: 'Rating',
    headClass: 'w-28',
    cell: ({ row }) => h(UiStatusBadgeC, {
      status: severityToStatus(row.original.severity),
      label: severityLabel(row.original.severity),
    }),
  },
  {
    accessorKey: 'url',
    header: 'URL',
    headClass: 'min-w-[14rem]',
    cell: ({ row }) => {
      const to = linkForCruxUrl(row.original.url, row.original.formFactor)
      return h(UiTooltip, { text: row.original.url, triggerAs: 'child' }, {
        default: () => to
          ? h(NuxtLink, {
              to,
              class: 'block max-w-[28rem] truncate font-mono text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented rounded-md',
              onClick: (event: MouseEvent) => {
                if (shouldOpenInSlideover(event)) {
                  event.preventDefault()
                  inspectCruxRow(row.original)
                }
              },
            }, {
              default: () => formatDisplayUrl(row.original.url),
            })
          : h('span', { class: 'block max-w-[28rem] truncate font-mono text-xs' }, formatDisplayUrl(row.original.url)),
      })
    },
  },
  {
    accessorKey: 'formFactor',
    header: 'Form factor',
    headClass: 'w-28',
    cell: ({ row }) => h('span', { class: 'text-xs text-muted' }, row.original.formFactor),
  },
  {
    id: 'lcp_p75',
    accessorFn: row => row.lcp_p75 ?? undefined,
    sortUndefined: 'last',
    header: 'LCP p75',
    numeric: true,
    headClass: 'w-24',
    cell: ({ row }) => h(UiTableMetricCell, {
      value: row.original.lcp_p75,
      display: row.original.lcp_p75 == null
        ? null
        : fmtMs(row.original.lcp_p75),
      status: cwvMetricStatus('lcp', row.original.lcp_p75),
    }),
  },
  {
    id: 'cls_p75',
    accessorFn: row => row.cls_p75 ?? undefined,
    sortUndefined: 'last',
    header: 'CLS p75',
    numeric: true,
    headClass: 'w-24',
    cell: ({ row }) => h(UiTableMetricCell, {
      value: row.original.cls_p75,
      display: row.original.cls_p75 == null
        ? null
        : fmtCls(row.original.cls_p75),
      status: cwvMetricStatus('cls', row.original.cls_p75),
    }),
  },
  {
    id: 'inp_p75',
    accessorFn: row => row.inp_p75 ?? undefined,
    sortUndefined: 'last',
    header: 'INP p75',
    numeric: true,
    headClass: 'w-24',
    cell: ({ row }) => h(UiTableMetricCell, {
      value: row.original.inp_p75,
      display: row.original.inp_p75 == null
        ? null
        : fmtMs(row.original.inp_p75),
      status: cwvMetricStatus('inp', row.original.inp_p75),
    }),
  },
  {
    accessorKey: 'source',
    header: 'Source',
    headClass: 'w-32',
    cell: ({ row }) => h('span', { class: 'text-xs text-muted' }, sourceLabel(row.original.source)),
  },
]

function gapValue(metric: GapEntry['metric'], value: number | null): string {
  return metric === 'cls'
    ? fmtCls(value)
    : fmtMs(value)
}

function formatEntryScope(g: GapEntry): string {
  const scope = `${g.fieldScope === 'origin'
    ? 'Origin'
    : 'URL'}: ${formatDisplayUrl(g.fieldScopeUrl)}`
  return g.fieldCollectionPeriod
    ? `${scope} · ${g.fieldCollectionPeriod.firstDate} to ${g.fieldCollectionPeriod.lastDate}`
    : scope
}

function sectionScopeSummary(entries: GapEntry[]): string | null {
  if (!entries.length)
    return null
  const scopes = [
    ...new Set(entries.map(g => `${g.fieldScope === 'origin'
      ? 'Origin'
      : 'URL'}: ${formatDisplayUrl(g.fieldScopeUrl)}`)),
  ]
  const periods = [
    ...new Set(entries.flatMap(g => g.fieldCollectionPeriod
      ? [`${g.fieldCollectionPeriod.firstDate} to ${g.fieldCollectionPeriod.lastDate}`]
      : [])),
  ]
  const parts: string[] = []
  if (scopes.length === 1)
    parts.push(scopes[0]!)
  else if (scopes.length > 1)
    parts.push(`${scopes.length} field scopes`)
  if (periods.length === 1)
    parts.push(periods[0]!)
  else if (periods.length > 1)
    parts.push(`${periods.length} collection periods`)
  return parts.length
    ? parts.join(' · ')
    : null
}

const gapSections = computed(() => [
  {
    key: 'goodLabPoorField',
    title: 'Lab rating good; field rating poor',
    tooltip: 'These sources measure different conditions. Check the collection period and URL or origin scope.',
    status: 'error' as const,
    entries: report.value.gapAnalysis.goodLabPoorField,
    scopeSummary: sectionScopeSummary(report.value.gapAnalysis.goodLabPoorField),
  },
  {
    key: 'poorLabGoodField',
    title: 'Lab rating poor; field rating good',
    tooltip: 'These sources measure different conditions. Check the collection period and URL or origin scope.',
    status: 'warning' as const,
    entries: report.value.gapAnalysis.poorLabGoodField,
    scopeSummary: sectionScopeSummary(report.value.gapAnalysis.poorLabGoodField),
  },
  {
    key: 'aligned',
    title: 'Lab and field ratings match',
    tooltip: 'Both sources use the same rating band for this metric.',
    status: 'neutral' as const,
    entries: report.value.gapAnalysis.aligned,
    scopeSummary: sectionScopeSummary(report.value.gapAnalysis.aligned),
  },
].filter(section => section.entries.length > 0))
</script>

<template>
  <div class="space-y-4">
    <template v-if="fieldFindings.length">
      <div class="space-y-1.5">
        <span class="block text-label text-muted">Field rating distribution</span>
        <UiSegmentedBar :segments="ratingDistribution" label="Field rating distribution" />
      </div>

      <UiCard size="sm" flush title="Field data by route" title-tag="h2">
        <template #actions>
          <UiChip purpose="count" tabular>
            {{ fieldFindings.length }}
          </UiChip>
        </template>
        <UiTable
          size="sm"
          enable-sorting
          row-clickable
          :columns="findingColumns"
          :data="fieldFindings"
          :row-id="row => `${row.url}:${row.formFactor}`"
          :page-size="20"
          class="min-w-0 max-w-full"
          label="Field data by route"
          @row-click="inspectCruxRow"
        />
      </UiCard>

      <div v-if="gapSections.length" class="grid gap-4 lg:grid-cols-3">
        <UiCard v-for="section in gapSections" :key="section.key" size="sm" flush>
          <template #header>
            <h2 class="text-sm font-strong text-default flex items-center gap-2 min-w-0">
              <UiChip purpose="status" :status="section.status" tabular class="shrink-0">
                {{ section.entries.length }}
              </UiChip>
              <UiHelpLabel :text="section.title" :tooltip="section.tooltip" class="min-w-0 whitespace-normal text-left" />
            </h2>
            <p v-if="section.scopeSummary" class="mt-1 truncate text-xs text-muted">
              {{ section.scopeSummary }}
            </p>
          </template>
          <div class="divide-y divide-default">
            <div v-for="g in section.entries.slice(0, GAP_CAP)" :key="`${g.url}-${g.formFactor}-${g.metric}`" class="px-3 py-2 text-xs sm:px-4">
              <div class="flex items-center justify-between gap-2">
                <UiTooltip :text="`${g.url} · ${formatEntryScope(g)}`" trigger-as="child">
                  <NuxtLink
                    v-if="linkForCruxUrl(g.url, g.formFactor)"
                    :to="linkForCruxUrl(g.url, g.formFactor)"
                    class="font-mono flex min-w-0 min-h-11 lg:min-h-0 items-center max-w-[14rem] text-default hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented rounded-md"
                    @click="onGapRouteClick($event, g, section.entries)"
                  >
                    <span class="truncate">{{ formatDisplayUrl(g.url) }}</span>
                  </NuxtLink>
                  <span v-else class="font-mono min-w-0 truncate block max-w-[14rem] text-default">{{ formatDisplayUrl(g.url) }}</span>
                </UiTooltip>
                <span class="tabular-nums text-muted shrink-0">
                  <span class="uppercase font-medium text-default">{{ g.metric }}</span>
                  {{ gapValue(g.metric, g.labValue) }} lab · {{ gapValue(g.metric, g.fieldValue) }} field
                </span>
              </div>
            </div>
            <div v-if="section.entries.length > GAP_CAP" class="px-3 py-1.5 text-xs text-dimmed sm:px-4">
              +{{ section.entries.length - GAP_CAP }} more
            </div>
          </div>
        </UiCard>
      </div>
    </template>

    <UiEmptyState
      v-else
      icon="globe"
      :title="`0 CrUX field records across ${formatRouteCount(report.findings.length)}`"
      description="Requires Chrome User Experience Report traffic. Lab results remain available in Performance metrics."
      compact
    >
      <UiButton purpose="secondary" size="sm" :to="`${scanBase}/packs/cwv`">
        View performance metrics
      </UiButton>
    </UiEmptyState>
  </div>
</template>
