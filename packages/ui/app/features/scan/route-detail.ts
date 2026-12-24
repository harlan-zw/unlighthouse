import type { Device, ScanId, StaticScreenshotMap } from '@unlighthouse/contracts'
import type { CommandOutput, RouteGet } from '@unlighthouse/contracts/commands'
import type { MaybeRefOrGetter } from 'vue'
import type { RecentRoute } from '~/features/scan/progress-state'
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import { computed, ref, toValue, watch } from 'vue'
import { toast } from 'vue-sonner'
import { groupPageAudits } from '~/features/scan/audit-presentation'
import { performanceSourceDetails } from '~/features/scan/pack-presentation'
import {
  escalationSignalTags,
  extractRiplhProvenanceFields,
  extractRiplhRouteFields,
  formatRiplhProvenanceBadge,
} from '~/features/scan/riplh'
import { createScreenshotUrl, getScanId } from '~/features/scan/route-context'
import { parseRecordedRouteUrl, routeDetailPath } from '~/features/scan/route-links'
import { restrainedCwvColor, restrainedScoreColor } from '~/features/scan/score-restraint'
import { useScanStore } from '~/stores/scan'
import { inSparkOrder } from '~/utils/brand-spark'

type DeviceFilter = '' | 'mobile' | 'desktop'
type RouteGetOutput = CommandOutput<typeof RouteGet>
type AuditEntry = RouteGetOutput['audits'][string]
type AuditItem = NonNullable<AuditEntry['items']>[number]
interface RouteScoreSummary {
  id: string
  label: string
  score: number | null
  categoryScoreDisplayMode: 'gauge' | 'fraction'
  auditCount: number
  passingCount: number
}

export interface RouteMetric {
  label: string
  value: number | null
  unit: 'ms' | ''
  description: string
  group: 'cwv' | 'diagnostic'
}

interface RichTextPart {
  text: string
  href?: string
}

export interface UseRouteDetailOptions {
  scanId?: MaybeRefOrGetter<string>
  path?: MaybeRefOrGetter<string>
  url?: MaybeRefOrGetter<string | undefined>
  device?: MaybeRefOrGetter<string | undefined>
  inSlideover?: MaybeRefOrGetter<boolean | undefined>
}

const CATEGORY_ICONS: Record<string, string> = {
  'performance': 'gauge',
  'accessibility': 'accessibility',
  'seo': 'search',
  'best-practices': 'shield-check',
  'agentic-browsing': 'bot',
}

const CATEGORY_LABELS: Record<string, string> = {
  'performance': 'Performance',
  'accessibility': 'Accessibility',
  'seo': 'SEO',
  'best-practices': 'Best Practices',
  'agentic-browsing': 'Agentic Browsing',
}

function normalizeDeviceFilter(value: unknown): DeviceFilter {
  return value === 'mobile' || value === 'desktop'
    ? value
    : ''
}

function resolveRouteUrl(path: string, site?: string | null): string {
  if (!site)
    return ''
  try {
    return new URL(path, site).toString()
  }
  catch (_err) {
    // Preserve legacy path concatenation when URL construction fails.
    return `${site}${path}`
  }
}

function pathFromUrl(url: string): string {
  try {
    const parsed = new URL(url)
    return `${parsed.pathname || '/'}${parsed.hash.startsWith('#/')
      ? parsed.hash
      : ''}${parsed.search}`
  }
  catch {
    return url
  }
}

export function hasStaticPayloadScreenshot(
  screenshots: StaticScreenshotMap | undefined,
  scanId: string,
  path: string,
  device?: string,
): boolean {
  const entry = screenshots?.[scanId]?.[path]
  if (!entry)
    return false
  return Boolean(device
    ? entry[device as 'mobile' | 'desktop']
    : entry.desktop ?? entry.mobile)
}

export function findFailedLiveRoute(
  recentRoutes: readonly RecentRoute[],
  target: { url?: string, path: string, device?: string | null },
): RecentRoute | null {
  return recentRoutes.find((r) => {
    if (r.status !== 'failed')
      return false
    const matchesRoute = (target.url && r.url === target.url) || pathFromUrl(r.url) === target.path
    if (!matchesRoute)
      return false
    return !target.device || !r.device || r.device === target.device
  }) ?? null
}

