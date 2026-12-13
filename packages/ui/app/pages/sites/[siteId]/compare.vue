<script setup lang="ts">
import type { SortingState } from '@tanstack/vue-table'
import type { CompareRouteRow } from '@unlighthouse/contracts'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import type { CompareStatusFilter, ThresholdPresetKey } from '~/features/compare/workflow'
import { useMediaQuery } from '@vueuse/core'
import { SplitterGroup, SplitterPanel, SplitterResizeHandle } from 'reka-ui'
import { shouldOpenInSlideover } from '~/composables/useRouteInspector'
import {
  CATEGORY_METRICS,
  createComparePresentation,
  cwvVerdictColor,
  deltaClass,
  DIAGNOSTIC_METRICS,
  fmtCwvP75,
  PERFORMANCE_METRICS,
  compareRowKey as rowKey,
  SHORT_LABEL,
  statusBadge,
} from '~/features/compare/presentation'
import { comparisonRouteSetNotice } from '~/features/compare/state'
import { useCompareWorkflow } from '~/features/compare/workflow'
import RouteInspectSlideover from '~/features/scan/components/RouteInspectSlideover.vue'
import { performanceSourceLabel } from '~/features/scan/pack-presentation'
import { scanRouteLink } from '~/features/scan/route-links'
import { deviceLabelForScan } from '~/features/sites/scan-pairs'

definePageMeta({ layout: 'compare' })

const { openInspect } = useRouteInspector()
const { scoreToColor } = createScoreColorHelpers()
const { fmtScore, fmtDelta, fmtMetric, fmtTimestamp: fmtDate, fmtBytes } = createFormatters()
const isMobile = useMediaQuery('(max-width: 767px)')
const {
  siteId,
  currentScanId,
  baseScanId,
  currentMeta,
  currentMetaError,
  currentMetaStatus,
  refreshCurrentMeta,
  baseMeta,
  baseMetaError,
  baseMetaStatus,
  refreshBaseMeta,
  historyError,
  historyStatus,
  refreshHistory,
  otherScans,
  currentScans,
  comparing,
  requestState,
  compareError,
  packError,
  pairCompatibility,
  statusFilter,
  deviceFilter,
  urlFilter,
  page,
  sortKey,
  selectedRowKey,
  thresholds,
  activeThresholdCount,
  activeThresholdPreset,
  applyThresholdPreset,
  resetThresholds,
  report,
  copyingMarkdown,
  copyingLink,
  showLegacyMetrics,
  showPackDetails,
  copyAsMarkdown,
  copyLink,
  cwvP75Rows,
  otherPackChanges,
  handleCompare,
  retryComparison,
  retryPacks,
  swapDirection,
  onFilterInput,
  clearFilters,
  hasMultipleDevices,
  selectedRow,
  totalPages,
  verdict,
  shortId,
  gotoOverview,
} = useCompareWorkflow()

const deviceSelection = computed({
  get: () => deviceFilter.value || 'all',
  set: (value: 'all' | 'mobile' | 'desktop') => {
    deviceFilter.value = value === 'all'
      ? ''
      : value
  },
})

const routeSetNotice = computed(() => report.value
  ? comparisonRouteSetNotice(report.value.summary)
  : null)
const hasActiveFilters = computed(() => statusFilter.value !== 'all' || deviceFilter.value !== '' || urlFilter.value !== '' || sortKey.value !== 'delta-perf-desc')
const pairHasPartialDeviceOverlap = computed(() => pairCompatibility.value._tag === 'ready'
  && (pairCompatibility.value.baseOnlyDevices.length > 0 || pairCompatibility.value.currentOnlyDevices.length > 0))
const sharedDeviceLabel = computed(() => pairCompatibility.value._tag === 'ready'
  ? pairCompatibility.value.sharedDevices.map(device => device === 'mobile'
      ? 'Mobile'
      : 'Desktop').join(' and ')
  : '')

usePageTitle(computed(() => {
  const siteTitle = formatTitleSite(currentMeta.value?.site)
  return siteTitle
    ? `Compare Scans - ${siteTitle}`
    : 'Compare Scans'
}))

const { deltaClassWithThreshold, rowScoreCell } = createComparePresentation({
  thresholds,
  fmtScore,
  fmtDelta,
})

const IconCmp = resolveComponent('UiIcon')
const UiStatusBadgeCmp = resolveComponent('UiStatusBadge')

function toneSemantic(tone: string): SemanticStatus {
  switch (tone) {
    case 'destructive': return 'error'
    case 'default': return 'success'
    case 'secondary': return 'info'
    default: return 'neutral'
  }
}

function compareStatusSemantic(status: string): SemanticStatus {
  return toneSemantic(statusBadge(status))
}

function packDeltaClass(base: number | null | undefined, current: number | null | undefined): string {
  const b = base ?? 0
  const c = current ?? 0
  if (c > b)
    return 'text-error'
  if (c < b)
    return 'text-success'
  return ''
}

function formatScanItemLabel(s: { startedAt: string, completedAt: string | null, ciBranch: string | null, device: 'mobile' | 'desktop', summary?: { devices?: Array<'mobile' | 'desktop'> } | null }): string {
  const parts = [
    fmtDate(s.completedAt || s.startedAt),
  ]
  if (s.ciBranch)
    parts.push(s.ciBranch)
  parts.push(deviceLabelForScan(s))
  return parts.join(' · ')
}

function toggleStatusFilter(target: CompareStatusFilter) {
  if (target === 'all') {
    statusFilter.value = 'all'
    return
  }
  statusFilter.value = statusFilter.value === target
    ? 'all'
    : target
}

