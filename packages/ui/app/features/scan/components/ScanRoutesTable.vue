<script setup lang="ts">
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import type { MetricSummaryRow } from '~/features/scan/metric-stats'
import type { RouteRow } from '~/features/scan/routes-table'
import type { scoreBand } from '~/utils/scoring'
import { useMediaQuery } from '@vueuse/core'
import { shouldOpenInSlideover } from '~/composables/useRouteInspector'
import { buildMetricSummaryRows } from '~/features/scan/metric-stats'
import { executionLayerChipProps, formatAuditDuration } from '~/features/scan/riplh'
import { visibleRouteColumns } from '~/features/scan/route-columns'
import { createScreenshotUrl } from '~/features/scan/route-context'
import { groupRoutesByFamily, NO_ROUTE_FAMILY_LABEL } from '~/features/scan/route-families'
import {
  computeHiddenDefaultColumns,
  EXTRA_PERFORMANCE_COLS,
  formatRouteMetric,
  overallRouteScore,
  PERFORMANCE_COLS,
  QUICK_FILTERS,
  routeColumnLabel,
  routeThumbKey,
  SCORE_COLS,
  useScanRoutesTable,
} from '~/features/scan/routes-table'
import { scoreMetricStatus } from '~/features/scan/score-restraint'
import { cwvBand } from '~/utils/scoring'
import { formatDisplayUrl } from '~/utils/site-url'

const { fmtTimestamp } = createFormatters()
const screenshotUrl = createScreenshotUrl()
const {
  store,
  scanId,
  allRows,
  total,
  truncated,
  prevMap,
  previousDevice,
  hasPrev,
  hasMultipleDevices,
  hasMultipleAuditors,
  hasExecutionLayers,
  hasTimingMs,
  hasRouteFamilies,
  q,
  deviceFilter,
  quick,
  grouping,
  quickCounts,
  filtered,
  hasActiveFilters,
  showAllMetrics,
  summary,
  score100Color,
  sorting,
  density,
  rescanningKey,
  clearFilters,
  rescanRoute,
  openRoute,
  routeLink,
  resultsError,
  refresh,
} = useScanRoutesTable()

const overallScore = overallRouteScore
const formatMetric = formatRouteMetric
const UiIconC = resolveComponent('UiIcon')
const UiChipC = resolveComponent('UiChip')
const UiTrendC = resolveComponent('UiTrend')
const NuxtLinkC = resolveComponent('NuxtLink')
const UiTooltipC = resolveComponent('UiTooltip')
const UiSegmentedBarC = resolveComponent('UiSegmentedBar')
const UiTableDashC = resolveComponent('UiTableDash')
const UiTableMetricCellC = resolveComponent('UiTableMetricCell')
const isStatic = useIsStatic()

function bandToMetricStatus(band: ReturnType<typeof scoreBand>): 'good' | 'ni' | 'poor' | 'neutral' {
  if (band === 'good')
    return 'good'
  if (band === 'average')
    return 'ni'
  if (band === 'poor')
    return 'poor'
  return 'neutral'
}
const mobile = useMediaQuery('(max-width: 767px)')
const columnChoices = ref<Record<string, boolean>>({})

const groupedByFamily = computed(() =>
  grouping.value === 'family' && hasRouteFamilies.value && filtered.value.length > 0)

// Ungrouped is one table without a heading, so both views share the markup.
const tableGroups = computed(() => {
  if (!groupedByFamily.value) {
    return [
      {
        key: 'all',
        heading: null,
        label: 'Routes',
        rows: filtered.value,
      },
    ]
  }
  return groupRoutesByFamily(filtered.value).map(({ family, rows }) => {
    const heading = family ?? NO_ROUTE_FAMILY_LABEL
    return {
      key: family === null
        ? 'no-family'
        : `family:${family}`,
      heading,
      label: `Routes: ${heading}`,
      rows,
    }
  })
})

const visibleQuickFilters = computed(() =>
  QUICK_FILTERS
    .filter((f) => {
      if (f.key === 'poor-cwv' || f.key === 'failed')
        return quickCounts.value[f.key] > 0 || quick.value === f.key
      return true
    })
    .map(f => ({
      label: `${f.label} (${quickCounts.value[f.key]})`,
      value: f.key,
    })),
)