export function buildRouteDetailMetrics(routeRow: Pick<RouteGetOutput['route'], 'lcp' | 'cls' | 'inp' | 'tbt' | 'fcp' | 'si' | 'ttfb'> | null | undefined): {
  cwv: RouteMetric[]
  secondary: RouteMetric[]
  all: RouteMetric[]
} {
  if (!routeRow)
    return { cwv: [], secondary: [], all: [] }

  const cwv: RouteMetric[] = [
    {
      label: 'LCP',
      value: routeRow.lcp,
      unit: 'ms',
      description: 'Largest Contentful Paint',
      group: 'cwv',
    },
    {
      label: 'CLS',
      value: routeRow.cls,
      unit: '',
      description: 'Cumulative Layout Shift',
      group: 'cwv',
    },
  ]
  if (routeRow.inp != null) {
    cwv.push({
      label: 'INP',
      value: routeRow.inp,
      unit: 'ms',
      description: 'Interaction to Next Paint',
      group: 'cwv',
    })
  }

  const secondary: RouteMetric[] = [
    {
      label: 'TBT',
      value: routeRow.tbt,
      unit: 'ms',
      description: 'Total Blocking Time',
      group: 'diagnostic',
    },
    {
      label: 'FCP',
      value: routeRow.fcp,
      unit: 'ms',
      description: 'First Contentful Paint',
      group: 'diagnostic',
    },
    {
      label: 'SI',
      value: routeRow.si,
      unit: 'ms',
      description: 'Speed Index',
      group: 'diagnostic',
    },
    {
      label: 'TTFB',
      value: routeRow.ttfb,
      unit: 'ms',
      description: 'Time to First Byte',
      group: 'diagnostic',
    },
  ]

  return {
    cwv,
    secondary,
    all: [
      ...cwv,
      ...secondary,
    ],
  }
}

function formatRouteDetailMetric(value: number | null | undefined, unit: 'ms' | '' = 'ms'): string {
  return formatMetricValue(value, unit)
}

function routeSeverityColor(severity: string | null): 'error' | 'warning' | 'neutral' {
  if (severity === 'fail')
    return 'error'
  if (severity === 'warn')
    return 'warning'
  return 'neutral'
}

function parseMarkdownLinks(text: string): RichTextPart[] {
  const parts: RichTextPart[] = []
  const linkPattern = /\[([^\]]+)\]\(([^)]+)\)/g
  let cursor = 0
  for (const match of text.matchAll(linkPattern)) {
    const index = match.index ?? 0
    if (index > cursor) {
      parts.push({
        text: text.slice(cursor, index),
      })
    }

    const label = match[1] ?? ''
    const rawHref = match[2] ?? ''
    try {
      const url = new URL(rawHref)
      if (url.protocol === 'http:' || url.protocol === 'https:') {
        parts.push({
          text: label,
          href: url.toString(),
        })
      }
      else {
        parts.push({ text: match[0] })
      }
    }
    catch {
      parts.push({ text: match[0] })
    }
    cursor = index + match[0].length
  }
  if (cursor < text.length) {
    parts.push({
      text: text.slice(cursor),
    })
  }
  return parts
}

function hasVisibleAuditItem(item: AuditItem): boolean {
  return !!(item.url || item.node?.snippet || item.reason || item.wastedBytes || item.wastedMs || item.snippet)
}

function hasNonZeroSavings(savings: NonNullable<AuditEntry['metricSavings']>): boolean {
  return Object.values(savings).some(value => typeof value === 'number'
    ? value > 0
    : !!value)
}

