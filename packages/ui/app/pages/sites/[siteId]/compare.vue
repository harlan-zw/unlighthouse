<script setup lang="ts">
import type { CompareRouteRow, ScanId } from '@unlighthouse/contracts'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import type { CompareDeviceFilter } from '~/features/compare/workflow'
import { useMediaQuery } from '@vueuse/core'
import CompareRouteDetail from '~/features/compare/components/CompareRouteDetail.vue'
import CompareThresholdsPopover from '~/features/compare/components/CompareThresholdsPopover.vue'
import {
  CATEGORY_METRICS,
  columnSortingState,
  compareStatusSemantic,
  consistentScoreDeltaPoints,
  createComparePresentation,
  cwvVerdictColor,
  fmtCwvP75,
  formatCheckDelta,
  formatCompareScanOption,
  formatMetricDelta,
  formatScorePointsDelta,
  resolveCompareSortKey,
  resolveSummaryStats,
  compareRowKey as rowKey,
  scorePoints,
  shortMetricLabel,
  SORT_OPTIONS,
} from '~/features/compare/presentation'
import { comparisonRouteSetNotice } from '~/features/compare/state'
import { useCompareWorkflow } from '~/features/compare/workflow'
import RouteInspectSlideover from '~/features/scan/components/RouteInspectSlideover.vue'
import { performanceSourceLabel } from '~/features/scan/pack-presentation'
import { scanLinkPath } from '~/features/scan/scan-links'

definePageMeta({ layout: 'site', fluid: true })

const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()
const { fmtScore, fmtMetric, fmtTimestamp, fmtBytes } = createFormatters()
const isDesktop = useMediaQuery('(min-width: 1024px)')

const {
  siteId,
  resolvedSiteUrl,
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
  refreshHistory,
  otherScans,
  currentScans,
  isResolvingPair,
  comparing,
  requestState,
  compareError,
  packError,
  pairCompatibility,
  baseIsNewerThanCurrent,
  statusFilter,
  deviceFilter,
  sharedDevices,
  searchInput,
  urlFilter,
  page,
  sortKey,
  selectedRowKey,
  selectedRow,
  hasPrevRow,
  hasNextRow,
  stepSelectedRow,
  appliedThresholds,
  draftThresholds,
  activeThresholdCount,
  activeThresholdPreset,
  applyThresholdPreset,
  applyDraftThresholds,
  resetThresholds,
  syncDraftThresholds,
  updateDraftThreshold,
  report,
  copyingMarkdown,
  copyingLink,
  showPackDetails,
  copyAsMarkdown,
  copyLink,
  cwvP75Rows,
  otherPackChanges,
  selectBaseScan,
  selectCurrentScan,
  retryComparison,
  retryPacks,
  swapDirection,
  onFilterInput,
  toggleStatusFilter,
  setDeviceFilter,
  setSortKey,
  setPage,
  clearFilters,
  hasMultipleDevices,
  totalPages,
  verdict,
  shortId,
} = useCompareWorkflow()

const showCwvColumns = ref(false)
const mobileDetailOpen = ref(false)

watch(isDesktop, (desktop) => {
  if (desktop)
    mobileDetailOpen.value = false
})

watch([baseScanId, currentScanId], () => {
  mobileDetailOpen.value = false
})

// Auto-reveal CWV delta columns if the user picks a CWV sort.
watch(sortKey, (next) => {
  if (next.startsWith('delta-lcp-') || next.startsWith('delta-cls-'))
    showCwvColumns.value = true
})

const deviceFilterModel = computed<CompareDeviceFilter>({
  get: () => deviceFilter.value,
  set: (value: CompareDeviceFilter) => setDeviceFilter(value),
})

const runScanPrefill = computed(() =>
  resolvedSiteUrl.value
  || currentMeta.value?.site
  || (siteId.value
    ? `https://${siteId.value}`
    : undefined),
)

const baseSelectItems = computed(() =>
  otherScans.value.map((scan) => {
    const parts = formatCompareScanOption(scan, fmtTimestamp)
    return {
      value: scan.scanId,
      label: parts.label,
      branch: parts.branch ?? '',
      device: parts.device,
      shortId: shortId(scan.scanId),
      parts,
    }
  }),
)

const currentSelectItems = computed(() =>
  currentScans.value.map((scan) => {
    const parts = formatCompareScanOption(scan, fmtTimestamp)
    return {
      value: scan.scanId,
      label: parts.label,
      branch: parts.branch ?? '',
      device: parts.device,
      shortId: shortId(scan.scanId),
      parts,
    }
  }),
)

function onSelectBaseScan(value: unknown) {
  if (typeof value === 'string' && value)
    selectBaseScan(value as ScanId)
}

function onSelectCurrentScan(value: unknown) {
  if (typeof value === 'string' && value)
    selectCurrentScan(value as ScanId)
}

function onSelectSort(value: unknown) {
  if (typeof value === 'string' && value)
    setSortKey(value)
}

const routeSetNotice = computed(() => report.value
  ? comparisonRouteSetNotice(report.value.summary)
  : null)

const hasActiveFilters = computed(() =>
  statusFilter.value !== 'all'
  || deviceFilter.value !== ''
  || urlFilter.value !== ''
  || sortKey.value !== 'delta-perf-desc',
)

const pairHasPartialDeviceOverlap = computed(() =>
  pairCompatibility.value._tag === 'ready'
  && (pairCompatibility.value.baseOnlyDevices.length > 0 || pairCompatibility.value.currentOnlyDevices.length > 0),
)

const sharedDeviceLabel = computed(() =>
  sharedDevices.value.map(device => device === 'mobile'
    ? 'Mobile'
    : 'Desktop').join(' and '),
)

