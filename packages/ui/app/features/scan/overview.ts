import type { Device } from '@unlighthouse/contracts'
import type { UiIcon as UiIconName } from '#layers/design-system/app/shared/ui-icons'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import {
  A11yReportSchema,
  AgenticBrowsingReportSchema,
  BestPracticesReportSchema,
  BundleReportSchema,
  CruxReportSchema,
  CwvReportSchema,
  ImagesReportSchema,
  InsightsReportSchema,
  SeoReportSchema,
} from '@unlighthouse/contracts/packs'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ICON_ROLES } from '#layers/design-system/shared/icons'
import { overviewDistributionRows, parseOverviewFixes } from '~/features/scan/overview-diagnostics'
import { summarizeExecutionLayers } from '~/features/scan/riplh'
import { useScanBase } from '~/features/scan/route-context'
import { scanLinkPath } from '~/features/scan/scan-links'
import { resolveScanOverviewStatus } from '~/features/scan/status-presentation'
import { comparisonForLoadedScan } from '~/features/sites/history-baselines'
import { useScanStore } from '~/stores/scan'

type DeviceFilter = '' | 'mobile' | 'desktop'
type CategoryScoreDisplayMode = 'gauge' | 'fraction'

export interface PackIssueSummary {
  name: string
  label: string
  icon: UiIconName
  issueCount: number
  status: 'error' | 'warning'
  to: string | { path: string, query: Record<string, string> }
}

const PACK_ORDER = [
  'cwv',
  'insights',
  'images',
  'js-bundle',
  'a11y-quick-wins',
  'seo-basics',
  'best-practices',
  'crux',
  'agentic-browsing',
]

// D-045: category score cards link to the pack tab that projects that
// category, not a bespoke category page (deleted). These five stay a
// hand-maintained list — unlike the sidebar's pack tabs, they're score
// AGGREGATES (per CONTEXT.md), not a 1:1 mirror of pack.list, so there's no
// generated source to collapse onto here.
const CATEGORY_DEFS = [
  {
    key: 'performance',
    label: 'Performance',
    icon: 'gauge',
    path: 'packs/cwv',
  },
  {
    key: 'seo',
    label: 'SEO',
    icon: 'search',
    path: 'packs/seo-basics',
  },
  {
    key: 'accessibility',
    label: 'Accessibility',
    icon: 'accessibility',
    path: 'packs/a11y-quick-wins',
  },
  {
    key: 'best-practices',
    label: 'Best Practices',
    icon: 'shield-check',
    path: 'packs/best-practices',
  },
  {
    key: 'agentic-browsing',
    label: 'Agentic Browsing',
    icon: 'bot',
    path: 'packs/agentic-browsing',
  },
] as const

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function severityIssueSummary(
  findingsCount: number,
  severityCounts: { critical: number, serious: number },
): { issueCount: number, status: 'error' | 'warning' } | null {
  if (findingsCount <= 0)
    return null
  return {
    issueCount: findingsCount,
    status: severityCounts.critical + severityCounts.serious > 0
      ? 'error'
      : 'warning',
  }
}