export function useRouteDetail(options: UseRouteDetailOptions = {}) {
  const route = useRoute()
  const router = useRouter()
  const store = useScanStore()
  const screenshotUrl = createScreenshotUrl()
  const { scoreToLabel } = createScoreColorHelpers()
  const { fmtBytes: formatBytes } = createFormatters()

  const inSlideover = computed(() => Boolean(toValue(options.inSlideover)))
  const scanId = computed<ScanId>(() => {
    const explicit = options.scanId !== undefined
      ? toValue(options.scanId)
      : undefined
    return explicit
      ? parseScanId(explicit)
      : getScanId()
  })
  const routePath = computed(() => {
    const explicit = options.path !== undefined
      ? toValue(options.path)
      : undefined
    return explicit ?? routeDetailPath(route.params.path)
  })
  const rawQueryUrl = computed(() => options.url !== undefined
    ? toValue(options.url)
    : route.query.url)
  const baseUrl = getRuntimeApiUrl()

  const screenshotVisible = ref(true)
  const screenshotExpanded = ref(false)

  const initialDevice = options.device !== undefined
    ? toValue(options.device)
    : route.query.device
  const deviceFilter = ref<DeviceFilter>(normalizeDeviceFilter(initialDevice))

  const displayedDevice = computed<DeviceFilter>({
    get: () => deviceFilter.value || normalizeDeviceFilter(routeData.value?.route?.device),
    set: (value) => {
      deviceFilter.value = normalizeDeviceFilter(value)
    },
  })

  watch(deviceFilter, (device) => {
    if (inSlideover.value)
      return
    void router.replace({
      query: { ...route.query, device: device || undefined },
    })
  })

  watch(() => route.query.device, (device) => {
    if (inSlideover.value)
      return
    const next = normalizeDeviceFilter(device)
    if (deviceFilter.value !== next)
      deviceFilter.value = next
  })

  watch([
    scanId,
    routePath,
    rawQueryUrl,
    () => options.device !== undefined
      ? toValue(options.device)
      : undefined,
  ], ([, , , nextDevice]) => {
    if (inSlideover.value)
      deviceFilter.value = normalizeDeviceFilter(nextDevice)
    screenshotExpanded.value = false
    screenshotVisible.value = true
  })

  function backToRoutes() {
    if (import.meta.client && window.history.length <= 1) {
      router.push(`/sites/${route.params.siteId}/scans/${scanId.value}/routes`)
      return
    }
    router.back()
  }

  const { data: scanMeta, status: scanMetaStatus, error: scanMetaError, refresh: refreshScanMeta } = useApiQuery(
    'scan.meta',
    () => ({ scanId: scanId.value }),
  )

  const fullUrl = computed(() =>
    parseRecordedRouteUrl(routePath.value, rawQueryUrl.value, scanMeta.value?.site)
    ?? resolveRouteUrl(routePath.value, scanMeta.value?.site),
  )

  const { data: routeData, status, error: routeError, refresh: refreshRoute } = useApiQuery(
    'route.get',
    () => ({ scanId: scanId.value, url: fullUrl.value, device: deviceFilter.value || undefined }),
    {
      enabled: () => !!fullUrl.value,
    },
  )

  watch(routeData, () => {
    screenshotVisible.value = true
  })

  const isRouteNotFound = computed(() =>
    routeError.value?.code === 'ROUTE_NOT_FOUND'
    || routeError.value?.status === 404,
  )

  const failedLiveRoute = computed(() => {
    if (!isRouteNotFound.value || store.scanId !== scanId.value)
      return null
    return findFailedLiveRoute(store.recentRoutes, {
      url: fullUrl.value || undefined,
      path: routePath.value,
      device: deviceFilter.value || null,
    })
  })

  const rescan = useApiMutation('route.rescan', {
    invalidates: [
      'route.get',
      'scan.results',
      'scan.summary',
      'pack.run',
      'pack.summaries',
    ],
  })
  const rescanMode = ref<'default' | 'browser' | null>(null)
  const rescanning = computed(() => rescan.isPending.value && rescanMode.value !== 'browser')
  const rescanningBrowser = computed(() => rescan.isPending.value && rescanMode.value === 'browser')

  async function runRescan(mode: 'default' | 'browser', overrides?: { auditor?: 'riplh' | 'local', layer?: 'auto' | 'static' | 'escalate' | 'browser' }) {
    const targetUrl = routeData.value?.route?.url || failedLiveRoute.value?.url || fullUrl.value
    if (!targetUrl)
      return
    const rawDevice = routeData.value?.route?.device ?? (deviceFilter.value || failedLiveRoute.value?.device || undefined)
    const targetDevice = rawDevice === 'mobile' || rawDevice === 'desktop'
      ? rawDevice as Device
      : undefined
    rescanMode.value = mode
    try {
      const result = await rescan.mutateSafe({
        scanId: scanId.value,
        url: targetUrl,
        device: targetDevice,
        ...overrides,
      })
      if (result._tag === 'err') {
        toast.error(mode === 'browser'
          ? 'Browser audit failed'
          : 'Route rescan failed', {
          description: `${normalizeApiError(result.error).message}. Check the route URL and retry.`,
        })
        return
      }
      toast.success(mode === 'browser'
        ? 'Browser audit complete'
        : 'Route rescan complete')
    }
    finally {
      rescanMode.value = null
    }
  }

  function rescanRoute() {
    return runRescan('default')
  }

  function rescanWithBrowser() {
    return runRescan('browser', { auditor: 'riplh', layer: 'browser' })
  }

  const availableDevices = computed(() => routeData.value?.availableDevices ?? [])
  const hasMultipleDevices = computed(() => availableDevices.value.length > 1)

  const rawLhrUrl = computed(() => {
    const routeRow = routeData.value?.route
    if (!routeRow?.lhrBlobKey)
      return ''
    const path = encodeURIComponent(routeRow.path || routePath.value)
    const device = deviceFilter.value
      ? `?device=${deviceFilter.value}`
      : ''
    return `${baseUrl}/dashboard/lhr/${scanId.value}/${path}${device}`
  })

  const lhrDownloadName = computed(() => `${scanId.value}-${routeData.value?.route?.device || 'mobile'}.lhr.json`)
  const screenshotFullUrl = computed(() => screenshotUrl(
    scanId.value,
    routeData.value?.route?.path || routePath.value,
    routeData.value?.route?.device || deviceFilter.value || undefined,
  ))
  const screenshotImageUrl = computed(() => screenshotUrl(
    scanId.value,
    routeData.value?.route?.path || routePath.value,
    routeData.value?.route?.device || deviceFilter.value || undefined,
  ))

  const hasStaticScreenshot = computed(() => {
    if (!import.meta.client)
      return false
    return hasStaticPayloadScreenshot(
      window.__unlighthouse_payload?.screenshots,
      scanId.value,
      routeData.value?.route?.path || routePath.value,
      routeData.value?.route?.device || deviceFilter.value || undefined,
    )
  })

  const hasScreenshot = computed(() => Boolean(
    (routeData.value?.route?.screenshotBlobKey || routeData.value?.screenshotUrl || hasStaticScreenshot.value)
    && screenshotVisible.value,
  ))

  const riplhProvenance = computed(() => extractRiplhProvenanceFields(routeData.value?.provenance))
  const riplhRoute = computed(() => extractRiplhRouteFields(routeData.value?.route))
  const executionLayer = computed(() => riplhProvenance.value.executionLayer ?? riplhRoute.value.executionLayer ?? null)
  const canRunBrowserAudit = computed(() => executionLayer.value === 'static')
  const riplhBadge = computed(() => {
    const prov = {
      ...riplhProvenance.value,
      executionLayer: executionLayer.value,
    }
    const auditor = routeData.value?.provenance?.auditor ?? routeData.value?.route?.auditor ?? null
    return formatRiplhProvenanceBadge(prov, auditor)
  })
  const escalationTags = computed(() =>
    escalationSignalTags(riplhProvenance.value.escalation, riplhProvenance.value.browserProvenance),
  )
  const routeDurationMs = computed(() =>
    routeData.value?.provenance?.timingTotal ?? riplhRoute.value.timingMs ?? null,
  )
  const performanceSourceText = computed(() => {
    const source = routeData.value?.provenance?.performanceSource
    return source
      ? performanceSourceDetails(source).join(' · ')
      : null
  })

  const scores = computed(() => {
    const categorySummaries = routeData.value?.categories
    if (categorySummaries?.length) {
      return inSparkOrder(categorySummaries)
        .filter(category => category.score != null)
        .map<RouteScoreSummary>(category => ({
          id: category.id,
          label: CATEGORY_LABELS[category.id] || category.title,
          score: category.score,
          categoryScoreDisplayMode: category.categoryScoreDisplayMode ?? 'gauge',
          auditCount: category.auditCount,
          passingCount: category.passingCount,
        }))
    }

    const routeRow = routeData.value?.route
    if (!routeRow)
      return []
    const categories: RouteScoreSummary[] = [
      {
        id: 'performance',
        label: 'Performance',
        score: routeRow.scorePerformance,
        categoryScoreDisplayMode: 'gauge',
        auditCount: 0,
        passingCount: 0,
      },
      {
        id: 'accessibility',
        label: 'Accessibility',
        score: routeRow.scoreAccessibility,
        categoryScoreDisplayMode: 'gauge',
        auditCount: 0,
        passingCount: 0,
      },
      {
        id: 'seo',
        label: 'SEO',
        score: routeRow.scoreSeo,
        categoryScoreDisplayMode: 'gauge',
        auditCount: 0,
        passingCount: 0,
      },
      {
        id: 'best-practices',
        label: 'Best Practices',
        score: routeRow.scoreBestPractices,
        categoryScoreDisplayMode: 'gauge',
        auditCount: 0,
        passingCount: 0,
      },
    ]
    if (routeRow.scoreAgenticBrowsing != null) {
      categories.push({
        id: 'agentic-browsing',
        label: 'Agentic Browsing',
        score: routeRow.scoreAgenticBrowsing,
        categoryScoreDisplayMode: 'fraction',
        auditCount: 0,
        passingCount: 0,
      })
    }
    return categories.filter(category => category.score != null)
  })

  function categoryScoreLabel(category: RouteScoreSummary): string | number {
    if (category.categoryScoreDisplayMode === 'fraction' && category.auditCount > 0)
      return `${category.passingCount}/${category.auditCount}`
    return scoreToLabel(category.score)
  }

  const metricGroups = computed(() => buildRouteDetailMetrics(routeData.value?.route))
  const cwvMetrics = computed(() => metricGroups.value.cwv)
  const secondaryMetrics = computed(() => metricGroups.value.secondary)
  const metrics = computed(() => metricGroups.value.all)

  const categoryAudits = computed(() => {
    const categories = routeData.value?.categories
    const audits = routeData.value?.audits
    if (!categories || !audits)
      return []

    return inSparkOrder(categories).map((category) => {
      const groups = groupPageAudits(audits, category.auditRefs)

      return {
        id: category.id,
        label: CATEGORY_LABELS[category.id] || category.title,
        icon: CATEGORY_ICONS[category.id] || 'folder',
        score: category.score,
        categoryScoreDisplayMode: category.categoryScoreDisplayMode ?? 'gauge',
        ...groups,
        otherGroups: [
          { label: 'Audit errors', audits: groups.errors, status: 'error' as const },
          { label: 'Unknown audit results', audits: groups.unknown, status: 'neutral' as const },
          { label: 'Informative audits', audits: groups.informative, status: 'neutral' as const },
          { label: 'Additional items to manually check', audits: groups.manual, status: 'neutral' as const },
          { label: 'Not applicable', audits: groups.notApplicable, status: 'neutral' as const },
        ].filter(group => group.audits.length > 0),
      }
    })
  })

  return {
    scanId,
    routePath,
    fullUrl,
    status,
    scanMetaStatus,
    routeError,
    scanMetaError,
    failedLiveRoute,
    refreshRoute,
    refreshScanMeta,
    routeData,
    rescanning,
    rescanningBrowser,
    executionLayer,
    canRunBrowserAudit,
    screenshotVisible,
    screenshotExpanded,
    hasScreenshot,
    deviceFilter,
    displayedDevice,
    availableDevices,
    hasMultipleDevices,
    rawLhrUrl,
    lhrDownloadName,
    screenshotFullUrl,
    screenshotImageUrl,
    riplhProvenance,
    riplhBadge,
    escalationTags,
    routeDurationMs,
    performanceSourceText,
    scores,
    metrics,
    cwvMetrics,
    secondaryMetrics,
    categoryAudits,
    scoreToColor: restrainedScoreColor,
    scoreToLabel,
    categoryScoreLabel,
    formatBytes,
    formatMetric: formatRouteDetailMetric,
    metricColor: restrainedCwvColor,
    severityColor: routeSeverityColor,
    parseMarkdownLinks,
    hasVisibleContent: hasVisibleAuditItem,
    hasNonZeroSavings,
    backToRoutes,
    rescanRoute,
    rescanWithBrowser,
  }
}