const metricSummaryRows = computed(() => buildMetricSummaryRows(filtered.value))

function metricSegments(row: MetricSummaryRow): SegmentedBarItem[] {
  return [
    {
      key: 'good',
      label: 'Good',
      value: row.counts.good,
      color: semanticColors.success.color,
    },
    {
      key: 'needs',
      label: 'Needs improvement',
      value: row.counts.average,
      color: semanticColors.warning.color,
    },
    {
      key: 'poor',
      label: 'Poor',
      value: row.counts.poor,
      color: semanticColors.error.color,
    },
  ]
}

const metricSummaryColumns: UiTableColumn<MetricSummaryRow>[] = [
  {
    id: 'metric',
    header: 'Metric',
    cell: ({ row }) => h(UiTooltipC, { text: row.original.label, triggerAs: 'span' }, () => h('span', {
      class: 'font-medium text-default',
    }, row.original.shortLabel)),
  },
  {
    id: 'p75',
    header: 'p75',
    numeric: true,
    cell: ({ row }) => {
      const p75 = row.original.stats?.p75 ?? null
      return h(UiTableMetricCellC, {
        value: p75,
        display: p75 == null
          ? null
          : formatMetric(p75, row.original.unit),
        status: bandToMetricStatus(cwvBand(row.original.key, p75)),
        indicator: 'dot',
      })
    },
  },
  {
    id: 'distribution',
    header: 'Distribution',
    cell: ({ row }) => h(UiSegmentedBarC, {
      height: 'xs',
      showLegend: false,
      segments: metricSegments(row.original),
      label: `${row.original.label} distribution`,
      class: 'min-w-24 max-w-44',
    }),
  },
  {
    id: 'median',
    header: 'Median',
    numeric: true,
    cell: ({ row }) => {
      const v = row.original.stats?.median ?? null
      return h(UiTableMetricCellC, {
        value: v,
        display: v == null
          ? null
          : formatMetric(v, row.original.unit),
        muted: true,
      })
    },
  },
  {
    id: 'p95',
    header: 'p95',
    numeric: true,
    cell: ({ row }) => {
      const v = row.original.stats?.p95 ?? null
      return h(UiTableMetricCellC, {
        value: v,
        display: v == null
          ? null
          : formatMetric(v, row.original.unit),
        muted: true,
      })
    },
  },
  {
    id: 'range',
    header: 'Min–Max',
    numeric: true,
    cell: ({ row }) => {
      const s = row.original.stats
      return s
        ? h('span', { class: 'tabular-nums text-muted' }, `${formatMetric(s.min, row.original.unit)} – ${formatMetric(s.max, row.original.unit)}`)
        : h(UiTableDashC)
    },
  },
]

const failedThumbKeys = ref(new Set<string>())
function markThumbFailed(key: string) {
  if (failedThumbKeys.value.has(key))
    return
  const next = new Set(failedThumbKeys.value)
  next.add(key)
  failedThumbKeys.value = next
}

