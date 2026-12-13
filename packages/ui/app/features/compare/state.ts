import type { Device, Scan, ScanId, ScanSummary } from '@unlighthouse/contracts'
import { SORT_OPTIONS } from './presentation'

export type CompareStatusFilter = 'all' | 'changed' | 'regressed' | 'improved' | 'added' | 'removed'
export type CompareDeviceFilter = '' | Device

export interface CompareQueryState {
  status: CompareStatusFilter
  device: CompareDeviceFilter
  q: string
  page: number
  sort: string
}

export type ComparePairIds = readonly [baseScanId: string | undefined, currentScanId: string | undefined]

export interface CompareScanLike {
  site: string
  device: Device
  summary?: { devices?: Device[] } | null
}

export type ComparePairCompatibility
  = | { _tag: 'missing-current' }
    | { _tag: 'missing-base' }
    | { _tag: 'loading-metadata' }
    | { _tag: 'same-scan' }
    | { _tag: 'different-site' }
    | { _tag: 'no-shared-device', baseDevices: Device[], currentDevices: Device[] }
    | { _tag: 'ready', sharedDevices: Device[], baseOnlyDevices: Device[], currentOnlyDevices: Device[] }

export const COMPARE_THRESHOLD_KEYS = [
  'performance',
  'accessibility',
  'seo',
  'best-practices',
  'agentic-browsing',
  'lcp',
  'cls',
  'inp',
  'fcp',
  'ttfb',
  'tbt',
  'si',
] as const

export const THRESHOLD_QUERY_PREFIX = 't_'

const COMPARE_STATUS_FILTERS = new Set<CompareStatusFilter>([
  'all',
  'changed',
  'regressed',
  'improved',
  'added',
  'removed',
])
const COMPARE_SORTS = new Set(SORT_OPTIONS.map(option => option.value))
const DEVICE_ORDER: Device[] = ['mobile', 'desktop']

function queryString(value: unknown): string {
  return typeof value === 'string'
    ? value
    : ''
}

function orderedDevices(scan: CompareScanLike): Device[] {
  const devices = scan.summary?.devices?.length
    ? scan.summary.devices
    : [scan.device]
  const unique = new Set(devices)
  return DEVICE_ORDER.filter(device => unique.has(device))
}

function scanOrigin(site: string): string {
  return URL.canParse(site)
    ? new URL(site).origin
    : site
}

export function emptyThresholdMap(): Record<string, string> {
  const out: Record<string, string> = {}
  for (const key of COMPARE_THRESHOLD_KEYS)
    out[key] = ''
  return out
}

export function parseCompareQueryState(query: Record<string, unknown>): CompareQueryState {
  const statusCandidate = queryString(query.status) as CompareStatusFilter
  const status = COMPARE_STATUS_FILTERS.has(statusCandidate)
    ? statusCandidate
    : 'all'
  const deviceCandidate = queryString(query.device)
  const device = deviceCandidate === 'mobile' || deviceCandidate === 'desktop'
    ? deviceCandidate
    : ''
  const parsedPage = Number.parseInt(queryString(query.page), 10)
  const page = Number.isInteger(parsedPage) && parsedPage > 0
    ? parsedPage
    : 1
  const sortCandidate = queryString(query.sort)
  const sort = COMPARE_SORTS.has(sortCandidate)
    ? sortCandidate
    : 'delta-perf-desc'

  return {
    status,
    device,
    q: queryString(query.q),
    page,
    sort,
  }
}

export function parseCompareThresholdsQuery(query: Record<string, unknown>): Record<string, string> {
  const out = emptyThresholdMap()
  for (const key of COMPARE_THRESHOLD_KEYS) {
    const raw = queryString(query[`${THRESHOLD_QUERY_PREFIX}${key}`]).trim()
    if (!raw)
      continue
    const parsed = Number.parseFloat(raw)
    if (Number.isFinite(parsed) && parsed >= 0)
      out[key] = raw
  }
  return out
}

export function parseCompareSelectedQuery(query: Record<string, unknown>): string | null {
  const raw = queryString(query.selected).trim()
  return raw || null
}

export interface SerializeCompareQueryInput {
  currentScanId?: string
  baseScanId?: string
  status: CompareStatusFilter
  device: CompareDeviceFilter
  q: string
  page: number
  sort: string
  selected: string | null
  thresholds: Record<string, string>
}

