import type { SortingState } from '@tanstack/vue-table'
import type { Device } from '@unlighthouse/contracts'
import type { ExecutionLayer } from '~/features/scan/riplh'
import type { RouteGrouping } from '~/features/scan/route-families'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { watchDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { extractRiplhRouteFields } from '~/features/scan/riplh'
import { useScanBase } from '~/features/scan/route-context'
import { isRouteGrouping, hasRouteFamilies as rowsHaveRouteFamilies } from '~/features/scan/route-families'
import { scanRouteLink } from '~/features/scan/route-links'
import { restrainedCwvColor, restrainedScoreFillColor } from '~/features/scan/score-restraint'
import { comparisonForLoadedScan } from '~/features/sites/history-baselines'
import { useScanStore } from '~/stores/scan'
import { formatDisplayUrl } from '~/utils/site-url'

type RouteDeviceFilter = 'all' | 'mobile' | 'desktop'
export type RouteQuickFilter = 'all' | 'failing' | 'poor-cwv' | 'failed'
type RouteDensity = 'comfortable' | 'compact'

export interface RouteRow {
  url: string
  path: string
  routeName?: string | null
  device: string
  auditor: string | null
  lhrBlobKey?: string | null
  screenshotBlobKey?: string | null
  capturedAt?: string | null
  executionLayer?: ExecutionLayer | null
  timingMs?: number | null
  warningsCount?: number | null
  hasRuntimeError?: boolean | null
  errorCode?: string | null
  errorMessage?: string | null
  scorePerformance: number | null
  scoreAccessibility: number | null
  scoreSeo: number | null
  scoreBestPractices: number | null
  scoreAgenticBrowsing: number | null
  lcp: number | null
  cls: number | null
  tbt: number | null
  inp: number | null
  fcp: number | null
  si: number | null
  ttfb: number | null
}

interface RouteSummary {
  count: number
  avg: number | null
  pass: number
  needs: number
  poor: number
  devices: string[]
}

const ROUTES_PAGE_SIZE = 500

export const QUICK_FILTERS = [
  { key: 'all', label: 'All' },
  { key: 'failing', label: 'Below 90' },
  { key: 'poor-cwv', label: 'Poor CWV' },
  { key: 'failed', label: 'Failed' },
] as const

export const SCORE_COLS: { key: keyof Pick<RouteRow, 'scorePerformance' | 'scoreAccessibility' | 'scoreSeo' | 'scoreBestPractices' | 'scoreAgenticBrowsing'>, label: string }[] = [
  { key: 'scorePerformance', label: 'Perf' },
  { key: 'scoreAccessibility', label: 'A11y' },
  { key: 'scoreSeo', label: 'SEO' },
  { key: 'scoreBestPractices', label: 'BP' },
  { key: 'scoreAgenticBrowsing', label: 'Agentic' },
]

export const PERFORMANCE_COLS: { key: keyof Pick<RouteRow, 'lcp' | 'cls' | 'tbt' | 'inp'>, label: string, unit: 'ms' | '' }[] = [
  { key: 'lcp', label: 'LCP', unit: 'ms' },
  { key: 'cls', label: 'CLS', unit: '' },
  { key: 'tbt', label: 'TBT', unit: 'ms' },
  { key: 'inp', label: 'INP', unit: 'ms' },
]

export const EXTRA_PERFORMANCE_COLS: { key: keyof Pick<RouteRow, 'fcp' | 'ttfb' | 'si'>, label: string, unit: 'ms' | '' }[] = [
  { key: 'fcp', label: 'FCP', unit: 'ms' },
  { key: 'ttfb', label: 'TTFB', unit: 'ms' },
  { key: 'si', label: 'SI', unit: 'ms' },
]

export const OPTIONAL_HIDDEN_COLS = new Set([
  'routeName',
  'fcp',
  'ttfb',
  'si',
  'capturedAt',
])

export const COLUMN_LABELS = {
  thumbnail: 'Thumbnail',
  path: 'Path',
  routeName: 'Route family',
  device: 'Device',
  auditor: 'Auditor',
  executionLayer: 'Layer',
  scorePerformance: 'Performance',
  scoreAccessibility: 'Accessibility',
  scoreSeo: 'SEO',
  scoreBestPractices: 'Best Practices',
  scoreAgenticBrowsing: 'Agentic Browsing',
  delta: 'Delta vs prev',
  lcp: 'LCP',
  cls: 'CLS',
  tbt: 'TBT',
  inp: 'INP',
  fcp: 'FCP',
  ttfb: 'TTFB',
  si: 'SI',
  timingMs: 'Duration',
  capturedAt: 'Captured at',
} as const satisfies Record<string, string>

export function routeColumnLabel(id: string): string {
  return (COLUMN_LABELS as Record<string, string>)[id] ?? id
}

export function routeThumbKey(scanId: string, row: Pick<RouteRow, 'path' | 'url' | 'device'>): string {
  return `${scanId}:${row.path || row.url}:${row.device}`
}

export function computeHiddenDefaultColumns(
  rows: readonly RouteRow[],
  failedThumbKeys: ReadonlySet<string>,
  scanId: string,
): Set<string> {
  const hidden = new Set(OPTIONAL_HIDDEN_COLS)
  if (!rows.some(row => row.timingMs != null))
    hidden.add('timingMs')
  if (!rows.some(row => row.inp != null))
    hidden.add('inp')
  if (rows.length > 0 && rows.every(row => row.executionLayer === 'static' || failedThumbKeys.has(routeThumbKey(scanId, row))))
    hidden.add('thumbnail')
  return hidden
}

function queryString(value: unknown): string {
  if (Array.isArray(value))
    return queryString(value[0])
  return typeof value === 'string'
    ? value
    : ''
}

function isRouteDeviceFilter(value: string): value is RouteDeviceFilter {
  return value === 'all' || value === 'mobile' || value === 'desktop'
}

function isRouteQuickFilter(value: string): value is RouteQuickFilter {
  return value === 'all' || value === 'failing' || value === 'poor-cwv' || value === 'failed'
}

export function overallRouteScore(row: Pick<RouteRow, 'scorePerformance' | 'scoreAccessibility' | 'scoreSeo' | 'scoreBestPractices'>): number | null {
  const scores = [
    row.scorePerformance,
    row.scoreAccessibility,
    row.scoreSeo,
    row.scoreBestPractices,
  ].filter((score): score is number => score != null)
  if (!scores.length)
    return null
  return Math.round((scores.reduce((total, score) => total + score, 0) / scores.length) * 100)
}

export const cwvColor = restrainedCwvColor

function routeScore100Color(value: number | null): string {
  return restrainedScoreFillColor(value != null
    ? value / 100
    : null, 'var(--ui-text-muted)')
}

export function formatRouteMetric(value: number | null, unit: 'ms' | '' = 'ms'): string {
  return formatMetricValue(value, unit)
}

function parseRouteSort(value?: string | null): SortingState {
  if (!value) {
    return [
      { id: 'scorePerformance', desc: false },
    ]
  }
  const [id, dir] = value.split(':')
  return id
    ? [
        { id, desc: dir === 'desc' },
      ]
    : [
        { id: 'scorePerformance', desc: false },
      ]
}

function passesQuickFilter(row: RouteRow, quick: RouteQuickFilter): boolean {
  if (quick === 'failed')
    return Boolean(row.hasRuntimeError)
  if (quick === 'failing') {
    return [
      row.scorePerformance,
      row.scoreAccessibility,
      row.scoreSeo,
      row.scoreBestPractices,
    ]
      .some((score) => {
        const band = scoreBand(score)
        return band != null && band !== 'good'
      })
  }
  if (quick === 'poor-cwv') {
    return cwvBand('lcp', row.lcp) === 'poor' || cwvBand('cls', row.cls) === 'poor'
      || cwvBand('tbt', row.tbt) === 'poor' || cwvBand('inp', row.inp) === 'poor'
  }
  return true
}

export function filterRouteRows(
  rows: readonly RouteRow[],
  filters: { q: string, device: RouteDeviceFilter, quick: RouteQuickFilter },
): RouteRow[] {
  const needle = filters.q.trim().toLowerCase()
  return rows.filter((row) => {
    if (filters.device !== 'all' && row.device !== filters.device)
      return false
    if (needle) {
      const pathMatch = (row.path || row.url).toLowerCase().includes(needle)
      const familyMatch = (row.routeName ?? '').toLowerCase().includes(needle)
      if (!pathMatch && !familyMatch)
        return false
    }
    return passesQuickFilter(row, filters.quick)
  })
}

export function computeQuickFilterCounts(rows: readonly RouteRow[]): Record<RouteQuickFilter, number> {
  return {
    'all': rows.length,
    'failing': rows.filter(row => passesQuickFilter(row, 'failing')).length,
    'poor-cwv': rows.filter(row => passesQuickFilter(row, 'poor-cwv')).length,
    'failed': rows.filter(row => passesQuickFilter(row, 'failed')).length,
  }
}

function summarizeRoutes(rows: RouteRow[]): RouteSummary {
  const overalls = rows.map(overallRouteScore).filter((score): score is number => score != null)
  const avg = overalls.length
    ? Math.round(overalls.reduce((total, score) => total + score, 0) / overalls.length)
    : null
  let pass = 0
  let needs = 0
  let poor = 0
  for (const score of overalls) {
    if (score >= 90)
      pass++
    else if (score >= 50)
      needs++
    else
      poor++
  }
  return {
    count: rows.length,
    avg,
    pass,
    needs,
    poor,
    devices: [
      ...new Set(rows.map(row => row.device).filter(Boolean)),
    ],
  }
}

function routeFilterQuery(filters: { q: string, device: RouteDeviceFilter, quick: RouteQuickFilter, grouping: RouteGrouping, sorting: SortingState }): Record<string, string> {
  const query: Record<string, string> = {}
  if (filters.q.trim())
    query.q = filters.q.trim()
  if (filters.device !== 'all')
    query.device = filters.device
  if (filters.quick !== 'all')
    query.f = filters.quick
  if (filters.grouping !== 'none')
    query.group = filters.grouping
  const sort = filters.sorting[0]
  if (sort)
    query.sort = `${sort.id}:${sort.desc ? 'desc' : 'asc'}`
  return query
}

async function optionalApiRead<T>(command: string, promise: Promise<T>): Promise<T | null> {
  return promise.catch((err) => {
    logOperationalWarn('ui.optional_api_read_failed', err, { command, feature: 'routes-table' }, console)
    return null
  })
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

export function useScanRoutesTable() {
  const router = useRouter()
  const route = useRoute()
  const api = useApi()
  const store = useScanStore()
  const { openInspect } = useRouteInspector()
  const { scanId, scanBase } = useScanBase()
  const rawDevice = queryString(route.query.device)
  const deviceFilter = ref<RouteDeviceFilter>(isRouteDeviceFilter(rawDevice)
    ? rawDevice
    : 'all')

  const { data: scanResults, error: resultsError, refresh } = useApiQuery(
    'scan.results',
    () => ({ scanId: scanId.value, page: 1, pageSize: ROUTES_PAGE_SIZE }),
  )

  const isStatic = useIsStatic()
  const { data: scanMeta } = useApiQuery(
    'scan.meta',
    () => ({ scanId: scanId.value }),
    {
      enabled: computed(() => !isStatic),
    },
  )
  const { data: historyData } = useApiQuery(
    'history.list',
    () => ({ site: scanMeta.value?.site, page: 1, pageSize: 50 }),
    {
      enabled: computed(() => !isStatic && Boolean(scanMeta.value?.site)),
    },
  )

  const prevComparison = computed(() => {
    if (isStatic || !scanMeta.value || !historyData.value)
      return null
    const current = historyData.value.items.find(scan => scan.scanId === scanId.value)
    if (!current)
      return null
    const requestedDevice = deviceFilter.value
    const selectedDevice = requestedDevice === 'all'
      ? scanMeta.value.device as Device
      : requestedDevice
    return comparisonForLoadedScan(current, historyData.value.items, selectedDevice)
  })

  const { data: prevData } = useNuxtAsyncQuery<{ scores: Map<string, number>, device: Device } | null>(
    async () => {
      const comparison = prevComparison.value
      if (!comparison)
        return null
      const res = await optionalApiRead('scan.results', api['scan.results']({
        scanId: comparison.base.scanId,
        device: comparison.device,
        page: 1,
        pageSize: ROUTES_PAGE_SIZE,
      }))
      if (!res)
        return null
      const map = new Map<string, number>()
      for (const row of res.items as RouteRow[]) {
        const score = overallRouteScore(row)
        if (score != null)
          map.set(`${row.device}:${row.path || row.url}`, score)
      }
      return { scores: map, device: comparison.device }
    },
    {
      key: () => `routes-prev:${scanId.value}:${prevComparison.value?.base.scanId ?? ''}:${prevComparison.value?.device ?? ''}`,
      enabled: computed(() => !isStatic && Boolean(prevComparison.value)),
    },
  )

  const allRows = computed<RouteRow[]>(() => {
    const persisted = (scanResults.value?.items ?? []).map((item) => {
      const riplh = extractRiplhRouteFields(item)
      return {
        ...(item as RouteRow),
        executionLayer: riplh.executionLayer ?? null,
        timingMs: riplh.timingMs ?? null,
        warningsCount: riplh.warningsCount ?? null,
        hasRuntimeError: riplh.hasRuntimeError ?? null,
      }
    })

    if (store.scanId !== scanId.value)
      return persisted

    const seen = new Set(persisted.map(r => `${r.url}::${r.device}`))
    const liveFailed: RouteRow[] = []
    for (const r of store.recentRoutes) {
      if (r.status !== 'failed')
        continue
      const dev = r.device ?? store.device ?? 'mobile'
      if (seen.has(`${r.url}::${dev}`) || persisted.some(p => p.url === r.url && p.hasRuntimeError))
        continue
      liveFailed.push({
        url: r.url,
        path: pathFromUrl(r.url),
        routeName: null,
        device: dev,
        auditor: null,
        screenshotBlobKey: null,
        capturedAt: new Date(r.timestamp).toISOString(),
        executionLayer: r.layer === 'static' || r.layer === 'browser' || r.layer === 'hybrid-deduped'
          ? r.layer
          : null,
        timingMs: r.durationMs,
        warningsCount: null,
        hasRuntimeError: true,
        errorCode: r.errorCode,
        errorMessage: r.errorMessage,
        scorePerformance: null,
        scoreAccessibility: null,
        scoreSeo: null,
        scoreBestPractices: null,
        scoreAgenticBrowsing: null,
        lcp: null,
        cls: null,
        tbt: null,
        inp: null,
        fcp: null,
        si: null,
        ttfb: null,
      })
    }

    return liveFailed.length
      ? [
          ...liveFailed,
          ...persisted,
        ]
      : persisted
  })

  const total = computed(() => Math.max(scanResults.value?.total ?? 0, allRows.value.length))
  const truncated = computed(() => (scanResults.value?.total ?? 0) > (scanResults.value?.items.length ?? 0))
  const prevMap = computed(() => prevData.value?.scores ?? null)
  const previousDevice = computed(() => prevData.value?.device)
  // Compare with the previous scan only when something moved.
  const hasPrev = computed(() => allRows.value.some((row) => {
    const previous = row.device === previousDevice.value
      ? prevMap.value?.get(`${row.device}:${row.path || row.url}`)
      : null
    const current = overallRouteScore(row)
    return previous != null && current != null && previous !== current
  }))
  const hasMultipleDevices = computed(() => new Set(allRows.value.map(row => row.device)).size > 1)
  const hasMultipleAuditors = computed(() => new Set(allRows.value.map(row => row.auditor).filter((a): a is string => a != null)).size > 1)
  const hasExecutionLayers = computed(() => new Set(allRows.value.map(row => row.executionLayer).filter(Boolean)).size > 1)
  const hasTimingMs = computed(() => allRows.value.some(row => row.timingMs != null))
  const hasRouteFamilies = computed(() => rowsHaveRouteFamilies(allRows.value))
  const hasFailedRows = computed(() => allRows.value.some(row => Boolean(row.hasRuntimeError)))

  const q = ref(queryString(route.query.q))
  const rawQuick = queryString(route.query.f)
  const quick = ref<RouteQuickFilter>(isRouteQuickFilter(rawQuick)
    ? rawQuick
    : 'all')
  const rawGrouping = queryString(route.query.group)
  const grouping = ref<RouteGrouping>(isRouteGrouping(rawGrouping)
    ? rawGrouping
    : 'none')

  const baseFiltered = computed(() => filterRouteRows(allRows.value, {
    q: q.value,
    device: deviceFilter.value,
    quick: 'all',
  }))
  const quickCounts = computed(() => computeQuickFilterCounts(baseFiltered.value))

  const filtered = computed(() => filterRouteRows(allRows.value, {
    q: q.value,
    device: deviceFilter.value,
    quick: quick.value,
  }))

  const hasActiveFilters = computed(() => Boolean(
    q.value.trim()
    || quick.value !== 'all'
    || deviceFilter.value !== 'all',
  ))

  const showAllMetrics = ref(false)
  const summary = computed(() => summarizeRoutes(filtered.value))
  const sorting = ref<SortingState>(parseRouteSort(queryString(route.query.sort)))

  function syncRouteQuery() {
    void router.replace({
      query: routeFilterQuery({
        q: q.value,
        device: deviceFilter.value,
        quick: quick.value,
        grouping: grouping.value,
        sorting: sorting.value,
      }),
    })
  }

  watch([
    deviceFilter,
    quick,
    grouping,
    sorting,
  ], syncRouteQuery, { deep: true })
  watchDebounced(q, syncRouteQuery, { debounce: 300, maxWait: 600 })

  watch(() => route.query.f, (val) => {
    const raw = queryString(val)
    const next = isRouteQuickFilter(raw)
      ? raw
      : 'all'
    if (quick.value !== next)
      quick.value = next
  })

  watch(() => route.query.group, (val) => {
    const raw = queryString(val)
    const next = isRouteGrouping(raw)
      ? raw
      : 'none'
    if (grouping.value !== next)
      grouping.value = next
  })

  watch(() => route.query.device, (val) => {
    const raw = queryString(val)
    const next = isRouteDeviceFilter(raw)
      ? raw
      : 'all'
    if (deviceFilter.value !== next)
      deviceFilter.value = next
  })

  function clearFilters() {
    q.value = ''
    quick.value = 'all'
    deviceFilter.value = 'all'
    syncRouteQuery()
  }

  async function copyRouteUrl(row: RouteRow) {
    try {
      await navigator.clipboard.writeText(row.url)
      toast.success('URL copied')
    }
    catch (_err) {
      // Clipboard denial is already surfaced to the user through the toast.
      toast.error('Copy URL failed', { description: 'Allow clipboard access and retry.' })
    }
  }

  const rescan = useApiMutation('route.rescan', {
    invalidates: [
      'route.get',
      'scan.results',
      'scan.summary',
      'pack.run',
      'pack.summaries',
    ],
  })
  const rescanningKey = ref<string | null>(null)
  async function rescanRoute(row: RouteRow) {
    const key = `${row.url}::${row.device}`
    rescanningKey.value = key
    try {
      const targetDevice = row.device === 'mobile' || row.device === 'desktop'
        ? row.device as Device
        : undefined
      const result = await rescan.mutateSafe({
        scanId: scanId.value,
        url: row.url,
        device: targetDevice,
      })
      if (result._tag === 'err') {
        toast.error('Route rescan failed', { description: `${normalizeApiError(result.error).message}. Check the route URL and retry.` })
        return
      }
      toast.success('Route rescan complete', { description: row.path || formatDisplayUrl(row.url) })
    }
    finally {
      if (rescanningKey.value === key)
        rescanningKey.value = null
    }
  }

  function openRoute(row: RouteRow) {
    openInspect({
      scanId: scanId.value,
      path: row.path || row.url,
      url: row.url,
      device: row.device,
      siblings: filtered.value.map(r => ({
        path: r.path || r.url,
        url: r.url,
        device: r.device,
      })),
    })
  }

  function routeLink(row: RouteRow) {
    return scanRouteLink(scanBase.value, row.path || row.url, row.device, row.url)
  }

  const density = ref<RouteDensity>('compact')

  return {
    store,
    scanId,
    resultsError,
    refresh,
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
    hasFailedRows,
    q,
    deviceFilter,
    quick,
    grouping,
    quickCounts,
    filtered,
    hasActiveFilters,
    showAllMetrics,
    summary,
    score100Color: routeScore100Color,
    sorting,
    density,
    rescanningKey,
    clearFilters,
    copyRouteUrl,
    rescanRoute,
    openRoute,
    routeLink,
  }
}