const allColumns = computed<UiTableColumn<RouteRow>[]>(() => {
  const compact = density.value === 'compact'
  const thumbW = compact ? 64 : 80
  const thumbH = compact ? 40 : 50

  const cols: UiTableColumn<RouteRow>[] = [
    {
      id: 'thumbnail',
      header: 'Screenshot',
      enableSorting: false,
      headClass: compact ? 'w-[80px]' : 'w-[96px]',
      cell: ({ row }) => {
        const path = row.original.path || row.original.url
        const thumbKey = routeThumbKey(scanId.value, row.original)
        const missingScreenshot = 'screenshotBlobKey' in row.original && !row.original.screenshotBlobKey && !row.original.lhrBlobKey
        if (row.original.executionLayer === 'static' || missingScreenshot || failedThumbKeys.value.has(thumbKey)) {
          return h('div', {
            'class': 'flex items-center justify-center rounded-md border border-default bg-(--ui-input-bg) text-dimmed shrink-0',
            'style': `width:${thumbW}px;height:${thumbH}px;min-width:${thumbW}px;max-width:${thumbW}px`,
            'aria-hidden': 'true',
          }, [
            h(UiIconC, { name: 'image', class: 'size-4' }),
          ])
        }
        const src = screenshotUrl(scanId.value, path, row.original.device)
        return h('img', {
          src,
          width: thumbW,
          height: thumbH,
          loading: 'lazy',
          alt: '',
          class: 'object-cover object-top rounded-md border border-default bg-(--ui-input-bg) shrink-0',
          style: `width:${thumbW}px;height:${thumbH}px;min-width:${thumbW}px;max-width:${thumbW}px`,
          onError: () => markThumbFailed(thumbKey),
        })
      },
    },
    {
      accessorKey: 'path',
      header: 'Path',
      headClass: 'min-w-0 md:min-w-[200px]',
      cell: ({ row }) => {
        const label = row.original.path || formatDisplayUrl(row.original.url)
        const children = [
          h(UiTooltipC, { text: label, triggerAs: 'child' }, () => h(NuxtLinkC, {
            'to': routeLink(row.original),
            'class': 'inline-flex min-h-11 min-w-0 max-w-[140px] items-center font-mono text-sm hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented md:max-w-xs lg:min-h-6',
            'aria-label': `Route ${label} on ${row.original.device}`,
            'onClick': (event: MouseEvent) => {
              if (shouldOpenInSlideover(event)) {
                event.preventDefault()
                openRoute(row.original)
              }
            },
          }, () => h('span', { class: 'truncate' }, label))),
        ]
        if (row.original.hasRuntimeError) {
          children.push(
            h(UiTooltipC, { text: row.original.errorMessage || 'Runtime error during audit', triggerAs: 'child' }, () =>
              h(UiChipC, {
                purpose: 'status',
                status: 'error',
                size: 'xs',
                class: 'shrink-0',
              }, () => row.original.errorCode || 'Error')),
          )
        }
        if ((row.original.warningsCount ?? 0) > 0) {
          const count = row.original.warningsCount!
          children.push(
            h(UiTooltipC, { text: `${count} Lighthouse ${count === 1
              ? 'warning'
              : 'warnings'}`, triggerAs: 'child' }, () =>
              h(UiChipC, {
                purpose: 'status',
                status: 'warning',
                size: 'xs',
                icon: 'warning',
                tabular: true,
                class: 'shrink-0',
              }, () => String(count))),
          )
        }
        return h('div', { class: 'flex items-center gap-1.5 min-w-0' }, children)
      },
    },
    {
      id: 'routeName',
      accessorFn: (row: RouteRow) => row.routeName ?? '',
      header: 'Route family',
      headClass: 'w-28',
      cell: ({ row }) => row.original.routeName
        ? h('span', { class: 'font-mono text-xs text-muted truncate block max-w-28' }, row.original.routeName)
        : h(UiTableDashC),
    },
  ]

  if (hasMultipleDevices.value && deviceFilter.value === 'all') {
    cols.push({
      accessorKey: 'device',
      header: () => h('span', { class: 'sr-only md:not-sr-only' }, 'Device'),
      enableSorting: false,
      align: 'center',
      headClass: 'w-16',
      cell: ({ row }) => h('span', { class: 'inline-flex items-center gap-1 text-sm text-muted' }, [
        h(UiIconC, {
          name: row.original.device === 'mobile'
            ? 'smartphone'
            : 'monitor',
          class: 'size-3.5',
        }),
        h('span', { class: 'sr-only md:not-sr-only' }, row.original.device === 'mobile'
          ? 'Mobile'
          : 'Desktop'),
      ]),
    })
  }

  if (hasMultipleAuditors.value) {
    cols.push({
      accessorKey: 'auditor',
      header: 'Auditor',
      enableSorting: false,
      align: 'center',
      headClass: 'w-20',
      cell: ({ row }) => {
        const auditor = row.original.auditor
        if (!auditor)
          return h(UiTableDashC)
        return h(UiChipC, { purpose: 'tag', size: 'xs', mono: true }, () => auditor)
      },
    })
  }

  if (hasExecutionLayers.value) {
    cols.push({
      id: 'executionLayer',
      accessorFn: (row: RouteRow) => row.executionLayer ?? '',
      header: 'Layer',
      align: 'center',
      headClass: 'w-20',
      cell: ({ row }) => {
        const chip = executionLayerChipProps(row.original.executionLayer)
        if (!chip)
          return h(UiTableDashC)
        return h(UiChipC, {
          purpose: chip.purpose,
          status: chip.status,
          size: 'xs',
          mono: true,
        }, () => chip.label)
      },
    })
  }

  for (const s of SCORE_COLS) {
    if (s.key === 'scoreAgenticBrowsing' && !allRows.value.some(row => row.scoreAgenticBrowsing != null))
      continue
    cols.push({
      id: s.key,
      accessorFn: (row: RouteRow) => (row[s.key] as number | null) ?? undefined,
      header: s.label,
      sortUndefined: 'last',
      numeric: true,
      headClass: 'w-14',
      cell: ({ row }) => {
        const score = row.original[s.key] as number | null
        return h(UiTableMetricCellC, {
          value: score,
          display: score == null
            ? null
            : String(Math.round(score * 100)),
          status: scoreMetricStatus(score),
          indicator: 'dot',
        })
      },
    })
  }

  if (hasPrev.value) {
    cols.push({
      id: 'delta',
      accessorFn: (row: RouteRow) => {
        if (row.device !== previousDevice.value)
          return undefined
        const prev = prevMap.value?.get(`${row.device}:${row.path || row.url}`)
        const cur = overallScore(row)
        return prev == null || cur == null
          ? undefined
          : cur - prev
      },
      header: 'Δ',
      sortUndefined: 'last',
      numeric: true,
      headClass: 'w-16',
      cell: ({ row }) => {
        if (row.original.device !== previousDevice.value)
          return h(UiTableDashC)
        const prev = prevMap.value?.get(`${row.original.device}:${row.original.path || row.original.url}`)
        const cur = overallScore(row.original)
        if (prev == null || cur == null)
          return h(UiTableDashC)
        return h(UiTrendC, {
          value: cur - prev,
          format: 'number',
          showSign: true,
          colored: true,
          size: 'xs',
        })
      },
    })
  }

  for (const m of [
    ...PERFORMANCE_COLS,
    ...EXTRA_PERFORMANCE_COLS,
  ]) {
    cols.push({
      id: m.key,
      accessorFn: (row: RouteRow) => (row[m.key] as number | null) ?? undefined,
      header: m.label,
      sortUndefined: 'last',
      numeric: true,
      headClass: 'w-20',
      cell: ({ row }) => {
        const val = row.original[m.key] as number | null
        return h(UiTableMetricCellC, {
          value: val,
          display: val == null
            ? null
            : formatMetric(val, m.unit),
          status: bandToMetricStatus(cwvBand(m.key, val)),
          indicator: 'dot',
        })
      },
    })
  }

  cols.push({
    id: 'timingMs',
    accessorFn: (row: RouteRow) => row.timingMs ?? undefined,
    header: 'Duration',
    sortUndefined: 'last',
    numeric: true,
    headClass: 'w-20',
    cell: ({ row }) => row.original.timingMs != null
      ? h('span', { class: 'tabular-nums text-xs text-muted' }, formatAuditDuration(row.original.timingMs))
      : h(UiTableDashC),
  })

  cols.push({
    id: 'capturedAt',
    accessorFn: (row: RouteRow) => row.capturedAt ?? undefined,
    header: 'Captured at',
    sortUndefined: 'last',
    align: 'right',
    headClass: 'w-32',
    cell: ({ row }) => h('span', { class: 'tabular-nums text-xs text-muted whitespace-nowrap' }, fmtTimestamp(row.original.capturedAt, 'short')),
  })

  return cols
})