export type CompareQueryRecord = Record<string, string | null | undefined | (string | null)[]>

function normalizeQueryValue(value: unknown): string | null | undefined | (string | null)[] {
  if (value === undefined || value === null)
    return value
  if (Array.isArray(value)) {
    return value.map(item => (item === null || item === undefined
      ? null
      : String(item)))
  }
  if (typeof value === 'string')
    return value
  if (typeof value === 'number' || typeof value === 'boolean')
    return String(value)
  return undefined
}

export function serializeCompareQuery(
  existingQuery: Record<string, unknown>,
  state: SerializeCompareQueryInput,
): CompareQueryRecord {
  const next: CompareQueryRecord = {}
  for (const [key, value] of Object.entries(existingQuery)) {
    const normalized = normalizeQueryValue(value)
    if (normalized !== undefined)
      next[key] = normalized
  }
  next.current = state.currentScanId || undefined
  next.base = state.baseScanId || undefined
  next.status = state.status === 'all'
    ? undefined
    : state.status
  next.device = state.device || undefined
  next.q = state.q || undefined
  next.page = state.page <= 1
    ? undefined
    : String(state.page)
  next.sort = state.sort === 'delta-perf-desc'
    ? undefined
    : state.sort
  next.selected = state.selected || undefined
  for (const key of COMPARE_THRESHOLD_KEYS) {
    const raw = (state.thresholds[key] ?? '').trim()
    const parsed = Number.parseFloat(raw)
    next[`${THRESHOLD_QUERY_PREFIX}${key}`] = raw && Number.isFinite(parsed) && parsed >= 0
      ? raw
      : undefined
  }
  return next
}

export function areCompareQueriesEqual(a: Record<string, unknown>, b: Record<string, unknown>): boolean {
  const keys = new Set([
    ...Object.keys(a),
    ...Object.keys(b),
  ])
  for (const key of keys) {
    const av = a[key] === undefined
      ? undefined
      : String(a[key])
    const bv = b[key] === undefined
      ? undefined
      : String(b[key])
    if (av !== bv)
      return false
  }
  return true
}

export function didComparePairChange(previous: ComparePairIds | undefined, current: ComparePairIds): boolean {
  return previous !== undefined && (previous[0] !== current[0] || previous[1] !== current[1])
}

export function isBaseNewerThanCurrent(
  baseStartedAt: string | null | undefined,
  currentStartedAt: string | null | undefined,
): boolean {
  if (!baseStartedAt || !currentStartedAt)
    return false
  const baseTs = Date.parse(baseStartedAt)
  const currentTs = Date.parse(currentStartedAt)
  return Number.isFinite(baseTs) && Number.isFinite(currentTs) && baseTs > currentTs
}

export function resolveCompatibleDeviceFilter(
  device: CompareDeviceFilter,
  compatibility: ComparePairCompatibility,
): CompareDeviceFilter {
  if (!device)
    return ''
  if (compatibility._tag === 'ready') {
    return compatibility.sharedDevices.includes(device)
      ? device
      : ''
  }
  if (
    compatibility._tag === 'no-shared-device'
    || compatibility._tag === 'different-site'
    || compatibility._tag === 'same-scan'
  ) {
    return ''
  }
  return device
}

export function comparePairCompatibility(input: {
  baseScanId?: string
  currentScanId?: string
  base?: CompareScanLike | null
  current?: CompareScanLike | null
}): ComparePairCompatibility {
  if (!input.currentScanId)
    return { _tag: 'missing-current' }
  if (!input.baseScanId)
    return { _tag: 'missing-base' }
  if (input.baseScanId === input.currentScanId)
    return { _tag: 'same-scan' }
  if (!input.base || !input.current)
    return { _tag: 'loading-metadata' }

  const baseOrigin = scanOrigin(input.base.site)
  const currentOrigin = scanOrigin(input.current.site)
  if (baseOrigin !== currentOrigin)
    return { _tag: 'different-site' }

  const baseDevices = orderedDevices(input.base)
  const currentDevices = orderedDevices(input.current)
  const sharedDevices = baseDevices.filter(device => currentDevices.includes(device))
  if (!sharedDevices.length)
    return { _tag: 'no-shared-device', baseDevices, currentDevices }

  return {
    _tag: 'ready',
    sharedDevices,
    baseOnlyDevices: baseDevices.filter(device => !sharedDevices.includes(device)),
    currentOnlyDevices: currentDevices.filter(device => !sharedDevices.includes(device)),
  }
}