export function summarizePackIssues(
  packName: string,
  report: unknown,
): { issueCount: number, status: 'error' | 'warning' } | null {
  if (report == null)
    return null

  switch (packName) {
    case 'cwv': {
      const parsed = CwvReportSchema.safeParse(report)
      if (!parsed.success)
        return null
      const poor = parsed.data.metrics.filter(m => m.verdict === 'poor' || m.distribution.poor > 0).length
      const warn = parsed.data.metrics.filter(m => m.verdict === 'needsImprovement').length
      const issueCount = parsed.data.topFixes.length > 0
        ? parsed.data.topFixes.length
        : poor + warn
      return issueCount > 0
        ? {
            issueCount,
            status: poor > 0
              ? 'error'
              : 'warning',
          }
        : null
    }
    case 'insights': {
      const parsed = InsightsReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.insights.length === 0)
        return null
      const hasSevere = parsed.data.insights.some((insight) => {
        const s = insight.maxSingleRouteSavings
        return (s.LCP ?? 0) >= 500 || (s.INP ?? 0) >= 200 || (s.TBT ?? 0) >= 200 || (s.CLS ?? 0) >= 0.1
      })
      return {
        issueCount: parsed.data.insights.length,
        status: hasSevere ? 'error' : 'warning',
      }
    }
    case 'images': {
      const parsed = ImagesReportSchema.safeParse(report)
      return parsed.success
        ? severityIssueSummary(parsed.data.findings.length, parsed.data.severityCounts)
        : null
    }
    case 'js-bundle': {
      const parsed = BundleReportSchema.safeParse(report)
      return parsed.success
        ? severityIssueSummary(parsed.data.findings.length, parsed.data.severityCounts)
        : null
    }
    case 'a11y-quick-wins': {
      const parsed = A11yReportSchema.safeParse(report)
      return parsed.success
        ? severityIssueSummary(parsed.data.findings.length, parsed.data.severityCounts)
        : null
    }
    case 'seo-basics': {
      const parsed = SeoReportSchema.safeParse(report)
      return parsed.success
        ? severityIssueSummary(parsed.data.findings.length, parsed.data.severityCounts)
        : null
    }
    case 'best-practices': {
      const parsed = BestPracticesReportSchema.safeParse(report)
      return parsed.success
        ? severityIssueSummary(parsed.data.findings.length, parsed.data.severityCounts)
        : null
    }
    case 'crux': {
      const parsed = CruxReportSchema.safeParse(report)
      if (!parsed.success)
        return null
      const poor = parsed.data.severityCounts.poor
      const warn = parsed.data.severityCounts.needsImprovement
      const issueCount = poor + warn
      return issueCount > 0
        ? {
            issueCount,
            status: poor > 0
              ? 'error'
              : 'warning',
          }
        : null
    }
    case 'agentic-browsing': {
      const parsed = AgenticBrowsingReportSchema.safeParse(report)
      if (!parsed.success)
        return null
      const applicable = parsed.data.findings.filter(f => f.routeCount > 0 && f.severity !== 'pass')
      if (applicable.length === 0)
        return null
      return {
        issueCount: applicable.length,
        status: applicable.some(f => f.severity === 'fail')
          ? 'error'
          : 'warning',
      }
    }
    default: {
      if (!isRecord(report) || !Array.isArray(report.findings))
        return null
      const issues = report.findings.filter((item): item is Record<string, unknown> => {
        if (!isRecord(item))
          return false
        if (typeof item.routeCount === 'number' && item.routeCount === 0)
          return false
        const sev = typeof item.severity === 'string'
          ? item.severity.toLowerCase()
          : ''
        return sev !== 'pass' && sev !== 'good'
      })
      if (issues.length === 0)
        return null
      const hasError = issues.some((item) => {
        const sev = typeof item.severity === 'string'
          ? item.severity.toLowerCase()
          : ''
        return [
          'critical',
          'serious',
          'fail',
          'poor',
          'error',
        ].includes(sev)
      })
      return {
        issueCount: issues.length,
        status: hasError ? 'error' : 'warning',
      }
    }
  }
}

function packSortIndex(name: string): number {
  const index = PACK_ORDER.indexOf(name)
  return index === -1
    ? PACK_ORDER.length
    : index
}

function resolvePackIcon(icon: string | undefined): UiIconName {
  if (icon && icon in ICON_ROLES)
    return icon as UiIconName
  return 'archive'
}

function scoreColorFromRing(scoreToRingColor: (score: number | null) => string, score: number | null): string {
  if (score == null)
    return 'var(--ui-text-muted)'
  return scoreToRingColor(score)
}

async function optionalApiRead<T>(command: string, promise: Promise<T>): Promise<T | null> {
  return promise.catch((err) => {
    logOperationalWarn('ui.optional_api_read_failed', err, { command, feature: 'scan-overview' }, console)
    return null
  })
}

function triggerDownload(url: string, filename: string) {
  if (!import.meta.client)
    return
  const link = document.createElement('a')
  link.href = url
  link.download = filename
  document.body.appendChild(link)
  link.click()
  link.remove()
}