const THRESHOLD_PRESET_ITEMS: Array<{ key: ThresholdPresetKey, label: string }> = [
  { key: 'strict', label: 'Strict' },
  { key: 'standard', label: 'Standard' },
  { key: 'relaxed', label: 'Relaxed' },
]

const SORT_KEY_TO_COLUMN: Record<string, { id: string, desc: boolean }> = {
  'delta-perf-desc': { id: 'scorePerformance', desc: true },
  'delta-perf-asc': { id: 'scorePerformance', desc: false },
  'delta-a11y-desc': { id: 'scoreAccessibility', desc: true },
  'delta-seo-desc': { id: 'scoreSeo', desc: true },
  'delta-bp-desc': { id: 'scoreBestPractices', desc: true },
  'delta-agentic-desc': { id: 'scoreAgenticBrowsing', desc: true },
  'url-asc': { id: 'path', desc: false },
}

const tableSorting = computed<SortingState>({
  get: () => {
    const entry = SORT_KEY_TO_COLUMN[sortKey.value]
    return entry
      ? [entry]
      : []
  },
  set: () => {},
})

function onSortColumn(columnId: string) {
  switch (columnId) {
    case 'path':
      sortKey.value = sortKey.value === 'url-asc'
        ? 'delta-perf-desc'
        : 'url-asc'
      return
    case 'scorePerformance':
      sortKey.value = sortKey.value === 'delta-perf-desc'
        ? 'delta-perf-asc'
        : 'delta-perf-desc'
      return
    case 'scoreAccessibility':
      sortKey.value = sortKey.value === 'delta-a11y-desc'
        ? 'delta-perf-desc'
        : 'delta-a11y-desc'
      return
    case 'scoreSeo':
      sortKey.value = sortKey.value === 'delta-seo-desc'
        ? 'delta-perf-desc'
        : 'delta-seo-desc'
      return
    case 'scoreBestPractices':
      sortKey.value = sortKey.value === 'delta-bp-desc'
        ? 'delta-perf-desc'
        : 'delta-bp-desc'
      return
    case 'scoreAgenticBrowsing':
      sortKey.value = sortKey.value === 'delta-agentic-desc'
        ? 'delta-perf-desc'
        : 'delta-agentic-desc'
  }
}

const selectedRouteScanId = computed(() => {
  if (!selectedRow.value)
    return undefined
  return selectedRow.value.current ? currentScanId.value : baseScanId.value
})

const selectedRouteDetailLink = computed(() => {
  if (!selectedRow.value || !selectedRouteScanId.value)
    return ''
  return scanRouteLink(
    `/sites/${encodeURIComponent(siteId.value)}/scans/${selectedRouteScanId.value}`,
    selectedRow.value.path,
    selectedRow.value.device,
    selectedRow.value.url,
  )
})

function openSelectedRouteSlideover(event: MouseEvent) {
  if (!shouldOpenInSlideover(event))
    return
  const row = selectedRow.value
  const targetScanId = selectedRouteScanId.value
  if (!row || !targetScanId)
    return
  event.preventDefault()
  const siblings = (report.value?.routes.items ?? [])
    .filter(item => (item.current ? currentScanId.value : baseScanId.value) === targetScanId)
    .map(item => ({
      path: item.path,
      url: item.url,
      device: item.device,
    }))
  openInspect({
    scanId: targetScanId,
    path: row.path,
    url: row.url,
    device: row.device,
    siblings: siblings.length ? siblings : undefined,
  })
}

const detailGroups = [
  {
    id: 'categories',
    label: 'Categories',
    tooltip: undefined,
    metrics: CATEGORY_METRICS,
    muted: false,
  },
  {
    id: 'performance',
    label: 'Performance metrics',
    tooltip: 'Lab values can be noisy on parallel-device single-sample runs. Use --samples 3 for stability.',
    metrics: PERFORMANCE_METRICS,
    muted: false,
  },
] as const

const compareColumns = computed<UiTableColumn<CompareRouteRow>[]>(() => {
  const cols: UiTableColumn<CompareRouteRow>[] = [
    {
      id: 'path',
      header: 'Path',
      enableSorting: true,
      headClass: 'min-w-[200px]',
      cellClass: 'font-mono text-xs',
      cell: ({ row }) => h('span', {
        'class': 'block truncate max-w-[400px]',
        'aria-label': `Route ${row.original.url}`,
      }, row.original.path),
    },
    {
      id: 'status',
      header: 'Status',
      enableSorting: false,
      headClass: 'w-20',
      cell: ({ row }) => h(UiStatusBadgeCmp, {
        status: compareStatusSemantic(row.original.status),
        label: row.original.status,
        class: 'capitalize',
      }),
    },
  ]
  if (hasMultipleDevices.value) {
    cols.push({
      id: 'device',
      header: 'Dev',
      enableSorting: false,
      align: 'center',
      headClass: 'w-24',
      cell: ({ row }) => h('span', { class: 'inline-flex items-center gap-1 text-xs text-muted' }, [
        h(IconCmp, {
          name: row.original.device === 'mobile'
            ? 'smartphone'
            : 'monitor',
          class: 'size-3.5',
        }),
        row.original.device === 'mobile'
          ? 'Mobile'
          : 'Desktop',
      ]),
    })
  }
  for (const m of CATEGORY_METRICS) {
    cols.push({
      id: m.key,
      header: SHORT_LABEL[m.key] ?? m.label,
      enableSorting: true,
      align: 'right',
      headClass: 'w-16',
      cell: ({ row }) => {
        const c = rowScoreCell(row.original, m.key, m.thresholdKey)
        return h('span', {
          class: ['tabular-nums text-xs', c.klass],
        }, [
          c.value,
          c.mutedByThreshold
            ? h('span', { class: 'sr-only' }, ' (inside the noise threshold)')
            : null,
        ])
      },
    })
  }
  return cols
})
</script>

