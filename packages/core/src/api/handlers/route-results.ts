import type { RouteFilter, RouteSort, ScanRouteRepository } from '@unlighthouse/contracts/ports'
import type { Device, ScanId, ScanRoute } from '@unlighthouse/contracts/types/atoms'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import { CategorySchema, MetricNameSchema, ScanRouteSchema } from '@unlighthouse/contracts/types/atoms'
import { routeMetricValue, routeNumericValue } from '../../comparison/policy'

export interface RouteFilterInput {
  minScore?: RouteFilter['minScore']
  maxMetric?: RouteFilter['maxMetric']
  urlPattern?: string
}

export function isLiteralUrlPattern(pattern: string): boolean {
  return pattern.length > 0 && !/[\\^$.|?*+()[\]{}]/.test(pattern)
}

export function compileUrlPattern(urlPattern: string | undefined): RegExp | null {
  if (!urlPattern)
    return null
  try {
    return new RegExp(urlPattern)
  }
  catch (cause) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: `Invalid urlPattern regular expression: ${urlPattern}`,
      cause,
    })
  }
}

export function routeFilterForStorage(filter?: RouteFilterInput, urlPattern?: string): RouteFilter | undefined {
  const pattern = filter?.urlPattern ?? urlPattern
  const storageFilter: RouteFilter = {
    minScore: filter?.minScore,
    maxMetric: filter?.maxMetric,
    urlPattern: pattern && isLiteralUrlPattern(pattern)
      ? pattern
      : undefined,
  }

  if (!storageFilter.minScore && !storageFilter.maxMetric && !storageFilter.urlPattern)
    return undefined
  return storageFilter
}

export function applyRouteRegexFallback(items: ScanRoute[], urlPattern: string | undefined, storageFilter?: RouteFilter): ScanRoute[] {
  if (!urlPattern || storageFilter?.urlPattern != null)
    return items

  const matcher = compileUrlPattern(urlPattern)
  if (!matcher)
    return items
  return items.filter(route => matcher.test(route.url))
}

export interface ListScanRoutesOptions {
  page: number
  pageSize: number
  device?: Device
  filter?: RouteFilterInput
  urlPattern?: string
  sort?: RouteSort
}

export async function listScanRoutes(
  routes: ScanRouteRepository,
  scanId: ScanId,
  opts: ListScanRoutesOptions,
): Promise<{ items: ScanRoute[], total: number }> {
  const effectivePattern = opts.filter?.urlPattern ?? opts.urlPattern
  const matcher = compileUrlPattern(effectivePattern)
  const filterForStorage = routeFilterForStorage(opts.filter, opts.urlPattern)

  if (matcher && filterForStorage?.urlPattern == null) {
    const matched: ScanRoute[] = []
    const batchSize = 1000
    let fetchPage = 1
    while (true) {
      const batch = await routes.listForScan(scanId, {
        page: fetchPage,
        pageSize: batchSize,
        device: opts.device,
        filter: filterForStorage,
        sort: opts.sort,
      })
      for (const route of batch.items) {
        if (matcher.test(route.url))
          matched.push(route)
      }
      if (batch.items.length === 0 || fetchPage * batchSize >= batch.total)
        break
      fetchPage += 1
    }
    const start = (opts.page - 1) * opts.pageSize
    return {
      items: matched.slice(start, start + opts.pageSize),
      total: matched.length,
    }
  }

  const page = await routes.listForScan(scanId, {
    page: opts.page,
    pageSize: opts.pageSize,
    device: opts.device,
    filter: filterForStorage,
    sort: opts.sort,
  })
  return {
    items: page.items,
    total: page.total,
  }
}

export function applyRouteFilter(items: ScanRoute[], filter: RouteFilterInput | undefined): ScanRoute[] {
  if (!filter)
    return items

  const urlMatcher = compileUrlPattern(filter.urlPattern)

  return items.filter((route) => {
    if (urlMatcher && !urlMatcher.test(route.url))
      return false

    if (filter.minScore) {
      for (const category of CategorySchema.options) {
        const min = filter.minScore[category]
        if (min == null)
          continue
        const value = routeMetricValue(route, category)
        if (value == null || value < min)
          return false
      }
    }

    if (filter.maxMetric) {
      for (const metric of MetricNameSchema.options) {
        const max = filter.maxMetric[metric]
        if (max == null)
          continue
        const value = routeMetricValue(route, metric)
        if (value != null && value > max)
          return false
      }
    }

    return true
  })
}

export function applyRouteSort(items: ScanRoute[], sort?: RouteSort): ScanRoute[] {
  if (!sort)
    return items

  const sorted = [...items]
  const numSort = (key: keyof ScanRoute, asc: boolean) => (a: ScanRoute, b: ScanRoute) => {
    const av = routeNumericValue(a, key) ?? (asc
      ? Infinity
      : -Infinity)
    const bv = routeNumericValue(b, key) ?? (asc
      ? Infinity
      : -Infinity)
    return asc
      ? av - bv
      : bv - av
  }

  const sortFn: Record<RouteSort, (a: ScanRoute, b: ScanRoute) => number> = {
    'score-asc': numSort('scorePerformance', true),
    'score-desc': numSort('scorePerformance', false),
    'lcp-asc': numSort('lcp', true),
    'lcp-desc': numSort('lcp', false),
    'cls-asc': numSort('cls', true),
    'cls-desc': numSort('cls', false),
    'fcp-asc': numSort('fcp', true),
    'fcp-desc': numSort('fcp', false),
    'tbt-asc': numSort('tbt', true),
    'tbt-desc': numSort('tbt', false),
    'ttfb-asc': numSort('ttfb', true),
    'ttfb-desc': numSort('ttfb', false),
    'si-asc': numSort('si', true),
    'si-desc': numSort('si', false),
    'inp-asc': numSort('inp', true),
    'inp-desc': numSort('inp', false),
    'url-asc': (a, b) => a.url.localeCompare(b.url),
    'capturedAt-desc': (a, b) => b.capturedAt.localeCompare(a.capturedAt),
  }

  sorted.sort(sortFn[sort])
  return sorted
}

export function projectRoute(route: ScanRoute, projection: readonly string[]): ScanRoute {
  const keep = new Set(projection)
  const out: Record<string, unknown> = {
    url: route.url,
    path: route.path,
    scanId: route.scanId,
    device: route.device,
    lhrBlobKey: route.lhrBlobKey,
    reportBlobKey: route.reportBlobKey,
    screenshotBlobKey: route.screenshotBlobKey,
    capturedAt: route.capturedAt,
    lighthouseVersion: route.lighthouseVersion,
    auditor: route.auditor,
    executionLayer: route.executionLayer,
    timingMs: route.timingMs,
    warningsCount: route.warningsCount,
    hasRuntimeError: route.hasRuntimeError,
    routeName: route.routeName,
    scorePerformance: route.scorePerformance,
    scoreAccessibility: route.scoreAccessibility,
    scoreSeo: route.scoreSeo,
    scoreBestPractices: route.scoreBestPractices,
    scoreAgenticBrowsing: route.scoreAgenticBrowsing,
  }

  for (const metric of [
    'lcp',
    'cls',
    'inp',
    'fcp',
    'ttfb',
    'tbt',
    'si',
  ]) {
    out[metric] = keep.has(metric)
      ? routeNumericValue(route, metric)
      : null
  }

  return ScanRouteSchema.parse(out)
}