function columnId(column: UiTableColumn<RouteRow>): string {
  return column.id ?? ('accessorKey' in column
    ? String(column.accessorKey)
    : '')
}

const hiddenDefaultCols = computed(() => {
  const hidden = computeHiddenDefaultColumns(allRows.value, failedThumbKeys.value, scanId.value)
  if (!hasTimingMs.value)
    hidden.add('timingMs')
  return hidden
})

const visibleIds = computed(() => visibleRouteColumns(
  allColumns.value.map(columnId),
  mobile.value,
  columnChoices.value,
  sorting.value,
  hiddenDefaultCols.value,
))

const tableRefs = ref<{ table: { setColumnVisibility: (visibility: Record<string, boolean>) => void } }[]>([])
watch([
  () => [...tableRefs.value],
  visibleIds,
], ([instances, ids]) => {
  const visibility = Object.fromEntries(allColumns.value.map(column => [
    columnId(column),
    ids.includes(columnId(column)),
  ]))
  for (const instance of instances)
    instance?.table.setColumnVisibility(visibility)
}, { flush: 'post', immediate: true })

const hiddenSort = computed(() => sorting.value.find(sort => !visibleIds.value.includes(sort.id)))
const columnToggleItems = computed(() => [
  [
    { label: 'Toggle columns', type: 'label' as const },
  ],
  allColumns.value.map((column) => {
    const id = columnId(column)
    return {
      label: routeColumnLabel(id),
      type: 'checkbox' as const,
      checked: visibleIds.value.includes(id),
      onUpdateChecked: (checked: boolean) => { columnChoices.value = { ...columnChoices.value, [id]: checked } },
      onSelect: (event: Event) => event.preventDefault(),
    }
  }),
])
</script>