<template>
  <div class="h-full flex flex-col overflow-y-auto md:overflow-hidden">
    <h1 class="sr-only">
      Compare scans
    </h1>
    <!-- Couldn't load the current scan — the compare can't proceed, so
         surface it above the toolbar with a retry. -->
    <QueryError v-if="currentMetaError" :error="currentMetaError" :on-retry="refreshCurrentMeta" class="m-4" />
    <QueryError v-if="baseMetaError" :error="baseMetaError" :on-retry="refreshBaseMeta" retry-label="Retry base scan" class="m-4" />
    <QueryError v-if="historyError" :error="historyError" :on-retry="refreshHistory" retry-label="Retry scan history" class="m-4" />

    <!-- Base → Current horizontal toolbar -->
    <div class="border-b border-default bg-default/50 px-3 py-2">
      <div class="flex flex-wrap items-center gap-2">
        <div class="flex min-w-0 flex-1 basis-56 items-center gap-1.5">
          <label for="compare-base-scan" class="text-label text-muted shrink-0">Base</label>
          <USelect
            id="compare-base-scan"
            v-model="baseScanId"
            aria-label="Base scan"
            :items="otherScans.map(s => ({
              value: s.scanId,
              label: formatScanItemLabel(s),
              scan: s,
            }))"
            placeholder="Select base scan"
            size="sm"
            class="min-h-11 w-full min-w-0 sm:min-h-8"
          >
            <template #item="{ item }">
              <div class="flex min-w-0 flex-1 items-center gap-2 text-xs">
                <span class="truncate text-default">{{ fmtDate(item.scan.completedAt || item.scan.startedAt) }}</span>
                <UiChip v-if="item.scan.ciBranch" purpose="tag" size="xs" icon="git" mono>
                  {{ item.scan.ciBranch }}
                </UiChip>
                <UiChip purpose="count" size="xs">
                  {{ deviceLabelForScan(item.scan) }}
                </UiChip>
                <span class="ml-auto font-mono text-dimmed">{{ shortId(item.scan.scanId) }}</span>
              </div>
            </template>
          </USelect>
          <UiTooltip v-if="baseMeta" :text="`Open base scan (${fmtDate(baseMeta.completedAt || baseMeta.startedAt)}${baseMeta.ciCommit ? ` · ${baseMeta.ciCommit.slice(0, 7)}` : ''})`">
            <UiButton purpose="quiet" size="xs" icon="external" :aria-label="`Open base scan ${shortId(baseScanId)}`" class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0" @click="gotoOverview(baseScanId)" />
          </UiTooltip>
        </div>

        <UiTooltip text="Swap Base and Current">
          <UiButton purpose="quiet" size="xs" icon="compare" :disabled="!baseScanId || !currentScanId" aria-label="Swap Base and Current scans" class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0" @click="swapDirection" />
        </UiTooltip>

        <div class="flex min-w-0 flex-1 basis-56 items-center gap-1.5">
          <label for="compare-current-scan" class="text-label text-muted shrink-0">Current</label>
          <USelect
            id="compare-current-scan"
            v-model="currentScanId"
            aria-label="Current scan"
            :items="currentScans.map(s => ({
              value: s.scanId,
              label: formatScanItemLabel(s),
              scan: s,
            }))"
            placeholder="Select current scan"
            size="sm"
            class="min-h-11 w-full min-w-0 sm:min-h-8"
          >
            <template #item="{ item }">
              <div class="flex min-w-0 flex-1 items-center gap-2 text-xs">
                <span class="truncate text-default">{{ fmtDate(item.scan.completedAt || item.scan.startedAt) }}</span>
                <UiChip v-if="item.scan.ciBranch" purpose="tag" size="xs" icon="git" mono>
                  {{ item.scan.ciBranch }}
                </UiChip>
                <UiChip purpose="count" size="xs">
                  {{ deviceLabelForScan(item.scan) }}
                </UiChip>
                <span class="ml-auto font-mono text-dimmed">{{ shortId(item.scan.scanId) }}</span>
              </div>
            </template>
          </USelect>
          <UiTooltip v-if="currentMeta" :text="`Open current scan (${fmtDate(currentMeta.completedAt || currentMeta.startedAt)}${currentMeta.ciCommit ? ` · ${currentMeta.ciCommit.slice(0, 7)}` : ''})`">
            <UiButton purpose="quiet" size="xs" icon="external" :aria-label="`Open current scan ${shortId(currentScanId)}`" class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8 shrink-0" @click="gotoOverview(currentScanId)" />
          </UiTooltip>
        </div>

        <div class="flex flex-wrap items-center gap-1.5 lg:ml-auto" aria-label="Comparison tools">
          <UiPopover>
            <UiButton purpose="secondary" size="sm" icon="sliders" class="min-h-11 sm:min-h-8">
              Thresholds
              <span v-if="activeThresholdCount" class="ml-1 inline-flex size-4 items-center justify-center rounded-full bg-inverted text-mini font-semibold text-inverted tabular-nums">
                {{ activeThresholdCount }}
              </span>
            </UiButton>
            <template #panel="{ close }">
              <div class="w-[min(24rem,calc(100vw-2rem))] space-y-3 p-4">
                <div class="flex items-start justify-between gap-2">
                  <div>
                    <h2 class="text-sm font-semibold">
                      Regression thresholds
                    </h2>
                    <p class="text-xs text-muted">
                      Empty uses CI defaults. Deltas inside a threshold render as noise.
                    </p>
                  </div>
                  <UiButton
                    v-if="activeThresholdCount"
                    purpose="quiet"
                    size="xs"
                    @click="() => { resetThresholds(); close?.() }"
                  >
                    Reset
                  </UiButton>
                </div>

                <div class="flex flex-wrap items-center gap-1.5">
                  <UiButton
                    v-for="preset in THRESHOLD_PRESET_ITEMS"
                    :key="preset.key"
                    :purpose="activeThresholdPreset === preset.key ? 'cta' : 'secondary'"
                    size="xs"
                    @click="applyThresholdPreset(preset.key)"
                  >
                    {{ preset.label }}
                  </UiButton>
                </div>

                <UiAlert status="warning" icon="info">
                  Performance metrics can vary between parallel single-sample runs. Run with <code class="code-inline text-xs">--samples 3</code> for stability.
                </UiAlert>

                <div class="space-y-3 text-xs">
                  <div>
                    <div class="text-label mb-1.5 text-muted">
                      Category scores (0–1)
                    </div>
                    <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label class="space-y-1"><span class="text-muted">Performance</span><UInput v-model="thresholds.performance" name="threshold-performance" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0.05" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                      <label class="space-y-1"><span class="text-muted">Accessibility</span><UInput v-model="thresholds.accessibility" name="threshold-accessibility" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0.05" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                      <label class="space-y-1"><span class="text-muted">SEO</span><UInput v-model="thresholds.seo" name="threshold-seo" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0.05" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                      <label class="space-y-1"><span class="text-muted">Best Practices</span><UInput v-model="thresholds['best-practices']" name="threshold-best-practices" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0.05" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                      <label class="space-y-1"><span class="text-muted">Agentic</span><UInput v-model="thresholds['agentic-browsing']" name="threshold-agentic-browsing" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0.05" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                    </div>
                  </div>

                  <div>
                    <div class="text-label mb-1.5 text-muted">
                      Performance metrics
                    </div>
                    <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                      <label class="space-y-1"><span class="text-muted">LCP (ms)</span><UInput v-model="thresholds.lcp" name="threshold-lcp" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="500" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                      <label class="space-y-1"><span class="text-muted">CLS</span><UInput v-model="thresholds.cls" name="threshold-cls" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="0.1" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                      <label class="space-y-1"><span class="text-muted">INP (ms)</span><UInput v-model="thresholds.inp" name="threshold-inp" type="number" inputmode="decimal" step="any" autocomplete="off" placeholder="200" size="xs" class="min-h-11 w-full sm:min-h-8" /></label>
                    </div>
                  </div>
                </div>

                <UiButton
                  purpose="cta"
                  size="sm"
                  block
                  :disabled="pairCompatibility._tag !== 'ready'"
                  @click="() => { handleCompare(); close?.() }"
                >
                  Apply thresholds
                </UiButton>
              </div>
            </template>
          </UiPopover>

          <UiButton purpose="secondary" size="sm" :loading="copyingLink" :disabled="copyingLink || !currentScanId" icon="link" class="min-h-11 sm:min-h-8" @click="copyLink">
            Copy link
          </UiButton>
          <UiButton purpose="secondary" size="sm" :loading="copyingMarkdown" :disabled="copyingMarkdown || !report" icon="copy" class="min-h-11 sm:min-h-8" @click="copyAsMarkdown">
            Copy markdown
          </UiButton>
        </div>
      </div>
    </div>

    <div v-if="pairCompatibility._tag === 'missing-current'" class="flex-1 overflow-auto p-4">
      <div v-if="historyStatus === 'pending'" class="flex min-h-64 items-center justify-center gap-3 text-sm text-muted" role="status">
        <UiIcon name="loading" class="size-5 animate-spin" aria-hidden="true" />
        Loading completed scans…
      </div>
      <UiEmptyState v-else icon="radar" title="Run a scan to create the current result" description="Compare needs a completed current scan before it can find a baseline." compact>
        <UiButton purpose="cta" :to="{ path: '/scan/new' }" icon="radar">
          Run first scan
        </UiButton>
      </UiEmptyState>
    </div>

    <div v-else-if="pairCompatibility._tag === 'missing-base'" class="flex-1 overflow-auto p-4">
      <UiEmptyState icon="compare" :title="otherScans.length ? 'Choose a Base scan' : 'Run one more scan to create a baseline'" :description="otherScans.length ? 'Choose a Base scan above. Current stays on the right side of the comparison.' : 'This site has one completed scan. Run it again, then compare the earlier Base with the newer Current result.'" compact>
        <UiButton v-if="!otherScans.length" purpose="cta" :to="{ path: '/scan/new', query: { url: currentMeta?.site } }" icon="radar">
          Run another scan
        </UiButton>
      </UiEmptyState>
    </div>

    <div v-else-if="pairCompatibility._tag === 'same-scan'" class="flex-1 overflow-auto p-4">
      <UiAlert status="warning" title="Choose two different scans" description="Base and Current point to the same scan. Choose another result in either selector to produce a meaningful delta." />
    </div>

    <div v-else-if="pairCompatibility._tag === 'different-site'" class="flex-1 overflow-auto p-4">
      <UiAlert status="error" title="Scans belong to different sites" description="Base and Current must share the same origin. Choose both scans from this site's completed history." />
    </div>

    <div v-else-if="pairCompatibility._tag === 'no-shared-device'" class="flex-1 overflow-auto p-4">
      <UiAlert
        status="warning"
        title="Scans have no shared device"
        :description="`Base contains ${pairCompatibility.baseDevices.join(', ')}; Current contains ${pairCompatibility.currentDevices.join(', ')}. Choose scans with Mobile or Desktop in common.`"
      />
    </div>

    <div v-else-if="pairCompatibility._tag === 'loading-metadata'" class="flex-1 overflow-auto p-4">
      <div v-if="currentMetaStatus === 'pending' || baseMetaStatus === 'pending'" class="mx-auto max-w-3xl space-y-4 py-12" role="status" aria-label="Loading scan metadata">
        <div class="flex items-center justify-center gap-3 text-sm text-muted">
          <UiIcon name="loading" class="size-5 animate-spin" aria-hidden="true" />
          Loading scan metadata…
        </div>
        <UiSkeleton class="h-16 w-full" />
        <UiSkeleton class="h-48 w-full" />
      </div>
    </div>

    <div v-else-if="compareError && !report" class="flex-1 overflow-auto p-4">
      <QueryError :error="compareError" :on-retry="retryComparison" retry-label="Retry comparison" />
    </div>

    <!-- Initial and explicit comparison loading. -->
    <div v-else-if="!report" class="flex-1 overflow-auto p-4">
      <div class="mx-auto max-w-4xl space-y-4 py-10" role="status" aria-live="polite" aria-label="Comparing route metrics">
        <div class="flex items-center justify-center gap-3 text-sm font-medium">
          <UiIcon name="loading" class="size-5 animate-spin text-muted" aria-hidden="true" />
          Comparing route metrics…
        </div>
        <UiSkeleton class="h-12 w-full" />
        <div class="grid gap-3 md:grid-cols-2">
          <UiSkeleton class="h-52 w-full" />
          <UiSkeleton class="h-52 w-full" />
        </div>
      </div>
    </div>

    <!-- Report body -->
    <template v-else-if="report">
      <div v-if="comparing" class="flex items-center gap-2 border-b border-default px-4 py-2 text-xs text-muted" role="status" aria-live="polite">
        <UiIcon name="loading" class="size-3.5 animate-spin" aria-hidden="true" />
        Updating comparison…
      </div>
      <QueryError v-if="compareError" :error="compareError" :on-retry="retryComparison" retry-label="Retry comparison" class="m-4" />
      <UiAlert
        v-if="requestState._tag === 'partial' && packError"
        status="warning"
        title="Route comparison ready; pack summaries unavailable"
        :description="`${packError.message} Route-level results remain usable. Retry the summary request when the backend is available.`"
        class="m-4"
      >
        <template #action>
          <UiButton purpose="secondary" size="xs" @click="retryPacks">
            Retry summaries
          </UiButton>
        </template>
      </UiAlert>
      <UiAlert
        v-if="pairHasPartialDeviceOverlap"
        status="info"
        title="Device scope differs"
        :description="`${sharedDeviceLabel} exists in both scans. Entries from devices present on only one side can appear added or removed; filter to ${sharedDeviceLabel} for like-for-like route evidence.`"
        class="m-4"
      />

      <!-- Summary band with 1-click status filter pills -->
      <div class="px-4 py-3 border-b border-default flex items-center gap-4 flex-wrap">
        <span class="text-label text-muted">Full-scan summary</span>
        <UiChip v-if="verdict" purpose="status" :status="toneSemantic(verdict.tone)" size="sm" class="!bg-transparent ring-1 ring-inset ring-current/20">
          {{ verdict.text }}
        </UiChip>
        <div class="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Filter routes by change status">
          <button
            type="button"
            class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="statusFilter === 'all' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
            :aria-pressed="statusFilter === 'all'"
            @click="toggleStatusFilter('all')"
          >
            <span>Total</span>
            <span class="numerals-display font-semibold">{{ report.summary.totalRoutes }}</span>
          </button>
          <button
            v-if="report.summary.changedRoutes || statusFilter === 'changed'"
            type="button"
            class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="statusFilter === 'changed' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
            :aria-pressed="statusFilter === 'changed'"
            @click="toggleStatusFilter('changed')"
          >
            <span>Changed</span>
            <span class="numerals-display font-semibold">{{ report.summary.changedRoutes }}</span>
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="statusFilter === 'regressed' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
            :aria-pressed="statusFilter === 'regressed'"
            @click="toggleStatusFilter('regressed')"
          >
            <span>Regressed</span>
            <span class="numerals-display font-semibold text-error">{{ report.summary.regressedRoutes }}</span>
          </button>
          <button
            type="button"
            class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="statusFilter === 'improved' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
            :aria-pressed="statusFilter === 'improved'"
            @click="toggleStatusFilter('improved')"
          >
            <span>Improved</span>
            <span class="numerals-display font-semibold text-success">{{ report.summary.improvedRoutes }}</span>
          </button>
          <button
            v-if="report.summary.addedRoutes || statusFilter === 'added'"
            type="button"
            class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="statusFilter === 'added' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
            :aria-pressed="statusFilter === 'added'"
            @click="toggleStatusFilter('added')"
          >
            <span>Added</span>
            <span class="numerals-display font-semibold text-info">{{ report.summary.addedRoutes }}</span>
          </button>
          <button
            v-if="report.summary.removedRoutes || statusFilter === 'removed'"
            type="button"
            class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            :class="statusFilter === 'removed' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
            :aria-pressed="statusFilter === 'removed'"
            @click="toggleStatusFilter('removed')"
          >
            <span>Removed</span>
            <span class="numerals-display font-semibold text-warning">{{ report.summary.removedRoutes }}</span>
          </button>
          <div class="flex items-center gap-1.5 border-l border-default pl-3">
            <span class="text-muted">Avg score Current − Base</span>
            <span class="numerals-display" :class="(report.summary.avgScoreDelta ?? 0) >= 0 ? 'text-success' : 'text-error'">
              {{ fmtDelta(report.summary.avgScoreDelta, true) }}
            </span>
          </div>
        </div>

        <!-- Category strip — inline, compact -->
        <div v-if="report.summary.categoryDeltas?.length" class="ml-auto flex flex-wrap items-center justify-end gap-x-3 gap-y-1 text-xs max-sm:w-full max-sm:justify-start">
          <div v-for="cd in report.summary.categoryDeltas" :key="cd.category" class="flex items-center gap-1">
            <span class="text-muted">{{ cd.label }}</span>
            <span class="tabular-nums" :class="cd.base != null ? scoreToColor(cd.base) : 'text-muted'">{{ fmtScore(cd.base) }}</span>
            <UiIcon name="next" class="size-2.5 text-muted/40" />
            <span class="tabular-nums" :class="cd.current != null ? scoreToColor(cd.current) : 'text-muted'">{{ fmtScore(cd.current) }}</span>
            <span class="numerals-display" :class="deltaClass(cd.delta, true)">{{ fmtDelta(cd.delta, true) }}</span>
          </div>
        </div>
      </div>

      <UiAlert
        v-if="routeSetNotice"
        status="warning"
        icon="info"
        title="URL or device set changed"
        :description="routeSetNotice"
        class="mx-4 my-3"
      />

      <!-- Performance metrics aggregate across measured URLs in the cwv pack. -->
      <div v-if="cwvP75Rows.length" class="px-4 py-2 border-b border-default bg-default/30 flex flex-wrap items-center gap-x-6 gap-y-1 text-xs">
        <span class="text-label text-muted shrink-0">
          Performance metrics
        </span>
        <div v-for="row in cwvP75Rows" :key="row.metric" class="flex items-center gap-1.5">
          <span class="font-medium uppercase text-xs">{{ row.label }}</span>
          <span class="tabular-nums">{{ fmtCwvP75(row.metric, row.baseP75) }}</span>
          <UiIcon name="next" class="size-2.5 text-muted/40" />
          <span class="tabular-nums font-medium" :class="cwvVerdictColor(row.verdict)">{{ fmtCwvP75(row.metric, row.currentP75) }}</span>
          <span
            v-if="row.delta != null"
            class="text-xs tabular-nums"
            :class="deltaClassWithThreshold(row.delta, false, row.metric).klass"
          >
            ({{ fmtDelta(row.delta, false, row.metric) }})
            <span v-if="deltaClassWithThreshold(row.delta, false, row.metric).mutedByThreshold" class="sr-only"> inside the noise threshold</span>
          </span>
          <UiTooltip :text="`${performanceSourceLabel(row.baseSource)}; ${row.baseCount == null ? 'Unavailable' : `p75 across ${row.baseCount} measured URLs`} → ${performanceSourceLabel(row.currentSource)}; ${row.currentCount == null ? 'Unavailable' : `p75 across ${row.currentCount} measured URLs`}`" trigger-as="button">
            <UiIcon name="info" class="size-3" />
          </UiTooltip>
        </div>
        <span class="ml-auto text-xs text-muted">
          p75 across measured URLs
        </span>
      </div>

      <!-- Filter bar -->
      <div class="px-4 py-1.5 border-b border-default flex items-center gap-2.5 flex-wrap">
        <span class="text-label text-muted shrink-0">Route changes</span>
        <div class="relative w-full sm:w-56">
          <UiIcon name="search" class="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-muted pointer-events-none" />
          <UInput name="compare-route-filter" type="search" autocomplete="off" aria-label="Filter routes by URL or path" placeholder="Filter by URL or path…" size="sm" class="min-h-11 w-full sm:min-h-8" :model-value="urlFilter" :ui="{ base: 'pl-8' }" @update:model-value="onFilterInput" />
        </div>

        <USelect
          v-if="hasMultipleDevices && isMobile"
          v-model="deviceSelection"
          :items="[
            { value: 'all', label: 'All devices' },
            { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
            { value: 'desktop', label: 'Desktop', icon: 'monitor' },
          ]"
          aria-label="Filter routes by device"
          size="sm"
          class="min-h-11 w-full sm:min-h-8"
        />

        <UTabs
          v-else-if="hasMultipleDevices"
          v-model="deviceFilter"
          :content="false"
          size="sm"
          :items="[
            { value: '', label: 'All' },
            { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
            { value: 'desktop', label: 'Desktop', icon: 'monitor' },
          ]"
        />

        <UiButton
          v-if="hasActiveFilters"
          purpose="quiet"
          size="xs"
          icon="filter-remove"
          class="min-h-11 sm:min-h-7"
          @click="clearFilters"
        >
          Clear filters
        </UiButton>

        <span class="ml-auto text-xs text-muted tabular-nums">
          {{ report.routes.total }} route{{ report.routes.total === 1 ? '' : 's' }}
        </span>
      </div>

      <!-- Pack changes -->
      <div v-if="otherPackChanges.length" class="border-b border-default">
        <button
          type="button"
          class="px-4 py-2 w-full flex items-center gap-2 hover:bg-elevated/30 transition-colors text-xs"
          :aria-expanded="showPackDetails"
          aria-controls="compare-pack-details"
          @click="showPackDetails = !showPackDetails"
        >
          <UiIcon name="chevron-right" class="size-3.5 text-muted transition-transform" :class="{ 'rotate-90': showPackDetails }" />
          <span class="font-medium">{{ otherPackChanges.length }} pack{{ otherPackChanges.length === 1 ? '' : 's' }} changed</span>
          <span class="text-muted text-xs truncate">
            {{ otherPackChanges.map(p => p.packName).join(', ') }}
          </span>
        </button>
        <div v-if="showPackDetails" id="compare-pack-details" class="px-4 pb-3 pt-1 bg-default/20">
          <UiTableShell compact bordered size="xs" label="Pack changes" class="min-w-0 overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" tabindex="0" role="region" aria-label="Pack changes">
            <template #head>
              <UiTableTh>Pack</UiTableTh>
              <UiTableTh align="right">
                Findings Δ
              </UiTableTh>
              <UiTableTh align="right">
                Critical Δ
              </UiTableTh>
              <UiTableTh align="right">
                Wasted Δ
              </UiTableTh>
            </template>
            <tr v-for="pack in otherPackChanges" :key="pack.packName" class="border-b border-default last:border-0">
              <UiTableTd size="xs" class="font-medium capitalize">
                <span>{{ pack.packName.replace(/-/g, ' ') }}</span>
                <span v-if="!pack.base" class="ml-1.5 text-mini text-dimmed font-normal">(new)</span>
              </UiTableTd>
              <UiTableTd size="xs" align="right" class="tabular-nums text-xs">
                <template v-if="pack.baseSummary?.findings != null || pack.currentSummary?.findings != null">
                  {{ pack.baseSummary?.findings ?? '—' }}
                  <UiIcon name="next" class="size-2.5 inline mx-0.5 text-muted/40" />
                  <span :class="packDeltaClass(pack.baseSummary?.findings, pack.currentSummary?.findings)">
                    {{ pack.currentSummary?.findings ?? '—' }}
                  </span>
                </template>
                <span v-else class="text-dimmed">—</span>
              </UiTableTd>
              <UiTableTd size="xs" align="right" class="tabular-nums text-xs">
                <template v-if="(pack.baseSummary?.critical ?? 0) || (pack.currentSummary?.critical ?? 0)">
                  {{ pack.baseSummary?.critical ?? 0 }}
                  <UiIcon name="next" class="size-2.5 inline mx-0.5 text-muted/40" />
                  <span :class="packDeltaClass(pack.baseSummary?.critical, pack.currentSummary?.critical)">
                    {{ pack.currentSummary?.critical ?? 0 }}
                  </span>
                </template>
                <span v-else class="text-dimmed">—</span>
              </UiTableTd>
              <UiTableTd size="xs" align="right" class="tabular-nums text-xs">
                <template v-if="(pack.baseSummary?.totalBytesSavable ?? 0) || (pack.currentSummary?.totalBytesSavable ?? 0)">
                  {{ fmtBytes(pack.baseSummary?.totalBytesSavable ?? 0) }}
                  <UiIcon name="next" class="size-2.5 inline mx-0.5 text-muted/40" />
                  <span :class="packDeltaClass(pack.baseSummary?.totalBytesSavable, pack.currentSummary?.totalBytesSavable)">
                    {{ fmtBytes(pack.currentSummary?.totalBytesSavable ?? 0) }}
                  </span>
                </template>
                <span v-else class="text-dimmed">—</span>
              </UiTableTd>
            </tr>
          </UiTableShell>
        </div>
      </div>

      <!-- Main split: table left, detail right -->
      <SplitterGroup :direction="isMobile ? 'vertical' : 'horizontal'" class="flex-1 min-h-0 min-w-0 overflow-hidden max-md:h-[70vh] max-md:flex-none">
        <SplitterPanel :default-size="62" :min-size="35" class="min-w-0">
          <div class="h-full overflow-auto">
            <UiTable
              v-model:sorting="tableSorting"
              label="Route changes"
              :columns="compareColumns"
              :data="report.routes.items"
              :row-id="(r) => rowKey(r)"
              enable-sorting
              manual-sorting
              row-clickable
              disable-pagination
              :row-class="(r) => selectedRowKey === rowKey(r) ? 'bg-elevated' : ''"
              @row-click="(r) => { selectedRowKey = rowKey(r) }"
              @sort-column="onSortColumn"
            >
              <template #empty>
                <div class="flex min-h-48 flex-col items-center justify-center gap-3 px-4 text-center">
                  <div>
                    <p class="font-medium text-default">
                      No routes match these filters
                    </p>
                    <p class="mt-1 text-sm text-muted">
                      Clear filters to restore all route changes for this scan pair.
                    </p>
                  </div>
                  <UiButton v-if="hasActiveFilters" purpose="secondary" size="sm" @click="clearFilters">
                    Clear filters
                  </UiButton>
                </div>
              </template>
            </UiTable>

            <div v-if="totalPages > 1" class="flex items-center justify-between px-4 py-2 border-t border-default sticky bottom-0 bg-default">
              <span class="text-xs text-muted">Page {{ page }} of {{ totalPages }}</span>
              <div class="flex gap-1">
                <UiButton purpose="secondary" size="sm" :disabled="page <= 1" icon="chevron-left" aria-label="Go to previous page" @click="page--" />
                <UiButton purpose="secondary" size="sm" :disabled="page >= totalPages" icon="chevron-right" aria-label="Go to next page" @click="page++" />
              </div>
            </div>
          </div>
        </SplitterPanel>

        <SplitterResizeHandle
          class="bg-[var(--ui-border)]/40 hover:bg-accented transition-colors data-[state=drag]:bg-inverted/60"
          :class="isMobile ? 'h-1.5 w-full' : 'w-1.5'"
        />

        <SplitterPanel :default-size="38" :min-size="25" class="min-w-0">
          <div v-if="selectedRow" class="h-full overflow-auto p-4 space-y-4">
            <div>
              <h2 class="font-mono text-sm font-medium break-all">
                {{ selectedRow.url }}
              </h2>
              <div class="flex items-center gap-2 mt-1">
                <UiChip purpose="count">
                  {{ selectedRow.device }}
                </UiChip>
                <UiStatusBadge :status="compareStatusSemantic(selectedRow.status)" :label="selectedRow.status" class="capitalize" />
                <NuxtLink
                  v-if="selectedRouteDetailLink"
                  :to="selectedRouteDetailLink"
                  class="text-xs text-muted hover:text-default inline-flex items-center gap-1"
                  @click="openSelectedRouteSlideover"
                >
                  <UiIcon name="external" class="size-2.5" />
                  Open route detail
                </NuxtLink>
              </div>
            </div>

            <UiTableShell bordered compact size="sm" label="Route metric comparison" class="min-w-0 overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary" tabindex="0" role="region" aria-label="Route metric comparison">
              <template #head>
                <UiTableTh>Metric</UiTableTh>
                <UiTableTh align="right">
                  Base
                </UiTableTh>
                <UiTableTh align="right">
                  Current
                </UiTableTh>
                <UiTableTh align="right">
                  Delta
                </UiTableTh>
              </template>
              <template v-for="group in detailGroups" :key="group.id">
                <tr class="border-b border-default bg-elevated/40">
                  <th colspan="4" scope="colgroup" class="px-3 py-1.5 text-left text-label text-muted font-medium">
                    <span class="inline-flex items-center gap-1.5">
                      {{ group.label }}
                      <UiTooltip v-if="group.tooltip" :text="group.tooltip" trigger-as="button">
                        <UiIcon name="info" class="size-2.5 opacity-60" />
                      </UiTooltip>
                    </span>
                  </th>
                </tr>
                <tr v-for="m in group.metrics" :key="m.key" class="border-b border-default last:border-0">
                  <UiTableTd size="sm" class="font-medium">
                    <UiTooltip v-if="m.hint" :text="m.hint" trigger-as="button">
                      <span>{{ m.label }}</span>
                    </UiTooltip>
                    <span v-else>{{ m.label }}</span>
                  </UiTableTd>
                  <UiTableTd size="sm" align="right" class="tabular-nums">
                    {{ fmtMetric(selectedRow.base?.[m.key] ?? null, m.score, m.key) }}
                  </UiTableTd>
                  <UiTableTd size="sm" align="right" class="tabular-nums">
                    {{ fmtMetric(selectedRow.current?.[m.key] ?? null, m.score, m.key) }}
                  </UiTableTd>
                  <UiTableTd
                    size="sm"
                    align="right"
                    class="tabular-nums font-medium"
                    :class="deltaClassWithThreshold(selectedRow.deltas?.[m.key], m.score, m.thresholdKey).klass"
                  >
                    {{ fmtDelta(selectedRow.deltas?.[m.key], m.score, m.key) }}
                    <span v-if="deltaClassWithThreshold(selectedRow.deltas?.[m.key], m.score, m.thresholdKey).mutedByThreshold" class="sr-only"> inside the noise threshold</span>
                  </UiTableTd>
                </tr>
              </template>
              <tr class="border-b border-default bg-elevated/40" :class="!showLegacyMetrics && 'last:border-0'">
                <th colspan="4" scope="colgroup" class="px-3 py-1 text-left">
                  <button
                    type="button"
                    class="min-h-6 w-full text-label text-muted hover:text-default transition-colors flex items-center gap-1.5"
                    :aria-expanded="showLegacyMetrics"
                    @click="showLegacyMetrics = !showLegacyMetrics"
                  >
                    <UiIcon name="chevron-right" class="size-3 transition-transform" :class="{ 'rotate-90': showLegacyMetrics }" />
                    Diagnostics ({{ DIAGNOSTIC_METRICS.length }})
                  </button>
                </th>
              </tr>
              <template v-if="showLegacyMetrics">
                <tr v-for="m in DIAGNOSTIC_METRICS" :key="m.key" class="border-b border-default last:border-0">
                  <UiTableTd size="sm" class="font-medium text-muted">
                    <UiTooltip :text="m.hint" trigger-as="button">
                      <span>{{ m.label }}</span>
                    </UiTooltip>
                  </UiTableTd>
                  <UiTableTd size="sm" align="right" class="tabular-nums">
                    {{ fmtMetric(selectedRow.base?.[m.key] ?? null, m.score, m.key) }}
                  </UiTableTd>
                  <UiTableTd size="sm" align="right" class="tabular-nums">
                    {{ fmtMetric(selectedRow.current?.[m.key] ?? null, m.score, m.key) }}
                  </UiTableTd>
                  <UiTableTd
                    size="sm"
                    align="right"
                    class="tabular-nums font-medium"
                    :class="deltaClassWithThreshold(selectedRow.deltas?.[m.key], m.score, m.thresholdKey).klass"
                  >
                    {{ fmtDelta(selectedRow.deltas?.[m.key], m.score, m.key) }}
                    <span v-if="deltaClassWithThreshold(selectedRow.deltas?.[m.key], m.score, m.thresholdKey).mutedByThreshold" class="sr-only"> inside the noise threshold</span>
                  </UiTableTd>
                </tr>
              </template>
            </UiTableShell>
          </div>

          <div v-else class="h-full flex items-center justify-center text-sm text-muted p-4 text-center">
            <div class="space-y-2">
              <UiIcon name="mouse-pointer" class="size-8 mx-auto text-muted/40" />
              <p>Select a route to see the full metric breakdown.</p>
            </div>
          </div>
        </SplitterPanel>
      </SplitterGroup>
    </template>

    <RouteInspectSlideover />
  </div>
</template>
