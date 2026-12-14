import type { CommandOutput, PackList, PackSummaries, TopIssueItem } from '@unlighthouse/contracts/commands'
import type { UiIcon as UiIconName } from '#layers/design-system/app/shared/ui-icons'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { ICON_ROLES } from '#layers/design-system/shared/icons'
import { overviewDistributionRows } from '~/features/scan/overview-diagnostics'
import { summarizeExecutionLayers } from '~/features/scan/riplh'
import { useScanBase } from '~/features/scan/route-context'
import { scanLinkPath } from '~/features/scan/scan-links'
import { restrainedScoreColor, restrainedScoreFillColor } from '~/features/scan/score-restraint'
import { resolveScanOverviewStatus } from '~/features/scan/status-presentation'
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
    label: 'Agentic',
    icon: 'bot',
    path: 'packs/agentic-browsing',
  },
] as const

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

export function buildPackIssueSummaries(params: {
  summaries: ReadonlyArray<CommandOutput<typeof PackSummaries>['packs'][number]> | undefined
  packs: ReadonlyArray<CommandOutput<typeof PackList>['packs'][number]> | undefined
  scanBase: string
  deviceFilter?: string
}): PackIssueSummary[] {
  if (!params.summaries?.length)
    return []
  const metaByName = new Map((params.packs ?? []).map(pack => [pack.name, pack]))
  const query = params.deviceFilter
    ? { device: params.deviceFilter }
    : undefined

  return params.summaries
    .filter(item => item.name !== 'overview' && item.status === 'issues' && item.issueCount > 0)
    .sort((a, b) => packSortIndex(a.name) - packSortIndex(b.name) || a.name.localeCompare(b.name))
    .map((item) => {
      const meta = metaByName.get(item.name)
      return {
        name: item.name,
        label: meta?.ui.tab || item.name,
        icon: resolvePackIcon(meta?.ui.icon),
        issueCount: item.issueCount,
        status: item.criticalCount > 0
          ? 'error'
          : 'warning',
        to: query
          ? { path: `${params.scanBase}/packs/${item.name}`, query }
          : `${params.scanBase}/packs/${item.name}`,
      }
    })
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
  const { scanId, scanBase } = useScanBase()
  const exportBaseUrl = getRuntimeApiUrl()
  const { scoreToLabel } = createScoreColorHelpers()

  const { data: scanMeta, error: scanMetaError, refresh: refreshScanMeta } = useApiQuery(
    'scan.meta',
    () => ({ scanId: scanId.value }),
  )

  const isCurrentScan = computed(() => store.scanId === scanId.value)
  const currentScanIsActive = computed(() => isCurrentScan.value && store.isActive)
  const showLiveView = computed(() => currentScanIsActive.value || (isCurrentScan.value && store.status === 'paused'))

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

  const { data: packListData } = useApiQuery(
    'pack.list',
    () => ({}),
    {
      enabled: computed(() => scanHasResults.value && !showLiveView.value),
    },
  )

  const {
    data: packSummariesData,
    error: packSummariesError,
    status: packSummariesStatus,
    refresh: refreshPackSummaries,
  } = useApiQuery(
    'pack.summaries',
    () => ({ scanId: scanId.value, device: deviceFilter.value || undefined }),
    {
      enabled: computed(() => scanHasResults.value && !showLiveView.value),
    },
  )

  const topIssues = computed<TopIssueItem[]>(() => packSummariesData.value?.topIssues ?? [])
  const topIssuesUnavailable = computed(() => packSummariesStatus.value === 'success' && (
    packSummariesData.value?.topIssues === undefined
    || !packSummariesData.value?.packs?.length
  ))
  const packLabels = computed(() => new Map((packListData.value?.packs ?? []).map(p => [p.name, p.ui.tab])))

  const packIssueSummaries = computed<PackIssueSummary[]>(() => buildPackIssueSummaries({
    summaries: packSummariesData.value?.packs,
    packs: packListData.value?.packs,
    scanBase: scanBase.value,
    deviceFilter: deviceFilter.value || undefined,
  }))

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
    return restrainedScoreFillColor(score, 'var(--ui-text-muted)')
  }

  function categoryScoreLabel(category: { score: number | null, categoryScoreDisplayMode: CategoryScoreDisplayMode, fraction: { passing: number, total: number } | null }): string | number {
    if (category.categoryScoreDisplayMode === 'fraction' && category.fraction && category.fraction.total > 0)
      return `${category.fraction.passing}/${category.fraction.total}`
    return scoreToLabel(category.score)
  }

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
    currentScanIsActive,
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
    topIssues,
    topIssuesUnavailable,
    topIssuesError: packSummariesError,
    topIssuesStatus: packSummariesStatus,
    refreshTopIssues: refreshPackSummaries,
    packLabels,
    packIssueSummaries,
    scanMetaError,
    scanSummaryError,
    refreshScanMeta,
    refreshSummary,
    rescanningAll,
    categories,
    visibleCategories,
    distribution,
    onSelectDistributionBand,
    scoreToColor: restrainedScoreColor,
    scoreToLabel,
    scoreColor,
    categoryScoreLabel,
    exportItems,
    handleRescanAll,
  }
}