export interface CompareScanOption extends CompareScanLike {
  scanId: ScanId
  status: Scan['status']
  startedAt: string
  completedAt: string | null
  ciBranch: string | null
  ciCommit: string | null
  summary: ScanSummary | null
}

export interface AutoBaseCandidate extends CompareScanLike {
  scanId: ScanId
  startedAt?: string | null
  status?: Scan['status']
  summary: (CompareScanLike['summary'] & { completed?: number }) | null
}

function scanDevices(scan: CompareScanLike): Device[] {
  return scan.summary?.devices?.length
    ? scan.summary.devices
    : [scan.device]
}

export function isEligibleCompareScan(scan: {
  status?: Scan['status']
  summary?: { completed?: number } | null
}): boolean {
  return scan.status === 'complete' && (scan.summary?.completed ?? 0) > 0
}

export function sortCompareScansNewestFirst<T extends { scanId: ScanId, startedAt?: string | null }>(a: T, b: T): number {
  const aTs = a.startedAt
    ? Date.parse(a.startedAt)
    : Number.NaN
  const bTs = b.startedAt
    ? Date.parse(b.startedAt)
    : Number.NaN
  const aValid = Number.isFinite(aTs)
    ? aTs
    : 0
  const bValid = Number.isFinite(bTs)
    ? bTs
    : 0
  return bValid - aValid || a.scanId.localeCompare(b.scanId)
}

export function pickFallbackBaseScan(
  current: AutoBaseCandidate,
  candidates: readonly AutoBaseCandidate[],
): ScanId | null {
  const currentTs = current.startedAt
    ? Date.parse(current.startedAt)
    : Number.NaN
  if (!Number.isFinite(currentTs))
    return null

  const currentDevices = new Set(scanDevices(current))
  const older = candidates.filter((candidate) => {
    if (candidate.scanId === current.scanId)
      return false
    if (candidate.status && !isEligibleCompareScan(candidate))
      return false
    if (!candidate.status && (candidate.summary?.completed ?? 0) <= 0)
      return false
    if (!scanDevices(candidate).some(d => currentDevices.has(d)))
      return false
    const ts = candidate.startedAt
      ? Date.parse(candidate.startedAt)
      : Number.NaN
    return Number.isFinite(ts) && ts < currentTs
  }).sort(sortCompareScansNewestFirst)

  return older[0]?.scanId ?? null
}

export function isValidAutoBaseCandidate(
  current: { scanId: ScanId, site: string, device: Device, startedAt: string, summary?: { devices?: Device[] } | null },
  candidate: { scanId: ScanId, site: string, device: Device, status: Scan['status'], startedAt: string, summary?: { completed?: number, devices?: Device[] } | null },
): boolean {
  if (candidate.scanId === current.scanId)
    return false
  if (!isEligibleCompareScan(candidate))
    return false
  const currentOrigin = scanOrigin(current.site)
  const candidateOrigin = scanOrigin(candidate.site)
  if (currentOrigin !== candidateOrigin)
    return false
  const currentTs = Date.parse(current.startedAt)
  const candidateTs = Date.parse(candidate.startedAt)
  if (!Number.isFinite(currentTs) || !Number.isFinite(candidateTs) || candidateTs >= currentTs)
    return false
  const currentDevices = new Set(scanDevices(current))
  return scanDevices(candidate).some(d => currentDevices.has(d))
}

export function mergeCompareScanOptions<T extends CompareScanOption>(
  pool: readonly T[],
  pinnedScan: T | null | undefined,
  excludeScanId?: ScanId,
): T[] {
  const items = pool.filter(s => s.scanId !== excludeScanId)
  if (pinnedScan && !items.some(s => s.scanId === pinnedScan.scanId))
    items.push(pinnedScan)
  return items.sort(sortCompareScansNewestFirst)
}

export function comparisonRouteSetNotice(summary: { addedRoutes: number, removedRoutes: number }): string | null {
  if (!summary.addedRoutes && !summary.removedRoutes)
    return null
  const added = `${summary.addedRoutes} added`
  const removed = `${summary.removedRoutes} removed`
  return `Route set changed: ${added}, ${removed}. Summary deltas use each scan's full route and device population; filter route evidence to a shared device for like-for-like review.`
}