export function useScanOverview() {
  const route = useRoute()
  const router = useRouter()
  const api = useApi()
  const store = useScanStore()
  const isStatic = useIsStatic()
  const { scanId, scanBase } = useScanBase()
  const exportBaseUrl = getRuntimeApiUrl()
  const { scoreToColor, scoreToLabel, scoreToRingColor } = createScoreColorHelpers()

  const { data: scanMeta, error: scanMetaError, refresh: refreshScanMeta } = useApiQuery(
    'scan.meta',
    () => ({ scanId: scanId.value }),
  )

  const isCurrentScan = computed(() => store.scanId === scanId.value)
  const currentScanIsActive = computed(() => isCurrentScan.value && store.isActive)
  const showLiveView = computed(() => currentScanIsActive.value || (isCurrentScan.value && store.status === 'paused'))
  const showScanActions = computed(() => currentScanIsActive.value || store.status === 'paused')

  const wsEnabled = Boolean(getRuntimeWebsocketUrl())

  async function startPollingIfActive() {
    const status = await optionalApiRead('scan.status', api['scan.status']({ scanId: scanId.value }))
    if (status && [
      'starting',
      'discovering',
      'scanning',
      'paused',
    ].includes(status.status)) {
      store.hydrateActive(scanId.value, { ...status, site: scanMeta.value?.site })
      await store.refreshProgress()
      if (!wsEnabled)
        store.startPolling()
    }
  }

  onMounted(startPollingIfActive)
  watch(scanId, () => {
    store.stopPolling()
    startPollingIfActive()
  })
  onBeforeUnmount(() => store.stopPolling())

  const needsStatusProbe = computed(() => !isCurrentScan.value && !!scanMeta.value && !scanMeta.value.summary)
  const { data: remoteStatus } = useApiQuery(
    'scan.status',
    () => ({ scanId: scanId.value }),
    { enabled: needsStatusProbe },
  )

  watch(remoteStatus, (status) => {
    if (status && [
      'starting',
      'discovering',
      'scanning',
      'paused',
    ].includes(status.status)) {
      store.hydrateActive(scanId.value, { ...status, site: scanMeta.value?.site })
      void store.refreshProgress()
    }
  })

  const resolvedStatus = computed(() => {
    return resolveScanOverviewStatus({
      metaStatus: scanMeta.value?.status,
      hasSummary: Boolean(scanMeta.value?.summary),
      isCurrent: isCurrentScan.value,
      storeStatus: store.status === 'idle'
        ? null
        : store.status,
      remoteStatus: remoteStatus.value?.status,
    })
  })

  const scanIsComplete = computed(() => resolvedStatus.value === 'complete')
  const scanHasResults = computed(() => ['complete', 'cancelled', 'error'].includes(resolvedStatus.value))
  const fatalError = computed(() => resolvedStatus.value === 'error' && isCurrentScan.value
    ? store.error
    : null)

  const initialDevice = typeof route.query.device === 'string'
    ? route.query.device
    : ''
  const deviceFilter = ref<DeviceFilter>(initialDevice === 'mobile' || initialDevice === 'desktop'
    ? initialDevice
    : '')
  watch(deviceFilter, device => router.replace({
    query: { ...route.query, device: device || undefined },
  }))
  watch(() => route.query.device, (device) => {
    const next = device === 'mobile' || device === 'desktop'
      ? device
      : ''
    if (deviceFilter.value !== next)
      deviceFilter.value = next
  })

  const { data: deviceProbe } = useNuxtAsyncQuery<{ mobile: boolean, desktop: boolean }>(
    async () => {
      const [mobile, desktop] = await Promise.all([
        optionalApiRead('scan.results', api['scan.results']({
          scanId: scanId.value,
          device: 'mobile',
          page: 1,
          pageSize: 1,
        })),
        optionalApiRead('scan.results', api['scan.results']({
          scanId: scanId.value,
          device: 'desktop',
          page: 1,
          pageSize: 1,
        })),
      ])
      return { mobile: (mobile?.total ?? 0) > 0, desktop: (desktop?.total ?? 0) > 0 }
    },
    {
      key: () => `scan-devices:${scanId.value}`,
      enabled: scanHasResults,
    },
  )

  const hasMultipleDevices = computed(() => Boolean(
    (scanMeta.value?.summary?.devices?.length ?? 0) > 1
    || (deviceProbe.value?.mobile && deviceProbe.value?.desktop),
  ))

  const { data: scanSummary, error: scanSummaryError, status: scanSummaryStatus, refresh: refreshSummary } = useApiQuery(
    'scan.summary',
    () => ({ scanId: scanId.value, device: deviceFilter.value || undefined }),
    { enabled: scanHasResults },
  )

  const { data: scanResults } = useApiQuery(
    'scan.results',
    () => ({
      scanId: scanId.value,
      device: deviceFilter.value || undefined,
      page: 1,
      pageSize: 500,
    }),
    {
      enabled: computed(() => scanHasResults.value && !showLiveView.value),
    },
  )

  const layerBreakdown = computed(() => summarizeExecutionLayers(scanResults.value?.items ?? []))

  const failedCount = computed(() => {
    if (isCurrentScan.value && showLiveView.value)
      return store.failed
    return scanMeta.value?.summary?.failed ?? (isCurrentScan.value ? store.failed : 0)
  })

  const { data: cwvPack, error: cwvError, status: cwvStatus, refresh: refreshCwv } = useApiQuery(
    'pack.run',
    () => ({ scanId: scanId.value, pack: 'cwv', device: deviceFilter.value || undefined }),
    {
      enabled: computed(() => scanHasResults.value && !showLiveView.value),
    },
  )
  const cwvFixes = computed(() => parseOverviewFixes(cwvPack.value?.report))

  const { data: packListData } = useApiQuery(
    'pack.list',
    () => ({}),
    {
      enabled: computed(() => scanHasResults.value && !showLiveView.value),
    },
  )

  const summaryPacks = computed(() =>
    [
      ...(packListData.value?.packs ?? []),
    ]
      .filter(pack => pack.name !== 'overview')
      .sort((a, b) => packSortIndex(a.name) - packSortIndex(b.name) || a.name.localeCompare(b.name)),
  )

  const { data: rawPackIssueSummaries } = useNuxtAsyncQuery<Array<{ name: string, label: string, icon: UiIconName, issueCount: number, status: 'error' | 'warning' }>>(
    async () => {
      const packs = summaryPacks.value
      const device = deviceFilter.value || undefined
      const settled = await Promise.all(packs.map(async (pack) => {
        const result = await optionalApiRead(
          `pack.run:${pack.name}`,
          api['pack.run']({ scanId: scanId.value, pack: pack.name, device }),
        )
        const summary = summarizePackIssues(pack.name, result?.report)
        if (!summary || summary.issueCount <= 0)
          return null
        return {
          name: pack.name,
          label: pack.ui.tab || pack.name,
          icon: resolvePackIcon(pack.ui.icon),
          issueCount: summary.issueCount,
          status: summary.status,
        }
      }))
      return settled.filter((item): item is NonNullable<typeof item> => item !== null)
    },
    {
      key: () => `pack.summaries:${scanId.value}:${deviceFilter.value || 'all'}`,
      enabled: computed(() => scanHasResults.value && !showLiveView.value && summaryPacks.value.length > 0),
    },
  )

  const packIssueSummaries = computed<PackIssueSummary[]>(() => {
    const query = deviceFilter.value
      ? { device: deviceFilter.value }
      : undefined
    return (rawPackIssueSummaries.value ?? []).map(item => ({
      ...item,
      to: query
        ? { path: `${scanBase.value}/packs/${item.name}`, query }
        : `${scanBase.value}/packs/${item.name}`,
    }))
  })

  const { data: historyData } = useApiQuery(
    'history.list',
    () => ({ page: 1, pageSize: 200 }),
    {
      enabled: computed(() => !isStatic && scanIsComplete.value && !currentScanIsActive.value),
    },
  )

  const previousComparison = computed(() => {
    const items = historyData.value?.items
    if (!items?.length)
      return null
    const current = items.find(item => item.scanId === scanId.value)
    if (!current)
      return null
    const targetDevice = (deviceFilter.value || current.device || 'mobile') as Device
    return comparisonForLoadedScan(current, items, targetDevice)
  })

  const rescan = useApiMutation('scan.rescanAll')
  const rescanningAll = rescan.isPending
  async function handleRescanAll() {
    const result = await rescan.mutateSafe({ scanId: scanId.value })
    if (result._tag === 'err') {
      toast.error('Rescan all failed', { description: `${normalizeApiError(result.error).message}. Check the scan host and retry.` })
      return
    }
    toast.success('Rescan started')
    router.push(scanLinkPath(String(route.params.siteId), result.data.scanId))
  }

  const categories = computed(() => {
    const averages = (scanSummary.value?.categoryAverages ?? {}) as Record<string, number | null>
    const displayModes = (scanSummary.value?.categoryScoreDisplayModes ?? {}) as Record<string, CategoryScoreDisplayMode | undefined>
    const fractions = (scanSummary.value?.categoryFractions ?? {}) as Record<string, { passing: number, total: number } | undefined>
    return CATEGORY_DEFS.map(category => ({
      ...category,
      score: averages[category.key] ?? null,
      categoryScoreDisplayMode: displayModes[category.key] ?? (category.key === 'agentic-browsing'
        ? 'fraction'
        : 'gauge'),
      fraction: fractions[category.key] ?? null,
    }))
  })

  const visibleCategories = computed(() =>
    categories.value.filter(c => c.score != null || (c.fraction && c.fraction.total > 0)),
  )

  const distribution = computed(() => {
    if (!scanSummary.value)
      return null
    const distribution = scanSummary.value.distribution
    const total = scanSummary.value.routesScanned
    const bands = {
      passing: { label: 'Pass', color: BAND_HEX.good, status: 'success' as const },
      needsWork: { label: 'Needs improvement', color: BAND_HEX.average, status: 'warning' as const },
      poor: { label: 'Poor', color: BAND_HEX.poor, status: 'error' as const },
      unscored: { label: 'No score', color: 'var(--ui-color-neutral-400)', status: 'neutral' as const },
    }
    return {
      total,
      segments: overviewDistributionRows(total, distribution).map(row => ({
        key: row.band,
        value: row.count,
        ...row,
        ...bands[row.band],
      })),
    }
  })

  function onSelectDistributionBand(band: string | null) {
    if (!band)
      return
    const query: Record<string, string> = {}
    if (deviceFilter.value)
      query.device = deviceFilter.value
    if (band === 'poor' || band === 'needsWork')
      query.f = 'failing'
    else if (band === 'unscored' && failedCount.value > 0)
      query.f = 'failed'
    void router.push({
      path: `${scanBase.value}/routes`,
      query,
    })
  }

  function scoreColor(score: number | null): string {
    return scoreColorFromRing(scoreToRingColor, score)
  }

  function categoryScoreLabel(category: { score: number | null, categoryScoreDisplayMode: CategoryScoreDisplayMode, fraction: { passing: number, total: number } | null }): string | number {
    if (category.categoryScoreDisplayMode === 'fraction') {
      return category.fraction && category.fraction.total > 0
        ? `${category.fraction.passing}/${category.fraction.total}`
        : 'Unavailable'
    }
    return scoreToLabel(category.score)
  }

  const siteTitle = computed(() => scanMeta.value?.site || store.site || 'Scan')
  const jsonExportUrl = computed(() => `${exportBaseUrl}/dashboard/export/${scanId.value}`)
  const csvExportUrl = computed(() => `${exportBaseUrl}/dashboard/export/${scanId.value}?format=csv`)
  const jsonExportName = computed(() => `${scanId.value}-export.json`)
  const csvExportName = computed(() => `${scanId.value}-export.csv`)

  const exportItems = computed(() => [
    {
      label: 'Export JSON',
      icon: 'download',
      description: 'Self-contained scan data',
      onSelect: () => triggerDownload(jsonExportUrl.value, jsonExportName.value),
    },
    {
      label: 'Export CSV',
      icon: 'table',
      description: 'Per-route scores and metrics',
      onSelect: () => triggerDownload(csvExportUrl.value, csvExportName.value),
    },
  ])

  return {
    scanId,
    scanBase,
    scanMeta,
    siteTitle,
    currentScanIsActive,
    showScanActions,
    showLiveView,
    resolvedStatus,
    scanIsComplete,
    scanHasResults,
    fatalError,
    deviceFilter,
    hasMultipleDevices,
    scanSummary,
    scanSummaryStatus,
    layerBreakdown,
    failedCount,
    cwvFixes,
    cwvError,
    cwvStatus,
    refreshCwv,
    packIssueSummaries,
    previousComparison,
    scanMetaError,
    scanSummaryError,
    refreshScanMeta,
    refreshSummary,
    rescanningAll,
    categories,
    visibleCategories,
    distribution,
    onSelectDistributionBand,
    scoreToColor,
    scoreToLabel,
    scoreColor,
    categoryScoreLabel,
    exportItems,
    handleRescanAll,
  }
}