usePageTitle(computed(() => {
  const siteTitle = formatTitleSite(currentMeta.value?.site || resolvedSiteUrl.value)
  return siteTitle
    ? `Compare Scans - ${siteTitle}`
    : 'Compare Scans'
}))

const presentation = computed(() => createComparePresentation({
  thresholds: appliedThresholds,
  fmtMetric,
}))

const summaryStats = computed(() => report.value
  ? resolveSummaryStats(report.value, baseMeta.value, currentMeta.value, deviceFilter.value)
  : null)

const categoryDeltaRows = computed(() =>
  (summaryStats.value?.categoryDeltas ?? []).map((cd) => {
    const deltaPts = consistentScoreDeltaPoints(cd.base, cd.current, cd.delta)
    const deltaKlass = deltaPts == null || deltaPts === 0
      ? 'text-muted'
      : presentation.value.deltaClassWithThreshold(deltaPts / 100, true, cd.category).klass
    return {
      ...cd,
      baseText: scorePoints(cd.base) ?? '—',
      currentText: scorePoints(cd.current) ?? '—',
      deltaText: formatScorePointsDelta(deltaPts),
      deltaKlass,
    }
  }),
)

const checkChangeRows = computed(() =>
  otherPackChanges.value.map(pack => ({
    pack,
    label: pack.packName.replace(/-/g, ' '),
    to: checkPackTo(pack),
    findings: formatCheckDelta(pack.baseSummary?.findings, pack.currentSummary?.findings),
    critical: formatCheckDelta(pack.baseSummary?.critical, pack.currentSummary?.critical, val => String(val), true),
    wasted: formatCheckDelta(pack.baseSummary?.totalBytesSavable, pack.currentSummary?.totalBytesSavable, val => fmtBytes(val), true),
  })),
)

const avgDeltaPoints = computed(() =>
  summaryStats.value
    ? consistentScoreDeltaPoints(null, null, summaryStats.value.avgScoreDelta)
    : null,
)

const avgDeltaPresentation = computed(() => {
  const pts = avgDeltaPoints.value
  if (pts == null)
    return { text: '—', klass: 'text-muted' }
  if (pts === 0)
    return { text: '0', klass: 'text-muted' }
  return {
    text: formatScorePointsDelta(pts),
    klass: presentation.value.deltaClassWithThreshold(pts / 100, true, 'performance').klass,
  }
})

const hasAgenticColumn = computed(() =>
  (report.value?.routes.items ?? []).some(
    row => row.base?.scoreAgenticBrowsing != null || row.current?.scoreAgenticBrowsing != null,
  ),
)

const IconCmp = resolveComponent('UiIcon')
const UiChipCmp = resolveComponent('UiChip')
const UiStatusBadgeCmp = resolveComponent('UiStatusBadge')
const UiTooltipCmp = resolveComponent('UiTooltip')

const tableSorting = computed({
  get: () => columnSortingState(sortKey.value),
  set: () => {},
})

function onSortColumn(columnId: string) {
  setSortKey(resolveCompareSortKey(sortKey.value, columnId))
}

function onRowClick(row: CompareRouteRow) {
  selectedRowKey.value = rowKey(row)
  if (!isDesktop.value)
    mobileDetailOpen.value = true
}

function renderTableDeltaCell(cell: ReturnType<ReturnType<typeof createComparePresentation>['rowScoreCell']>) {
  if (cell.kind === 'added' || cell.kind === 'removed') {
    return h(UiChipCmp, {
      purpose: 'tag',
      size: 'xs',
      tabular: true,
    }, {
      default: () => cell.label,
    })
  }
  return h('span', {
    class: ['tabular-nums text-xs', cell.klass],
  }, [
    cell.value,
    cell.mutedByThreshold
      ? h('span', { class: 'sr-only' }, ' (inside the noise threshold)')
      : null,
  ])
}