<template>
  <QueryError v-if="resultsError" :error="resultsError" :on-retry="refresh" />

  <div v-else class="route-results space-y-3">
    <!-- Compact summary strip (header tabs live in SiteWorkspaceHeader) -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-sm">
        <template v-if="filtered.length">
          <span class="inline-flex items-baseline gap-1.5">
            <span class="font-semibold tabular-nums text-default">
              {{ summary.count }}<span v-if="filtered.length !== total" class="font-normal text-muted"> / {{ total }}</span>
            </span>
            <span class="text-xs text-muted">routes</span>
          </span>
          <span class="text-dimmed" aria-hidden="true">·</span>
          <span class="inline-flex items-center gap-1.5 text-xs text-muted">
            <span class="size-2 rounded-full" :style="{ backgroundColor: score100Color(summary.avg) }" aria-hidden="true" />
            avg <span class="font-semibold tabular-nums text-default">{{ summary.avg ?? '—' }}</span>
          </span>
          <template v-if="quick === 'all'">
            <span class="text-dimmed" aria-hidden="true">·</span>
            <span class="text-xs tabular-nums text-muted">
              <span>{{ summary.pass }}</span> pass ·
              <span>{{ summary.needs }}</span> warn ·
              <span :class="summary.poor > 0 ? 'text-error font-medium' : ''">{{ summary.poor }}</span> poor
            </span>
          </template>
          <template v-else-if="quick === 'failing'">
            <span class="text-dimmed" aria-hidden="true">·</span>
            <span class="text-xs text-muted">below 90</span>
          </template>
          <template v-else-if="quick === 'poor-cwv'">
            <span class="text-dimmed" aria-hidden="true">·</span>
            <span class="text-xs text-muted">poor performance metrics</span>
          </template>
          <template v-else-if="quick === 'failed'">
            <span class="text-dimmed" aria-hidden="true">·</span>
            <span class="text-xs text-error">failed</span>
          </template>
        </template>
        <span v-else-if="total > 0" class="text-xs text-muted tabular-nums">
          0 / {{ total }} routes
        </span>
      </div>
      <UiButton
        v-if="filtered.length"
        purpose="quiet"
        size="xs"
        :aria-expanded="showAllMetrics"
        aria-controls="route-extra-metrics"
        class="min-h-11 lg:min-h-6"
        @click="showAllMetrics = !showAllMetrics"
      >
        {{ showAllMetrics ? 'Hide metrics' : 'Show metrics' }}
      </UiButton>
    </div>

    <!-- Compact 7-row CWV summary table, collapsed by default -->
    <UiCard v-if="filtered.length && showAllMetrics" id="route-extra-metrics" size="sm" flush>
      <UiTable
        size="sm"
        disable-pagination
        label="Performance metrics summary"
        :columns="metricSummaryColumns"
        :data="metricSummaryRows"
        row-id="key"
        class="min-w-0 max-w-full"
      />
    </UiCard>

    <!-- Toolbar -->
    <div class="flex items-center gap-2 flex-wrap">
      <UiInput
        v-model="q"
        icon="search"
        name="route-filter"
        type="search"
        placeholder="Filter routes…"
        autocomplete="off"
        aria-label="Filter routes by path or route family"
        class="flex-1 max-w-xs min-w-[180px]"
        :ui="{ base: 'min-h-11 lg:min-h-8' }"
      />

      <UiTogglePill v-model="quick" size="xs" :options="visibleQuickFilters" label="Quick filter" />

      <div class="flex-1" />

      <UiTogglePill
        v-if="hasRouteFamilies"
        v-model="grouping"
        size="sm"
        label="Group routes"
        :options="[
          { value: 'none', label: 'Ungrouped' },
          { value: 'family', label: 'By route family' },
        ]"
      />

      <UiTogglePill
        v-if="hasMultipleDevices"
        v-model="deviceFilter"
        size="sm"
        label="Filter by device"
        :options="[
          { value: 'all', label: 'All' },
          { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
          { value: 'desktop', label: 'Desktop', icon: 'monitor' },
        ]"
      />

      <UDropdownMenu :items="columnToggleItems" :content="{ align: 'end' }" :ui="{ content: 'w-44' }">
        <UiButton purpose="secondary" size="sm" icon="sliders" label="Select columns" />
      </UDropdownMenu>

      <UiTooltip :text="density === 'compact' ? 'Use comfortable rows' : 'Use compact rows'" trigger-as="child">
        <UiButton
          purpose="secondary"
          size="sm"
          :icon="density === 'compact' ? 'list' : 'table'"
          :aria-label="density === 'compact' ? 'Use comfortable rows' : 'Use compact rows'"
          class="min-h-11 min-w-11 justify-center lg:min-h-8 lg:min-w-8"
          @click="density = density === 'compact' ? 'comfortable' : 'compact'"
        />
      </UiTooltip>
    </div>

    <p v-if="hiddenSort" class="text-sm text-muted">
      {{ routeColumnLabel(hiddenSort.id) }}: {{ hiddenSort.desc ? 'descending' : 'ascending' }}
    </p>

    <div class="space-y-6">
      <section v-for="group in tableGroups" :key="group.key" class="min-w-0" :aria-label="group.heading ?? undefined">
        <UiSectionHeader v-if="group.heading" :title="group.heading" :badge="group.rows.length" />
        <UiTable
          ref="tableRefs"
          v-model:sorting="sorting"
          class="min-w-0 max-w-full"
          :label="group.label"
          :columns="allColumns"
          :data="group.rows"
          :size="density === 'compact' ? 'sm' : 'md'"
          enable-sorting
          :page-size="500"
          row-clickable
          @row-click="openRoute"
        >
          <template #actions="{ row }">
            <div class="inline-flex items-center justify-end gap-0.5">
              <UiTooltip text="Open page" trigger-as="child">
                <UiButton
                  purpose="quiet"
                  size="xs"
                  icon="external"
                  :to="row.url"
                  external
                  target="_blank"
                  rel="noopener noreferrer"
                  :aria-label="`Open ${row.path || row.url}`"
                  class="min-h-11 min-w-11 p-0 justify-center lg:min-h-7 lg:min-w-7"
                  @click.stop
                />
              </UiTooltip>
              <UiTooltip v-if="!isStatic" text="Rescan route" trigger-as="child">
                <UiButton
                  purpose="quiet"
                  size="xs"
                  icon="refresh"
                  :loading="rescanningKey === `${row.url}::${row.device}`"
                  :aria-label="`Rescan ${row.path || row.url}`"
                  class="min-h-11 min-w-11 p-0 justify-center lg:min-h-7 lg:min-w-7"
                  @click.stop="rescanRoute(row)"
                />
              </UiTooltip>
            </div>
          </template>

          <template #empty>
            <UiEmptyState
              v-if="store.isActive"
              icon="activity"
              title="Routes will appear as they are scanned…"
              compact
            />
            <UiEmptyState
              v-else-if="hasActiveFilters"
              icon="search-x"
              title="No routes match the current filter."
              compact
            >
              <UiButton purpose="secondary" size="xs" icon="filter-remove" @click="clearFilters">
                Clear filters
              </UiButton>
            </UiEmptyState>
            <UiEmptyState
              v-else
              icon="search-x"
              title="No routes found."
              compact
            />
          </template>
        </UiTable>
      </section>
    </div>

    <p v-if="truncated" class="text-xs text-muted">
      Showing the first {{ allRows.length }} of {{ total }} routes.
    </p>
  </div>
</template>
