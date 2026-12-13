<script setup lang="ts">
import type { CruxFinding, GapEntry } from '@unlighthouse/contracts/packs'
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { CruxReportSchema } from '@unlighthouse/contracts/packs'
import { h } from 'vue'
import { cwvColor } from '~/features/scan/routes-table'

const props = defineProps<{ report: unknown, scanBase?: string }>()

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

function severityToStatus(severity: string): 'success' | 'warning' | 'error' | 'neutral' {
  switch (severity) {
    case 'good': return 'success'
    case 'needsImprovement': return 'warning'
    case 'poor': return 'error'
    default: return 'neutral'
  }
}

function sourceLabel(source: string): string {
  switch (source) {
    case 'url': return 'URL'
    case 'origin': return 'Origin fallback'
    default: return 'No data'
  }
}

const UiStatusBadgeC = resolveComponent('UiStatusBadge')

const findingColumns: UiTableColumn<CruxFinding>[] = [
  {
    accessorKey: 'severity',
    header: 'Rating',
    headClass: 'w-8',
    cell: ({ row }) => h(UiStatusBadgeC, {
      status: severityToStatus(row.original.severity),
    }),
  },
  {
    accessorKey: 'url',
    header: 'URL',
    headClass: 'min-w-[18rem]',
    cell: ({ row }) => h('span', { class: 'block min-w-[18rem] max-w-[32rem] font-mono text-xs break-words' }, row.original.url),
  },
  {
    accessorKey: 'formFactor',
    header: 'Form Factor',
    headClass: 'w-28',
    cell: ({ row }) => h('span', { class: 'text-xs text-muted' }, row.original.formFactor),
  },
  {
    accessorKey: 'lcp_p75',
    header: 'LCP p75',
    align: 'right',
    headClass: 'w-24',
    cell: ({ row }) => h('span', { class: `tabular-nums text-xs ${cwvColor('lcp', row.original.lcp_p75)}` }, fmtMs(row.original.lcp_p75)),
  },
  {
    accessorKey: 'cls_p75',
    header: 'CLS p75',
    align: 'right',
    headClass: 'w-24',
    cell: ({ row }) => h('span', { class: `tabular-nums text-xs ${cwvColor('cls', row.original.cls_p75)}` }, fmtCls(row.original.cls_p75)),
  },
  {
    accessorKey: 'inp_p75',
    header: 'INP p75',
    align: 'right',
    headClass: 'w-24',
    cell: ({ row }) => h('span', { class: `tabular-nums text-xs ${cwvColor('inp', row.original.inp_p75)}` }, fmtMs(row.original.inp_p75)),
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

const gapSections = computed(() => [
  {
    key: 'goodLabPoorField',
    title: 'Lab good · field poor',
    tooltip: 'Different measurement conditions. Check collection period and URL or origin scope.',
    status: 'error' as const,
    entries: report.value.gapAnalysis.goodLabPoorField,
  },
  {
    key: 'poorLabGoodField',
    title: 'Lab poor · field good',
    tooltip: 'Different measurement conditions. Check collection period and URL or origin scope.',
    status: 'warning' as const,
    entries: report.value.gapAnalysis.poorLabGoodField,
  },
  {
    key: 'aligned',
    title: 'Lab and field match',
    tooltip: 'Both sources use the same rating band for this metric.',
    status: 'neutral' as const,
    entries: report.value.gapAnalysis.aligned,
  },
])
</script>

<template>
  <div class="space-y-6">
    <template v-if="fieldFindings.length">
      <UiCard size="sm">
        <template #header>
          <div class="flex items-center justify-between gap-2">
            <h2 class="text-heading text-default">
              Field rating distribution
            </h2>
            <UiHelpLabel
              v-if="report.hasOriginFallback"
              text="Origin fallback"
              tooltip="Some routes lacked URL-level CrUX traffic and fell back to origin-level field data."
            />
          </div>
        </template>
        <UiSegmentedBar :segments="ratingDistribution" label="Field rating distribution" />
      </UiCard>

      <UiCard size="sm">
        <template #header>
          <h2 class="text-heading text-default flex items-center gap-2">
            Field Data by Route
            <UiChip purpose="count">
              {{ fieldFindings.length }}
            </UiChip>
          </h2>
        </template>
        <UiTable
          :columns="findingColumns"
          :data="fieldFindings"
          :page-size="20"
          class="min-w-0 max-w-full overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          tabindex="0"
          role="region"
          aria-label="Field Data by Route"
          label="Field Data by Route"
        />
      </UiCard>

      <div class="grid gap-4 lg:grid-cols-3">
        <UiCard v-for="section in gapSections" :key="section.key" size="sm">
          <template #header>
            <div class="flex items-center justify-between gap-2">
              <h2 class="text-heading text-default flex items-center gap-2">
                <UiChip purpose="status" :status="section.status">
                  {{ section.entries.length }}
                </UiChip>
                {{ section.title }}
              </h2>
              <UiHelpLabel text="Scope" :tooltip="section.tooltip" />
            </div>
          </template>
          <div v-if="section.entries.length" class="space-y-2">
            <div v-for="g in section.entries.slice(0, GAP_CAP)" :key="`${g.url}-${g.formFactor}-${g.metric}`" class="text-xs">
              <div class="font-mono break-all">
                {{ g.url }}
              </div>
              <div class="flex items-center justify-between text-muted mt-0.5">
                <span class="uppercase">{{ g.metric }}</span>
                <span class="tabular-nums">{{ gapValue(g.metric, g.labValue) }} lab · {{ gapValue(g.metric, g.fieldValue) }} field</span>
              </div>
              <p class="text-muted mt-0.5">
                {{ g.fieldScope === 'origin' ? 'Origin' : 'URL' }}: {{ g.fieldScopeUrl }}
                <template v-if="g.fieldCollectionPeriod">
                  · {{ g.fieldCollectionPeriod.firstDate }} to {{ g.fieldCollectionPeriod.lastDate }}
                </template>
              </p>
            </div>
            <div v-if="section.entries.length > GAP_CAP" class="text-xs text-dimmed pt-1">
              +{{ section.entries.length - GAP_CAP }} more
            </div>
          </div>
          <p v-else class="text-xs text-dimmed">
            None.
          </p>
        </UiCard>
      </div>
    </template>

    <UiEmptyState
      v-else
      icon="globe"
      :title="`0 CrUX field records across ${report.findings.length} entries`"
      description="Requires Chrome User Experience Report traffic. Lab results remain available in Performance metrics."
      compact
    >
      <UiButton purpose="secondary" size="sm" :to="`${scanBase}/packs/cwv`">
        View performance metrics
      </UiButton>
    </UiEmptyState>
  </div>
</template>