const compareColumns = computed<UiTableColumn<CompareRouteRow>[]>(() => {
  const cols: UiTableColumn<CompareRouteRow>[] = [
    {
      id: 'path',
      header: 'Path',
      enableSorting: true,
      headClass: 'min-w-[180px]',
      cellClass: 'font-mono text-xs',
      cell: ({ row }) => {
        const displayPath = row.original.path || row.original.url
        return h(UiTooltipCmp, { text: row.original.url, triggerAs: 'child' }, {
          default: () => h('span', {
            class: 'block truncate max-w-[220px] sm:max-w-[300px] font-mono',
          }, displayPath),
        })
      },
    },
    {
      id: 'status',
      header: 'Status',
      enableSorting: false,
      headClass: 'w-24',
      cell: ({ row }) => h(UiStatusBadgeCmp, {
        status: compareStatusSemantic(row.original.status),
        label: row.original.status,
        class: 'capitalize',
      }),
    },
  ]

  if (hasMultipleDevices.value && !deviceFilter.value) {
    cols.push({
      id: 'device',
      header: 'Device',
      enableSorting: false,
      align: 'center',
      headClass: 'w-20',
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
    if (m.key === 'scoreAgenticBrowsing' && !hasAgenticColumn.value)
      continue
    cols.push({
      id: m.key,
      header: `${shortMetricLabel(m.key, m.label)} Δ`,
      tooltip: `${m.label} score delta (points)`,
      enableSorting: true,
      align: 'right',
      headClass: 'w-16',
      cell: ({ row }) => renderTableDeltaCell(
        presentation.value.rowScoreCell(row.original, m.key, m.thresholdKey),
      ),
    })
  }

  if (showCwvColumns.value) {
    cols.push(
      {
        id: 'lcp',
        header: 'LCP Δ',
        tooltip: 'Largest Contentful Paint delta',
        enableSorting: true,
        align: 'right',
        headClass: 'w-20',
        cell: ({ row }) => renderTableDeltaCell(
          presentation.value.rowMetricDeltaCell(row.original, 'lcp', 'lcp'),
        ),
      },
      {
        id: 'cls',
        header: 'CLS Δ',
        tooltip: 'Cumulative Layout Shift delta',
        enableSorting: true,
        align: 'right',
        headClass: 'w-20',
        cell: ({ row }) => renderTableDeltaCell(
          presentation.value.rowMetricDeltaCell(row.original, 'cls', 'cls'),
        ),
      },
      {
        id: 'inp',
        header: 'INP Δ',
        tooltip: 'Interaction to Next Paint delta',
        enableSorting: false,
        align: 'right',
        headClass: 'w-20',
        cell: ({ row }) => renderTableDeltaCell(
          presentation.value.rowMetricDeltaCell(row.original, 'inp', 'inp'),
        ),
      },
    )
  }

  return cols
})

function checkPackTo(pack: { packName: string, current: unknown | null }) {
  const targetScanId = pack.current != null
    ? currentScanId.value
    : baseScanId.value
  if (!targetScanId)
    return undefined
  const basePath = `/sites/${encodeURIComponent(siteId.value)}/scans/${encodeURIComponent(targetScanId)}/packs/${encodeURIComponent(pack.packName)}`
  return deviceFilter.value
    ? {
        path: basePath,
        query: { device: deviceFilter.value },
      }
    : basePath
}

const selectedPositionLabel = computed(() => {
  const items = report.value?.routes.items ?? []
  if (!items.length || !selectedRow.value)
    return undefined
  const idx = items.findIndex(r => rowKey(r) === rowKey(selectedRow.value!))
  return idx >= 0
    ? `${idx + 1} / ${items.length}`
    : undefined
})

const singleScanCategories = computed(() => {
  const scores = currentMeta.value?.summary?.scoresByCategory
  if (!scores)
    return []
  return [
    { key: 'performance', label: 'Performance', value: scores.performance },
    { key: 'accessibility', label: 'Accessibility', value: scores.accessibility },
    { key: 'seo', label: 'SEO', value: scores.seo },
    { key: 'best-practices', label: 'Best Practices', value: scores['best-practices'] },
  ].filter(item => item.value != null)
})
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader title="Compare scans" flush stack-actions-on-mobile>
      <template #actions>
        <div class="flex flex-wrap items-center gap-2">
          <CompareThresholdsPopover
            :draft-thresholds="draftThresholds"
            :active-threshold-count="activeThresholdCount"
            :active-threshold-preset="activeThresholdPreset"
            :can-apply="pairCompatibility._tag === 'ready'"
            @apply-preset="applyThresholdPreset"
            @apply-draft="applyDraftThresholds"
            @reset="resetThresholds"
            @sync-draft="syncDraftThresholds"
            @update-field="updateDraftThreshold"
          />

          <UiButton
            purpose="secondary"
            size="sm"
            :loading="copyingLink"
            :disabled="copyingLink || !currentScanId"
            icon="link"
            class="min-h-11 sm:min-h-8"
            @click="copyLink"
          >
            Copy link
          </UiButton>

          <UiButton
            purpose="secondary"
            size="sm"
            :loading="copyingMarkdown"
            :disabled="copyingMarkdown || !report"
            icon="copy"
            class="min-h-11 sm:min-h-8"
            @click="copyAsMarkdown"
          >
            Copy markdown
          </UiButton>
        </div>
      </template>
    </UiPageHeader>

    <!-- Errors surface before empty or comparison states -->
    <QueryError v-if="currentMetaError" :error="currentMetaError" :on-retry="refreshCurrentMeta" retry-label="Retry current scan" />
    <QueryError v-if="baseMetaError" :error="baseMetaError" :on-retry="refreshBaseMeta" retry-label="Retry base scan" />
    <QueryError v-if="historyError" :error="historyError" :on-retry="refreshHistory" retry-label="Retry scan history" />

    <!-- Top comparison bar: Base (Before) <-> Current (After) + Device scope -->
    <section aria-label="Scan pair selection" class="rounded-lg border border-default bg-default p-3">
      <div class="flex flex-col gap-3 lg:flex-row lg:items-end">
        <div class="min-w-0 flex-1 space-y-1">
          <label for="compare-base-scan" class="text-label text-muted block">Base (Before)</label>
          <div class="flex items-center gap-1.5">
            <UiSelect
              id="compare-base-scan"
              :model-value="baseScanId"
              searchable
              search-placeholder="Search scans..."
              value-key="value"
              :items="baseSelectItems"
              :filter-fields="['label', 'branch', 'device', 'shortId']"
              placeholder="Select base scan"
              aria-label="Base (Before) scan"
              size="sm"
              class="min-h-11 w-full min-w-0 sm:min-h-8"
              :ui="{ content: 'w-96 max-w-[calc(100vw-2rem)]' }"
              @update:model-value="onSelectBaseScan"
            >
              <template #item="{ item }">
                <div class="flex min-w-0 flex-1 items-center gap-2 text-xs">
                  <span class="truncate text-default">{{ item.parts.timestamp }}</span>
                  <span class="tabular-nums font-medium text-default shrink-0">{{ item.parts.scoreLabel }}</span>
                  <span class="text-muted shrink-0">{{ item.parts.routeCountLabel }}</span>
                  <UiChip v-if="item.parts.branch" purpose="tag" size="xs" icon="git" mono>
                    {{ item.parts.branch }}
                  </UiChip>
                  <UiChip purpose="count" size="xs">
                    {{ item.parts.device }}
                  </UiChip>
                  <span class="ml-auto font-mono text-dimmed shrink-0">{{ item.shortId }}</span>
                </div>
              </template>
            </UiSelect>

            <UiTooltip v-if="baseScanId" :text="baseMeta ? `View Base report (${fmtTimestamp(baseMeta.startedAt, 'short')})` : 'View Base report'" trigger-as="child">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="external"
                :to="scanLinkPath(encodeURIComponent(siteId), baseScanId)"
                :aria-label="`Open Base scan ${shortId(baseScanId)}`"
                class="min-h-11 min-w-11 shrink-0 justify-center sm:min-h-8 sm:min-w-8"
              />
            </UiTooltip>
          </div>
        </div>

        <div class="flex items-center justify-center lg:pb-0.5">
          <UiTooltip text="Swap Base and Current" trigger-as="child">
            <UiButton
              purpose="quiet"
              size="xs"
              icon="i-lucide-arrow-left-right"
              :disabled="!baseScanId || !currentScanId"
              aria-label="Swap Base and Current scans"
              class="min-h-11 min-w-11 shrink-0 justify-center sm:min-h-8 sm:min-w-8"
              @click="swapDirection"
            />
          </UiTooltip>
        </div>

        <div class="min-w-0 flex-1 space-y-1">
          <label for="compare-current-scan" class="text-label text-muted block">Current (After)</label>
          <div class="flex items-center gap-1.5">
            <UiSelect
              id="compare-current-scan"
              :model-value="currentScanId"
              searchable
              search-placeholder="Search scans..."
              value-key="value"
              :items="currentSelectItems"
              :filter-fields="['label', 'branch', 'device', 'shortId']"
              placeholder="Select current scan"
              aria-label="Current (After) scan"
              size="sm"
              class="min-h-11 w-full min-w-0 sm:min-h-8"
              :ui="{ content: 'w-96 max-w-[calc(100vw-2rem)]' }"
              @update:model-value="onSelectCurrentScan"
            >
              <template #item="{ item }">
                <div class="flex min-w-0 flex-1 items-center gap-2 text-xs">
                  <span class="truncate text-default">{{ item.parts.timestamp }}</span>
                  <span class="tabular-nums font-medium text-default shrink-0">{{ item.parts.scoreLabel }}</span>
                  <span class="text-muted shrink-0">{{ item.parts.routeCountLabel }}</span>
                  <UiChip v-if="item.parts.branch" purpose="tag" size="xs" icon="git" mono>
                    {{ item.parts.branch }}
                  </UiChip>
                  <UiChip purpose="count" size="xs">
                    {{ item.parts.device }}
                  </UiChip>
                  <span class="ml-auto font-mono text-dimmed shrink-0">{{ item.shortId }}</span>
                </div>
              </template>
            </UiSelect>

            <UiTooltip v-if="currentScanId" :text="currentMeta ? `View Current report (${fmtTimestamp(currentMeta.startedAt, 'short')})` : 'View Current report'" trigger-as="child">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="external"
                :to="scanLinkPath(encodeURIComponent(siteId), currentScanId)"
                :aria-label="`Open Current scan ${shortId(currentScanId)}`"
                class="min-h-11 min-w-11 shrink-0 justify-center sm:min-h-8 sm:min-w-8"
              />
            </UiTooltip>
          </div>
        </div>

        <div v-if="hasMultipleDevices" class="space-y-1 shrink-0">
          <span class="text-label text-muted block">Device</span>
          <UiTogglePill
            v-model="deviceFilterModel"
            size="sm"
            label="Filter comparison by device"
            :options="[
              { value: '', label: 'All' },
              { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
              { value: 'desktop', label: 'Desktop', icon: 'monitor' },
            ]"
          />
        </div>
      </div>
    </section>

    <!-- Wait for history / currentMeta / autoBase resolution before showing any empty state -->
    <div v-if="isResolvingPair" class="mx-auto max-w-4xl space-y-4 py-8" role="status" aria-label="Resolving scan pair">
      <div class="flex items-center justify-center gap-3 text-sm text-muted">
        <UiIcon name="loading" class="size-5 animate-spin" aria-hidden="true" />
        Finding scan baseline...
      </div>
      <UiSkeleton class="h-16 w-full" />
      <UiSkeleton class="h-48 w-full" />
    </div>

    <!-- Empty state: 0 completed scans -->
    <div v-else-if="pairCompatibility._tag === 'missing-current' && !historyError" class="mx-auto max-w-2xl py-8">
      <UiEmptyState
        icon="radar"
        title="Run a scan to create the current result"
        description="Compare needs at least two completed scans with audited routes."
        compact
      >
        <UiButton v-if="!isStatic" purpose="cta" icon="radar" @click="openRunScan(runScanPrefill)">
          Run first scan
        </UiButton>
      </UiEmptyState>
    </div>

    <!-- Empty state: missing Base (either 1 scan total or viewing oldest scan) -->
    <div v-else-if="pairCompatibility._tag === 'missing-base' && !historyError && !currentMetaError" class="mx-auto max-w-2xl space-y-4 py-8">
      <UiEmptyState
        icon="i-lucide-arrow-left-right"
        :title="otherScans.length ? 'Choose a Base scan' : 'Run one more scan to create a baseline'"
        :description="otherScans.length ? 'No older completed scan exists before this run. Pick any scan in Base (Before) above.' : 'This site has one completed scan. Run another scan to compare changes.'"
        compact
      >
        <UiButton v-if="!otherScans.length && !isStatic" purpose="cta" icon="radar" @click="openRunScan(runScanPrefill)">
          Run another scan
        </UiButton>
      </UiEmptyState>

      <UiCard v-if="!otherScans.length && currentMeta" size="sm" title="Existing scan summary">
        <template #actions>
          <UiButton purpose="secondary" size="xs" :to="scanLinkPath(encodeURIComponent(siteId), currentMeta.scanId)">
            View report
          </UiButton>
        </template>
        <div class="space-y-3 text-xs">
          <div class="flex flex-wrap items-center gap-2 text-muted">
            <span class="font-medium text-default">{{ fmtTimestamp(currentMeta.startedAt, 'short') }}</span>
            <span>{{ currentMeta.summary?.completed ?? currentMeta.summary?.routes ?? 0 }} routes</span>
            <UiChip purpose="count" size="xs">
              {{ currentMeta.summary?.devices?.length ? currentMeta.summary.devices.join(', ') : currentMeta.device }}
            </UiChip>
            <UiChip v-if="currentMeta.ciBranch" purpose="tag" size="xs" icon="git" mono>
              {{ currentMeta.ciBranch }}
            </UiChip>
            <span class="ml-auto font-medium text-default tabular-nums">
              Overall {{ fmtScore(currentMeta.summary?.scoreAverage) }}
            </span>
          </div>
          <div v-if="singleScanCategories.length" class="grid grid-cols-2 gap-2 sm:grid-cols-4">
            <div v-for="cat in singleScanCategories" :key="cat.key" class="rounded-md border border-default px-3 py-2">
              <div class="text-muted">
                {{ cat.label }}
              </div>
              <div class="numerals-display text-base font-semibold text-default tabular-nums">
                {{ fmtScore(cat.value) }}
              </div>
            </div>
          </div>
        </div>
      </UiCard>
    </div>

    <!-- Compatibility errors -->
    <div v-else-if="pairCompatibility._tag === 'same-scan'" class="mx-auto max-w-2xl py-6">
      <UiAlert
        status="warning"
        title="Choose two different scans"
        description="Base and Current point to the same scan. Choose another result in either selector."
        :animated="false"
      />
    </div>

    <div v-else-if="pairCompatibility._tag === 'different-site'" class="mx-auto max-w-2xl py-6">
      <UiAlert
        status="error"
        title="Scans belong to different sites"
        description="Base and Current must share the same origin. Choose both scans from this site's completed history."
        :animated="false"
      />
    </div>

    <div v-else-if="pairCompatibility._tag === 'no-shared-device'" class="mx-auto max-w-2xl py-6">
      <UiAlert
        status="warning"
        title="Scans have no shared device"
        :description="`Base contains ${pairCompatibility.baseDevices.join(', ')}; Current contains ${pairCompatibility.currentDevices.join(', ')}. Choose scans with Mobile or Desktop in common.`"
        :animated="false"
      />
    </div>

    <!-- Metadata / initial comparison loading -->
    <div v-else-if="pairCompatibility._tag === 'loading-metadata' && (currentMetaStatus === 'pending' || baseMetaStatus === 'pending')" class="mx-auto max-w-4xl space-y-4 py-8" role="status" aria-label="Loading scan metadata">
      <div class="flex items-center justify-center gap-3 text-sm text-muted">
        <UiIcon name="loading" class="size-5 animate-spin" aria-hidden="true" />
        Loading scan metadata...
      </div>
      <UiSkeleton class="h-16 w-full" />
      <UiSkeleton class="h-48 w-full" />
    </div>

    <div v-else-if="compareError && !report">
      <QueryError :error="compareError" :on-retry="retryComparison" retry-label="Retry comparison" />
    </div>

    <div v-else-if="!report && !currentMetaError && !baseMetaError" class="mx-auto max-w-4xl space-y-4 py-8" role="status" aria-live="polite" aria-label="Comparing route metrics">
      <div class="flex items-center justify-center gap-3 text-sm font-medium text-default">
        <UiIcon name="loading" class="size-5 animate-spin text-muted" aria-hidden="true" />
        Comparing route metrics...
      </div>
      <UiSkeleton class="h-16 w-full" />
      <div class="grid gap-4 lg:grid-cols-12">
        <UiSkeleton class="h-64 w-full lg:col-span-7 xl:col-span-8" />
        <UiSkeleton class="h-64 w-full lg:col-span-5 xl:col-span-4" />
      </div>
    </div>

    <!-- Comparison Report -->
    <template v-else-if="report">
      <UiAlert
        v-if="baseIsNewerThanCurrent"
        status="warning"
        title="Base is newer than Current; deltas are reversed"
        :animated="false"
      >
        <template #action>
          <UiButton purpose="secondary" size="xs" icon="i-lucide-arrow-left-right" @click="swapDirection">
            Swap scans
          </UiButton>
        </template>
      </UiAlert>

      <QueryError v-if="compareError" :error="compareError" :on-retry="retryComparison" retry-label="Retry comparison" />

      <UiAlert
        v-if="requestState._tag === 'partial' && packError"
        status="warning"
        title="Route comparison ready; check summaries unavailable"
        :description="`${packError.message} Route results remain usable.`"
        :animated="false"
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
        :description="`${sharedDeviceLabel} exists in both scans. Single-side devices appear added or removed; filter to ${sharedDeviceLabel} for like-for-like comparison.`"
        :animated="false"
      >
        <template v-if="sharedDevices.length === 1 && deviceFilter !== sharedDevices[0]" #action>
          <UiButton purpose="secondary" size="xs" @click="setDeviceFilter(sharedDevices[0]!)">
            Filter to {{ sharedDeviceLabel }}
          </UiButton>
        </template>
      </UiAlert>

      <UiAlert
        v-if="routeSetNotice"
        status="warning"
        icon="info"
        title="Route set changed"
        :description="routeSetNotice"
        :animated="false"
      />

      <!-- 2-Tier Summary -->
      <section aria-label="Comparison summary" class="rounded-lg border border-default bg-default divide-y divide-default">
        <!-- Tier 1: Verdict, status filter pills, and category deltas -->
        <div class="p-3 space-y-3">
          <div class="flex flex-wrap items-center gap-3">
            <UiStatusBadge v-if="verdict" prominent :status="verdict.semantic" :label="verdict.text" />

            <div class="flex flex-wrap items-center gap-1.5 text-xs" role="group" aria-label="Filter routes by change status">
              <button
                type="button"
                class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="statusFilter === 'all' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
                :aria-pressed="statusFilter === 'all'"
                @click="toggleStatusFilter('all')"
              >
                <span>Total</span>
                <span class="numerals-display font-semibold text-default">{{ report.summary.totalRoutes }}</span>
              </button>

              <button
                v-if="report.summary.changedRoutes || statusFilter === 'changed'"
                type="button"
                class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="statusFilter === 'changed' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
                :aria-pressed="statusFilter === 'changed'"
                @click="toggleStatusFilter('changed')"
              >
                <span>Changed</span>
                <span class="numerals-display font-semibold text-default">{{ report.summary.changedRoutes }}</span>
              </button>

              <button
                type="button"
                class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="statusFilter === 'regressed' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
                :aria-pressed="statusFilter === 'regressed'"
                @click="toggleStatusFilter('regressed')"
              >
                <span>Regressed</span>
                <span
                  class="numerals-display font-semibold"
                  :class="report.summary.regressedRoutes > 0 ? 'text-error' : 'text-muted'"
                >{{ report.summary.regressedRoutes }}</span>
              </button>

              <button
                type="button"
                class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="statusFilter === 'improved' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
                :aria-pressed="statusFilter === 'improved'"
                @click="toggleStatusFilter('improved')"
              >
                <span>Improved</span>
                <span
                  class="numerals-display font-semibold"
                  :class="report.summary.improvedRoutes > 0 ? 'text-success' : 'text-muted'"
                >{{ report.summary.improvedRoutes }}</span>
              </button>

              <button
                v-if="report.summary.addedRoutes || statusFilter === 'added'"
                type="button"
                class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="statusFilter === 'added' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
                :aria-pressed="statusFilter === 'added'"
                @click="toggleStatusFilter('added')"
              >
                <span>Added</span>
                <span class="numerals-display font-semibold text-default">{{ report.summary.addedRoutes }}</span>
              </button>

              <button
                v-if="report.summary.removedRoutes || statusFilter === 'removed'"
                type="button"
                class="inline-flex min-h-11 sm:min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="statusFilter === 'removed' ? 'border-accented bg-elevated text-highlighted' : 'border-default bg-default text-muted hover:text-default'"
                :aria-pressed="statusFilter === 'removed'"
                @click="toggleStatusFilter('removed')"
              >
                <span>Removed</span>
                <span
                  class="numerals-display font-semibold"
                  :class="report.summary.removedRoutes > 0 ? 'text-warning' : 'text-muted'"
                >{{ report.summary.removedRoutes }}</span>
              </button>
            </div>

            <div class="ml-auto flex items-center gap-2 text-xs">
              <span class="text-muted">Overall Δ</span>
              <span class="numerals-display font-semibold tabular-nums" :class="avgDeltaPresentation.klass">
                {{ avgDeltaPresentation.text }}
              </span>
              <span v-if="comparing" class="inline-flex items-center gap-1 text-muted" role="status" aria-live="polite">
                <UiIcon name="loading" class="size-3.5 animate-spin" aria-hidden="true" />
                Updating
              </span>
            </div>
          </div>

          <div
            v-if="categoryDeltaRows.length"
            class="flex flex-wrap items-center gap-x-4 gap-y-1.5 border-t border-default pt-2 text-xs"
          >
            <div
              v-for="cd in categoryDeltaRows"
              :key="cd.category"
              class="flex items-center gap-1.5"
            >
              <span class="text-muted">{{ cd.label }}</span>
              <span class="tabular-nums text-muted">{{ cd.baseText }}</span>
              <UiIcon name="next" class="size-2.5 text-dimmed" aria-hidden="true" />
              <span class="tabular-nums font-medium text-default">{{ cd.currentText }}</span>
              <span class="numerals-display tabular-nums" :class="cd.deltaKlass">
                ({{ cd.deltaText }})
              </span>
            </div>
          </div>
        </div>

        <!-- Tier 2: Performance metrics (CWV p75) -->
        <div
          v-if="cwvP75Rows.length"
          class="px-3 py-2 flex flex-wrap items-center gap-x-6 gap-y-1.5 text-xs bg-muted/20"
        >
          <span class="text-label text-muted shrink-0">
            Performance metrics (CWV p75)
          </span>
          <div v-for="row in cwvP75Rows" :key="row.metric" class="flex items-center gap-1.5">
            <span class="font-medium uppercase">{{ row.label }}</span>
            <span class="tabular-nums text-muted">{{ fmtCwvP75(row.metric, row.baseP75) }}</span>
            <UiIcon name="next" class="size-2.5 text-dimmed" aria-hidden="true" />
            <span class="tabular-nums font-medium" :class="cwvVerdictColor(row.verdict)">{{ fmtCwvP75(row.metric, row.currentP75) }}</span>
            <span
              v-if="row.delta != null"
              class="tabular-nums"
              :class="formatMetricDelta(row.delta, false, row.metric) === '0'
                ? 'text-muted'
                : presentation.deltaClassWithThreshold(row.delta, false, row.metric).klass"
            >
              ({{ formatMetricDelta(row.delta, false, row.metric) }})
              <span v-if="presentation.deltaClassWithThreshold(row.delta, false, row.metric).mutedByThreshold" class="sr-only"> inside the noise threshold</span>
            </span>
            <UiTooltip
              :text="`${performanceSourceLabel(row.baseSource)}; ${row.baseCount == null ? 'Unavailable' : `p75 across ${row.baseCount} measured URLs`} → ${performanceSourceLabel(row.currentSource)}; ${row.currentCount == null ? 'Unavailable' : `p75 across ${row.currentCount} measured URLs`}`"
              trigger-as="button"
            >
              <UiIcon name="info" class="size-3 text-dimmed" />
            </UiTooltip>
          </div>
          <span class="ml-auto text-muted">
            p75 across measured URLs
          </span>
        </div>
      </section>

      <!-- Check changes (collapsible) -->
      <section v-if="otherPackChanges.length" aria-label="Check changes" class="rounded-lg border border-default bg-default overflow-hidden">
        <button
          type="button"
          class="px-3 py-2 w-full min-h-11 sm:min-h-8 flex items-center gap-2 hover:bg-elevated/40 transition-colors text-xs cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented"
          :aria-expanded="showPackDetails"
          aria-controls="compare-check-details"
          @click="showPackDetails = !showPackDetails"
        >
          <UiIcon name="chevron-right" class="size-3.5 shrink-0 text-muted transition-transform" :class="{ 'rotate-90': showPackDetails }" />
          <span class="shrink-0 whitespace-nowrap font-medium text-default">{{ otherPackChanges.length }} check{{ otherPackChanges.length === 1 ? '' : 's' }} changed</span>
          <span class="text-muted truncate">
            {{ otherPackChanges.map(p => p.packName.replace(/-/g, ' ')).join(', ') }}
          </span>
        </button>

        <div v-if="showPackDetails" id="compare-check-details" class="border-t border-default p-3 bg-muted/10">
          <UiTableShell
            compact
            bordered
            size="xs"
            label="Check changes"
            class="min-w-0 overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
            tabindex="0"
            role="region"
            aria-label="Check changes"
          >
            <template #head>
              <UiTableTh>Check</UiTableTh>
              <UiTableTh align="right">
                Findings (base → current)
              </UiTableTh>
              <UiTableTh align="right">
                Critical (base → current)
              </UiTableTh>
              <UiTableTh align="right">
                Wasted (base → current)
              </UiTableTh>
            </template>

            <tr v-for="item in checkChangeRows" :key="item.pack.packName" class="border-b border-default last:border-0">
              <UiTableTd size="xs" class="font-medium capitalize">
                <NuxtLink
                  v-if="item.to"
                  :to="item.to"
                  class="inline-flex min-h-11 sm:min-h-6 items-center gap-1 rounded text-default hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                >
                  <span>{{ item.label }}</span>
                  <UiIcon name="arrow-up-right" class="size-3 text-muted" aria-hidden="true" />
                </NuxtLink>
                <span v-else>{{ item.label }}</span>
                <UiChip v-if="!item.pack.base" purpose="tag" size="xs" class="ml-1.5">
                  New
                </UiChip>
              </UiTableTd>

              <UiTableTd
                size="xs"
                align="right"
                class="tabular-nums text-xs"
              >
                <template v-if="item.findings.hasData">
                  <span class="text-muted">{{ item.findings.baseText }}</span>
                  <UiIcon name="next" class="size-2.5 inline mx-1 text-dimmed" aria-hidden="true" />
                  <span class="text-default">{{ item.findings.currentText }}</span>
                  <span v-if="item.findings.deltaText" class="ml-1" :class="item.findings.klass">
                    ({{ item.findings.deltaText }})
                  </span>
                </template>
                <span v-else class="text-dimmed">—</span>
              </UiTableTd>

              <UiTableTd
                size="xs"
                align="right"
                class="tabular-nums text-xs"
              >
                <template v-if="item.critical.hasData">
                  <span class="text-muted">{{ item.critical.baseText }}</span>
                  <UiIcon name="next" class="size-2.5 inline mx-1 text-dimmed" aria-hidden="true" />
                  <span class="text-default">{{ item.critical.currentText }}</span>
                  <span v-if="item.critical.deltaText" class="ml-1" :class="item.critical.klass">
                    ({{ item.critical.deltaText }})
                  </span>
                </template>
                <span v-else class="text-dimmed">—</span>
              </UiTableTd>

              <UiTableTd
                size="xs"
                align="right"
                class="tabular-nums text-xs"
              >
                <template v-if="item.wasted.hasData">
                  <span class="text-muted">{{ item.wasted.baseText }}</span>
                  <UiIcon name="next" class="size-2.5 inline mx-1 text-dimmed" aria-hidden="true" />
                  <span class="text-default">{{ item.wasted.currentText }}</span>
                  <span v-if="item.wasted.deltaText" class="ml-1" :class="item.wasted.klass">
                    ({{ item.wasted.deltaText }})
                  </span>
                </template>
                <span v-else class="text-dimmed">—</span>
              </UiTableTd>
            </tr>
          </UiTableShell>
        </div>
      </section>

      <!-- Filter toolbar -->
      <div class="flex flex-wrap items-center gap-2">
        <div class="w-full sm:w-64">
          <UiInput
            :model-value="searchInput"
            icon="search"
            name="compare-route-filter"
            type="search"
            autocomplete="off"
            aria-label="Filter routes by URL or path"
            placeholder="Filter by URL or path..."
            size="sm"
            class="min-h-11 w-full sm:min-h-8"
            @update:model-value="v => onFilterInput(v == null ? '' : String(v))"
          />
        </div>

        <UiButton
          :purpose="showCwvColumns ? 'cta' : 'secondary'"
          size="sm"
          icon="activity"
          class="min-h-11 sm:min-h-8"
          :aria-pressed="showCwvColumns"
          @click="showCwvColumns = !showCwvColumns"
        >
          CWV Δ
        </UiButton>

        <UiSelect
          :model-value="sortKey"
          value-key="value"
          :items="SORT_OPTIONS"
          aria-label="Sort route changes"
          size="sm"
          class="min-h-11 w-full sm:w-48 sm:min-h-8"
          @update:model-value="onSelectSort"
        />

        <UiButton
          v-if="hasActiveFilters"
          purpose="quiet"
          size="xs"
          icon="filter-remove"
          class="min-h-11 sm:min-h-8"
          @click="clearFilters"
        >
          Clear filters
        </UiButton>

        <span class="ml-auto text-xs text-muted tabular-nums">
          {{ report.routes.total }} route{{ report.routes.total === 1 ? '' : 's' }}
        </span>
      </div>

      <!-- Responsive layout: desktop side-by-side (table + sticky detail), < lg slideover -->
      <div class="grid grid-cols-1 gap-4 items-start lg:grid-cols-12">
        <div class="min-w-0 space-y-2 lg:col-span-7 xl:col-span-8">
          <UiTable
            v-model:sorting="tableSorting"
            bordered
            size="sm"
            label="Route changes"
            :columns="compareColumns"
            :data="report.routes.items"
            :row-id="(r) => rowKey(r)"
            enable-sorting
            manual-sorting
            row-clickable
            disable-pagination
            :row-class="(r) => selectedRowKey === rowKey(r) ? 'bg-elevated font-medium' : ''"
            @row-click="onRowClick"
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

          <div v-if="totalPages > 1" class="flex items-center justify-between rounded-lg border border-default bg-default px-3 py-2">
            <span class="text-xs text-muted tabular-nums">Page {{ page }} of {{ totalPages }}</span>
            <div class="flex gap-1">
              <UiButton
                purpose="secondary"
                size="sm"
                :disabled="page <= 1"
                icon="chevron-left"
                aria-label="Go to previous page"
                class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
                @click="setPage(page - 1)"
              />
              <UiButton
                purpose="secondary"
                size="sm"
                :disabled="page >= totalPages"
                icon="chevron-right"
                aria-label="Go to next page"
                class="min-h-11 min-w-11 sm:min-h-8 sm:min-w-8"
                @click="setPage(page + 1)"
              />
            </div>
          </div>
        </div>

        <!-- Desktop sticky side-by-side detail pane -->
        <aside
          aria-label="Selected route comparison"
          class="hidden lg:block lg:col-span-5 xl:col-span-4 lg:sticky lg:top-4 lg:max-h-[calc(100dvh-6rem)] lg:overflow-y-auto rounded-lg border border-default bg-default p-4 min-w-0"
        >
          <CompareRouteDetail
            v-if="selectedRow"
            :row="selectedRow"
            :site-id="siteId"
            :base-scan-id="baseScanId"
            :current-scan-id="currentScanId"
            :applied-thresholds="appliedThresholds"
            :all-rows="report.routes.items"
            :has-prev="hasPrevRow"
            :has-next="hasNextRow"
            :position-label="selectedPositionLabel"
            show-step-controls
            @step="stepSelectedRow"
          />
          <div v-else class="flex min-h-48 items-center justify-center text-sm text-muted p-4 text-center">
            <div class="space-y-2">
              <UiIcon name="mouse-pointer" class="size-8 mx-auto text-dimmed" />
              <p>Select a route to inspect metric deltas.</p>
            </div>
          </div>
        </aside>
      </div>

      <!-- Mobile/Tablet (< lg) route comparison drawer -->
      <USlideover
        v-model:open="mobileDetailOpen"
        side="right"
        :title="selectedRow?.path || 'Route comparison'"
        description="Inspect route metric deltas and screenshots."
        :close="{ size: 'xs' }"
        :ui="{
          content: 'w-full sm:max-w-2xl',
          header: 'flex items-center justify-between gap-2 px-4 py-3 sm:px-6 min-h-0',
          wrapper: 'min-w-0 flex-1',
          description: 'sr-only',
          close: 'static shrink-0',
        }"
      >
        <template #title>
          <div class="flex min-w-0 items-center gap-1.5">
            <UiTooltip text="Previous route" trigger-as="child">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="chevron-left"
                :disabled="!hasPrevRow"
                aria-label="Previous route"
                class="min-h-11 min-w-11 shrink-0 justify-center"
                @click="stepSelectedRow(-1)"
              />
            </UiTooltip>
            <UiTooltip text="Next route" trigger-as="child">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="chevron-right"
                :disabled="!hasNextRow"
                aria-label="Next route"
                class="min-h-11 min-w-11 shrink-0 justify-center"
                @click="stepSelectedRow(1)"
              />
            </UiTooltip>
            <span class="font-mono text-sm font-semibold truncate min-w-0">
              {{ selectedRow?.path || 'Route comparison' }}
            </span>
          </div>
        </template>

        <template #body>
          <CompareRouteDetail
            v-if="selectedRow"
            :row="selectedRow"
            :site-id="siteId"
            :base-scan-id="baseScanId"
            :current-scan-id="currentScanId"
            :applied-thresholds="appliedThresholds"
            :all-rows="report.routes.items"
            in-slideover
            @before-inspect="mobileDetailOpen = false"
          />
        </template>
      </USlideover>
    </template>

    <RouteInspectSlideover />
  </div>
</template>
