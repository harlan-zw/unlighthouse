import type { SortingState } from '@tanstack/vue-table'
import type { Category, CompareRouteRow, Device, PackDiff, ScanSummary } from '@unlighthouse/contracts'
import type { UnlighthouseClient } from '@unlighthouse/contracts/client'
import type { SemanticStatus } from '#layers/design-system/app/composables/semanticColors'
import type { CompareDeviceFilter } from './state'
import { formatMetricValue, formatMs } from '../../utils/format'
import { deviceLabelForScan, scoreSummaryForDevice } from '../sites/scan-pairs'

// Every CompareMetric.key is a real key of the per-route metrics object, so
// reads (`row.current?.[key]`) index it directly without a cast.
export type MetricKey = keyof CompareRouteRow['deltas'] & string

export type CompareDetailReport = Awaited<ReturnType<UnlighthouseClient['compare.detail']>>
type CompareThresholdPayload = NonNullable<Parameters<UnlighthouseClient['compare.run']>[0]['thresholds']>
type CompareThresholdKey = keyof CompareThresholdPayload

export type ThresholdPresetKey = 'strict' | 'standard' | 'relaxed'

export interface CompareMetric {
  key: MetricKey
  label: string
  score: boolean
  thresholdKey: string
  hint?: string
}

export type CompareTableCell
  = | { kind: 'added', label: string, score: string }
    | { kind: 'removed', label: string, score: string }
    | { kind: 'delta', value: string, klass: string, mutedByThreshold: boolean, isZero: boolean }

type BadgeTone = 'destructive' | 'default' | 'secondary' | 'outline'

export const SCORE_THRESHOLD_KEYS: ReadonlySet<string> = new Set([
  'performance',
  'accessibility',
  'seo',
  'best-practices',
  'agentic-browsing',
])

export const ADVANCED_TIMING_THRESHOLD_KEYS = ['fcp', 'tbt', 'ttfb', 'si'] as const

const ALL_COMPARE_THRESHOLD_KEYS: ReadonlySet<string> = new Set([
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
])

export const DIAGNOSTIC_METRIC_KEYS: ReadonlySet<MetricKey> = new Set([
  'fcp',
  'tbt',
  'ttfb',
  'si',
])

// Human-facing threshold presets: 0-100 points for category scores, ms for
// timings, unitless float for CLS.
export const THRESHOLD_PRESETS: Record<ThresholdPresetKey, Record<string, string>> = {
  strict: {
    'performance': '2',
    'accessibility': '2',
    'seo': '2',
    'best-practices': '2',
    'agentic-browsing': '2',
    'lcp': '250',
    'cls': '0.05',
    'inp': '100',
    'fcp': '',
    'tbt': '',
    'ttfb': '',
    'si': '',
  },
  standard: {
    'performance': '5',
    'accessibility': '5',
    'seo': '5',
    'best-practices': '5',
    'agentic-browsing': '5',
    'lcp': '500',
    'cls': '0.1',
    'inp': '200',
    'fcp': '',
    'tbt': '',
    'ttfb': '',
    'si': '',
  },
  relaxed: {
    'performance': '10',
    'accessibility': '10',
    'seo': '10',
    'best-practices': '10',
    'agentic-browsing': '10',
    'lcp': '1000',
    'cls': '0.25',
    'inp': '400',
    'fcp': '',
    'tbt': '',
    'ttfb': '',
    'si': '',
  },
}

export const THRESHOLD_PLACEHOLDERS = {
  'performance': '5',
  'accessibility': '5',
  'seo': '5',
  'best-practices': '5',
  'agentic-browsing': '5',
  'lcp': '500',
  'cls': '0.1',
  'inp': '200',
  'fcp': '300',
  'tbt': '200',
  'ttfb': '200',
  'si': '500',
} as const satisfies Record<string, string>

// API-scale defaults (0-1 for scores, ms for timings, unitless for CLS).
export const DEFAULT_THRESHOLDS: Record<string, number> = {
  'performance': 0.05,
  'accessibility': 0.05,
  'seo': 0.05,
  'best-practices': 0.05,
  'agentic-browsing': 0.05,
  'lcp': 500,
  'cls': 0.1,
  'inp': 200,
  'fcp': 300,
  'tbt': 200,
  'ttfb': 200,
  'si': 500,
}

export const SHORT_LABEL = {
  scorePerformance: 'Perf',
  scoreAccessibility: 'A11y',
  scoreSeo: 'SEO',
  scoreBestPractices: 'BP',
  scoreAgenticBrowsing: 'Agentic',
} as const satisfies Record<string, string>

export function shortMetricLabel(key: MetricKey, fallback: string): string {
  const labels: Partial<Record<MetricKey, string>> = SHORT_LABEL
  return labels[key] ?? fallback
}

export const CATEGORY_METRICS: CompareMetric[] = [
  {
    key: 'scorePerformance',
    label: 'Performance',
    score: true,
    thresholdKey: 'performance',
  },
  {
    key: 'scoreAccessibility',
    label: 'Accessibility',
    score: true,
    thresholdKey: 'accessibility',
  },
  {
    key: 'scoreSeo',
    label: 'SEO',
    score: true,
    thresholdKey: 'seo',
  },
  {
    key: 'scoreBestPractices',
    label: 'Best Practices',
    score: true,
    thresholdKey: 'best-practices',
  },
  {
    key: 'scoreAgenticBrowsing',
    label: 'Agentic',
    score: true,
    thresholdKey: 'agentic-browsing',
    hint: 'Agentic Browsing displays as points; thresholds use the 0-100 scale.',
  },
]

export const PERFORMANCE_METRICS: CompareMetric[] = [
  {
    key: 'lcp',
    label: 'LCP',
    score: false,
    thresholdKey: 'lcp',
    hint: 'Largest Contentful Paint: when main content renders. Good is under 2.5s.',
  },
  {
    key: 'cls',
    label: 'CLS',
    score: false,
    thresholdKey: 'cls',
    hint: 'Cumulative Layout Shift: visual stability. Good is under 0.1.',
  },
  {
    key: 'inp',
    label: 'INP',
    score: false,
    thresholdKey: 'inp',
    hint: 'Interaction to Next Paint: responsiveness. Good is under 200ms.',
  },
]

export const DIAGNOSTIC_METRICS: CompareMetric[] = [
  {
    key: 'fcp',
    label: 'FCP',
    score: false,
    thresholdKey: 'fcp',
    hint: 'First Contentful Paint: helpful for triage when LCP regresses.',
  },
  {
    key: 'tbt',
    label: 'TBT',
    score: false,
    thresholdKey: 'tbt',
    hint: 'Total Blocking Time: lab-only INP precursor.',
  },
  {
    key: 'ttfb',
    label: 'TTFB',
    score: false,
    thresholdKey: 'ttfb',
    hint: 'Time to First Byte: server response signal.',
  },
  {
    key: 'si',
    label: 'SI',
    score: false,
    thresholdKey: 'si',
    hint: 'Speed Index: visual completeness metric in Lighthouse scoring.',
  },
]

export const ALL_COMPARE_METRICS: CompareMetric[] = [
  ...CATEGORY_METRICS,
  ...PERFORMANCE_METRICS,
  ...DIAGNOSTIC_METRICS,
]

export const SORT_OPTIONS = [
  { value: 'delta-perf-desc', label: 'Perf Δ (worst first)' },
  { value: 'delta-perf-asc', label: 'Perf Δ (best first)' },
  { value: 'delta-a11y-desc', label: 'A11y Δ (worst first)' },
  { value: 'delta-a11y-asc', label: 'A11y Δ (best first)' },
  { value: 'delta-seo-desc', label: 'SEO Δ (worst first)' },
  { value: 'delta-seo-asc', label: 'SEO Δ (best first)' },
  { value: 'delta-bp-desc', label: 'BP Δ (worst first)' },
  { value: 'delta-bp-asc', label: 'BP Δ (best first)' },
  { value: 'delta-agentic-desc', label: 'Agentic Δ (worst first)' },
  { value: 'delta-agentic-asc', label: 'Agentic Δ (best first)' },
  { value: 'delta-lcp-desc', label: 'LCP Δ (slowest)' },
  { value: 'delta-lcp-asc', label: 'LCP Δ (fastest)' },
  { value: 'delta-cls-desc', label: 'CLS Δ (worst)' },
  { value: 'delta-cls-asc', label: 'CLS Δ (best)' },
  { value: 'url-asc', label: 'URL (A-Z)' },
]

const COLUMN_TO_SORT_PREFIX: Record<string, string> = {
  scorePerformance: 'delta-perf',
  scoreAccessibility: 'delta-a11y',
  scoreSeo: 'delta-seo',
  scoreBestPractices: 'delta-bp',
  scoreAgenticBrowsing: 'delta-agentic',
  lcp: 'delta-lcp',
  cls: 'delta-cls',
}

const SORT_KEY_TO_COLUMN: Record<string, { id: string, desc: boolean }> = {
  'delta-perf-desc': { id: 'scorePerformance', desc: true },
  'delta-perf-asc': { id: 'scorePerformance', desc: false },
  'delta-a11y-desc': { id: 'scoreAccessibility', desc: true },
  'delta-a11y-asc': { id: 'scoreAccessibility', desc: false },
  'delta-seo-desc': { id: 'scoreSeo', desc: true },
  'delta-seo-asc': { id: 'scoreSeo', desc: false },
  'delta-bp-desc': { id: 'scoreBestPractices', desc: true },
  'delta-bp-asc': { id: 'scoreBestPractices', desc: false },
  'delta-agentic-desc': { id: 'scoreAgenticBrowsing', desc: true },
  'delta-agentic-asc': { id: 'scoreAgenticBrowsing', desc: false },
  'delta-lcp-desc': { id: 'lcp', desc: true },
  'delta-lcp-asc': { id: 'lcp', desc: false },
  'delta-cls-desc': { id: 'cls', desc: true },
  'delta-cls-asc': { id: 'cls', desc: false },
  'url-asc': { id: 'path', desc: false },
}

export function resolveCompareSortKey(currentSort: string, columnId: string): string {
  if (columnId === 'path') {
    return currentSort === 'url-asc'
      ? 'delta-perf-desc'
      : 'url-asc'
  }
  const prefix = COLUMN_TO_SORT_PREFIX[columnId]
  if (!prefix)
    return currentSort
  const descKey = `${prefix}-desc`
  const ascKey = `${prefix}-asc`
  return currentSort === descKey
    ? ascKey
    : descKey
}

export function columnSortingState(sortKey: string): SortingState {
  const entry = SORT_KEY_TO_COLUMN[sortKey]
  return entry
    ? [entry]
    : []
}

function isCompareThresholdKey(key: string): key is CompareThresholdKey {
  return ALL_COMPARE_THRESHOLD_KEYS.has(key)
}

export function thresholdPayload(thresholds: Record<string, string>): CompareThresholdPayload | undefined {
  const out: CompareThresholdPayload = {}
  for (const [key, raw] of Object.entries(thresholds)) {
    if (!isCompareThresholdKey(key))
      continue
    const trimmed = raw.trim()
    if (!trimmed)
      continue
    const parsed = Number.parseFloat(trimmed)
    if (!Number.isFinite(parsed) || parsed < 0)
      continue
    out[key] = SCORE_THRESHOLD_KEYS.has(key)
      ? parsed / 100
      : parsed
  }
  return Object.keys(out).length
    ? out
    : undefined
}

export function effectiveThreshold(thresholds: Record<string, string>, key: string): number | null {
  const userValue = thresholds[key]
  if (userValue && userValue.trim() !== '') {
    const parsed = Number.parseFloat(userValue)
    if (Number.isFinite(parsed) && parsed >= 0) {
      return SCORE_THRESHOLD_KEYS.has(key)
        ? parsed / 100
        : parsed
    }
  }
  return DEFAULT_THRESHOLDS[key] ?? null
}

export function scorePoints(score: number | null | undefined): number | null {
  if (score == null || !Number.isFinite(score))
    return null
  return Math.round(score * 100)
}

export function consistentScoreDeltaPoints(
  base: number | null | undefined,
  current: number | null | undefined,
  rawDelta?: number | null,
): number | null {
  const basePts = scorePoints(base)
  const currentPts = scorePoints(current)
  if (basePts != null && currentPts != null)
    return currentPts - basePts
  if (rawDelta == null || !Number.isFinite(rawDelta))
    return null
  return Math.round(rawDelta * 100)
}

export function formatScorePointsDelta(deltaPts: number | null | undefined): string {
  if (deltaPts == null)
    return '—'
  if (deltaPts === 0)
    return '0'
  return deltaPts > 0
    ? `+${deltaPts}`
    : String(deltaPts)
}

export function formatMetricDelta(
  delta: number | null | undefined,
  isScore: boolean,
  metric?: string,
  base?: number | null,
  current?: number | null,
): string {
  if (isScore)
    return formatScorePointsDelta(consistentScoreDeltaPoints(base, current, delta))
  if (delta == null || !Number.isFinite(delta))
    return '—'
  if (metric === 'cls') {
    const rounded = Number(delta.toFixed(3))
    if (rounded === 0)
      return '0'
    return rounded > 0
      ? `+${rounded.toFixed(3)}`
      : rounded.toFixed(3)
  }
  const ms = Math.round(delta)
  if (ms === 0)
    return '0'
  if (Math.abs(ms) >= 1000) {
    const seconds = (ms / 1000).toFixed(1)
    return ms > 0
      ? `+${seconds}s`
      : `${seconds}s`
  }
  return ms > 0
    ? `+${ms}ms`
    : `${ms}ms`
}

export function fmtCwvP75(metric: string, value: number | null): string {
  if (value == null)
    return '—'
  if (metric === 'cls')
    return formatMetricValue(value, '')
  if (metric === 'lcp' || metric === 'inp' || metric === 'fcp' || metric === 'ttfb')
    return formatMs(value)
  return String(Math.round(value))
}

export function cwvVerdictColor(verdict: string | null): string {
  if (verdict === 'needs-improvement' || verdict === 'needsImprovement')
    return 'text-warning'
  if (verdict === 'poor')
    return 'text-error'
  if (verdict === 'good')
    return 'text-default'
  return 'text-muted'
}

export function statusBadge(status: string): BadgeTone {
  if (status === 'regressed')
    return 'destructive'
  if (status === 'improved')
    return 'default'
  if (status === 'added')
    return 'secondary'
  return 'outline'
}

export function compareStatusSemantic(status: string): SemanticStatus {
  if (status === 'regressed')
    return 'error'
  if (status === 'improved')
    return 'success'
  if (status === 'added')
    return 'info'
  if (status === 'removed')
    return 'warning'
  return 'neutral'
}

export function deltaClass(value: number | null | undefined, isScore: boolean): string {
  if (value == null || value === 0)
    return 'text-muted'
  if (isScore) {
    return value > 0
      ? 'text-success'
      : 'text-error'
  }
  return value < 0
    ? 'text-success'
    : 'text-error'
}

export function createComparePresentation(deps: {
  thresholds: Record<string, string>
  fmtMetric: (value: number | null | undefined, isScore: boolean, metric?: string) => string
}) {
  function deltaClassWithThreshold(
    value: number | null | undefined,
    isScore: boolean,
    thresholdKey: string,
  ): { klass: string, mutedByThreshold: boolean } {
    if (value == null || value === 0)
      return { klass: 'text-muted', mutedByThreshold: false }
    const threshold = effectiveThreshold(deps.thresholds, thresholdKey)
    if (threshold != null && Math.abs(value) <= threshold + 1e-9)
      return { klass: 'text-muted', mutedByThreshold: true }
    return {
      klass: deltaClass(value, isScore),
      mutedByThreshold: false,
    }
  }

  function rowScoreCell(row: CompareRouteRow, key: MetricKey, thresholdKey: string): CompareTableCell {
    if (row.status === 'added') {
      const pts = scorePoints(row.current?.[key])
      const score = pts != null
        ? String(pts)
        : '—'
      return {
        kind: 'added',
        score,
        label: pts != null
          ? `New ${score}`
          : 'New',
      }
    }
    if (row.status === 'removed') {
      const pts = scorePoints(row.base?.[key])
      const score = pts != null
        ? String(pts)
        : '—'
      return {
        kind: 'removed',
        score,
        label: pts != null
          ? `Was ${score}`
          : 'Was',
      }
    }
    const baseVal = row.base?.[key]
    const currentVal = row.current?.[key]
    const pts = consistentScoreDeltaPoints(baseVal, currentVal, row.deltas?.[key])
    if (pts == null) {
      return {
        kind: 'delta',
        value: '—',
        klass: 'text-muted',
        mutedByThreshold: false,
        isZero: false,
      }
    }
    if (pts === 0) {
      return {
        kind: 'delta',
        value: '0',
        klass: 'text-muted',
        mutedByThreshold: false,
        isZero: true,
      }
    }
    const rawDelta = row.deltas?.[key] ?? (pts / 100)
    const { klass, mutedByThreshold } = deltaClassWithThreshold(rawDelta, true, thresholdKey)
    return {
      kind: 'delta',
      value: formatScorePointsDelta(pts),
      klass,
      mutedByThreshold,
      isZero: false,
    }
  }

  function rowMetricDeltaCell(row: CompareRouteRow, key: MetricKey, thresholdKey: string): CompareTableCell {
    if (row.status === 'added') {
      const val = deps.fmtMetric(row.current?.[key], false, key)
      return {
        kind: 'added',
        score: val,
        label: val !== '—'
          ? `New ${val}`
          : 'New',
      }
    }
    if (row.status === 'removed') {
      const val = deps.fmtMetric(row.base?.[key], false, key)
      return {
        kind: 'removed',
        score: val,
        label: val !== '—'
          ? `Was ${val}`
          : 'Was',
      }
    }
    const delta = row.deltas?.[key]
    if (delta == null) {
      return {
        kind: 'delta',
        value: '—',
        klass: 'text-muted',
        mutedByThreshold: false,
        isZero: false,
      }
    }
    const formatted = formatMetricDelta(delta, false, key)
    if (formatted === '0') {
      return {
        kind: 'delta',
        value: '0',
        klass: 'text-muted',
        mutedByThreshold: false,
        isZero: true,
      }
    }
    const { klass, mutedByThreshold } = deltaClassWithThreshold(delta, false, thresholdKey)
    return {
      kind: 'delta',
      value: formatted,
      klass,
      mutedByThreshold,
      isZero: false,
    }
  }

  return {
    deltaClassWithThreshold,
    rowScoreCell,
    rowMetricDeltaCell,
  }
}

export interface TriggeredMetricsResult {
  regressedKeys: Set<MetricKey>
  improvedKeys: Set<MetricKey>
  diagnosticTriggered: boolean
  summaryText: string | null
}

function joinEnglishList(items: string[]): string {
  if (items.length <= 1)
    return items[0] ?? ''
  if (items.length === 2)
    return `${items[0]} and ${items[1]}`
  return `${items.slice(0, -1).join(', ')}, and ${items[items.length - 1]}`
}

export function describeTriggeredMetrics(
  row: CompareRouteRow | null | undefined,
  thresholds: Record<string, string>,
): TriggeredMetricsResult {
  const regressedKeys = new Set<MetricKey>()
  const improvedKeys = new Set<MetricKey>()
  if (!row || row.status === 'added' || row.status === 'removed') {
    return {
      regressedKeys,
      improvedKeys,
      diagnosticTriggered: false,
      summaryText: null,
    }
  }

  const regressedLabels: string[] = []
  const improvedLabels: string[] = []

  for (const metric of ALL_COMPARE_METRICS) {
    const rawDelta = row.deltas?.[metric.key]
    if (rawDelta == null)
      continue
    if (metric.score) {
      const pts = consistentScoreDeltaPoints(row.base?.[metric.key], row.current?.[metric.key], rawDelta)
      if (pts == null || pts === 0)
        continue
    }
    const threshold = effectiveThreshold(thresholds, metric.thresholdKey) ?? (metric.score ? 0.01 : 50)
    const isRegressed = metric.score
      ? -rawDelta > threshold + 1e-9
      : rawDelta > threshold + 1e-9
    const isImproved = metric.score
      ? rawDelta > threshold + 1e-9
      : -rawDelta > threshold + 1e-9

    if (isRegressed) {
      regressedKeys.add(metric.key)
      const deltaStr = formatMetricDelta(
        rawDelta,
        metric.score,
        metric.key,
        row.base?.[metric.key],
        row.current?.[metric.key],
      )
      regressedLabels.push(`${metric.label} (${deltaStr})`)
    }
    else if (isImproved) {
      improvedKeys.add(metric.key)
      const deltaStr = formatMetricDelta(
        rawDelta,
        metric.score,
        metric.key,
        row.base?.[metric.key],
        row.current?.[metric.key],
      )
      improvedLabels.push(`${metric.label} (${deltaStr})`)
    }
  }

  const hasDiagnosticRegression = Array.from(regressedKeys).some(key => DIAGNOSTIC_METRIC_KEYS.has(key))
  const hasDiagnosticImprovement = Array.from(improvedKeys).some(key => DIAGNOSTIC_METRIC_KEYS.has(key))
  const diagnosticTriggered = hasDiagnosticRegression
    || (row.status === 'improved' && hasDiagnosticImprovement)

  let summaryText: string | null = null
  if (regressedLabels.length)
    summaryText = `Regressed on ${joinEnglishList(regressedLabels)}`
  else if (row.status === 'improved' && improvedLabels.length)
    summaryText = `Improved on ${joinEnglishList(improvedLabels)}`

  return {
    regressedKeys,
    improvedKeys,
    diagnosticTriggered,
    summaryText,
  }
}

export interface CompareScanSummaryLike {
  startedAt: string
  ciBranch: string | null
  device: Device
  summary: ScanSummary | null
}

export interface FormattedScanOptionParts {
  timestamp: string
  routeCountLabel: string
  scoreLabel: string
  branch: string | null
  device: Device | 'both'
  label: string
}

export function formatCompareScanOption(
  scan: CompareScanSummaryLike,
  fmtTimestamp: (iso: string, style?: 'long' | 'short') => string,
): FormattedScanOptionParts {
  const timestamp = fmtTimestamp(scan.startedAt, 'short')
  const routes = scan.summary?.completed ?? scan.summary?.routes ?? 0
  const routeCountLabel = `${routes} ${routes === 1
    ? 'route'
    : 'routes'}`
  const pts = scorePoints(scan.summary?.scoreAverage)
  const scoreLabel = pts != null
    ? String(pts)
    : '—'
  const branch = scan.ciBranch || null
  const device = deviceLabelForScan(scan)
  const parts = [timestamp, scoreLabel, routeCountLabel]
  if (branch)
    parts.push(branch)
  parts.push(device)
  return {
    timestamp,
    routeCountLabel,
    scoreLabel,
    branch,
    device,
    label: parts.join(' · '),
  }
}

export interface ResolvedSummaryStats {
  avgScoreDelta: number | null
  categoryDeltas: Array<{
    category: string
    label: string
    base: number | null
    current: number | null
    delta: number | null
  }>
}

export interface ScanMetaSummarySource {
  device: Device
  summary: ScanSummary | null
}

export function resolveSummaryStats(
  report: CompareDetailReport,
  baseMeta: ScanMetaSummarySource | null | undefined,
  currentMeta: ScanMetaSummarySource | null | undefined,
  activeDevice: CompareDeviceFilter,
): ResolvedSummaryStats {
  const reportDevice = (report as { device?: Device }).device
  if (!activeDevice || reportDevice === activeDevice) {
    return {
      avgScoreDelta: report.summary.avgScoreDelta,
      categoryDeltas: report.summary.categoryDeltas,
    }
  }

  const baseDeviceSummary = baseMeta
    ? scoreSummaryForDevice(baseMeta as Parameters<typeof scoreSummaryForDevice>[0], activeDevice)
    : null
  const currentDeviceSummary = currentMeta
    ? scoreSummaryForDevice(currentMeta as Parameters<typeof scoreSummaryForDevice>[0], activeDevice)
    : null

  if (!baseDeviceSummary || !currentDeviceSummary) {
    return {
      avgScoreDelta: report.summary.avgScoreDelta,
      categoryDeltas: report.summary.categoryDeltas,
    }
  }

  const baseAvg = baseDeviceSummary?.scoreAverage ?? null
  const currentAvg = currentDeviceSummary?.scoreAverage ?? null
  const avgScoreDelta = baseAvg != null && currentAvg != null
    ? currentAvg - baseAvg
    : report.summary.avgScoreDelta

  const categoryDeltas = report.summary.categoryDeltas.map((cd) => {
    const cat = cd.category as Category
    const baseVal = baseDeviceSummary?.scoresByCategory?.[cat] ?? null
    const currentVal = currentDeviceSummary?.scoresByCategory?.[cat] ?? null
    const delta = baseVal != null && currentVal != null
      ? currentVal - baseVal
      : null
    return {
      ...cd,
      base: baseVal,
      current: currentVal,
      delta,
    }
  })

  return {
    avgScoreDelta,
    categoryDeltas,
  }
}

export interface FormattedCheckDelta {
  baseText: string
  currentText: string
  deltaText: string | null
  klass: string
  hasData: boolean
}

export function formatCheckDelta(
  base: number | null | undefined,
  current: number | null | undefined,
  formatVal: (val: number) => string = val => String(val),
  treatMissingAsZero = false,
): FormattedCheckDelta {
  const resolvedBase = base ?? (treatMissingAsZero && current != null
    ? 0
    : null)
  const resolvedCurrent = current ?? (treatMissingAsZero && base != null
    ? 0
    : null)
  if (resolvedBase == null && resolvedCurrent == null) {
    return {
      baseText: '—',
      currentText: '—',
      deltaText: null,
      klass: 'text-dimmed',
      hasData: false,
    }
  }
  if (treatMissingAsZero && resolvedBase === 0 && resolvedCurrent === 0) {
    return {
      baseText: '0',
      currentText: '0',
      deltaText: null,
      klass: 'text-dimmed',
      hasData: false,
    }
  }
  const baseText = resolvedBase != null
    ? formatVal(resolvedBase)
    : '—'
  const currentText = resolvedCurrent != null
    ? formatVal(resolvedCurrent)
    : '—'
  if (resolvedBase == null || resolvedCurrent == null) {
    return {
      baseText,
      currentText,
      deltaText: null,
      klass: 'text-muted',
      hasData: true,
    }
  }
  const diff = resolvedCurrent - resolvedBase
  if (diff === 0) {
    return {
      baseText,
      currentText,
      deltaText: '0',
      klass: 'text-muted',
      hasData: true,
    }
  }
  const sign = diff > 0
    ? '+'
    : '-'
  const absText = formatVal(Math.abs(diff))
  return {
    baseText,
    currentText,
    deltaText: `${sign}${absText}`,
    klass: diff > 0
      ? 'text-error'
      : 'text-success',
    hasData: true,
  }
}

export function compareRowKey(row: { url: string, device: string }): string {
  return `${row.url}|${row.device}`
}

export function filterSummaryCategoryDeltas<T extends { base: number | null, current: number | null }>(rows: readonly T[]): T[] {
  return rows.filter(row => row.base != null || row.current != null)
}

export function filterComparableCwvP75Rows<T extends { baseP75: number | null, currentP75: number | null }>(rows: readonly T[]): T[] {
  const populated = rows.filter(row => row.baseP75 != null || row.currentP75 != null)
  return populated.some(row => row.baseP75 != null && row.currentP75 != null)
    ? populated
    : []
}

const CHECK_DISPLAY_LABELS: Record<string, string> = {
  'cwv': 'Performance metrics',
  'insights': 'Insights',
  'images': 'Images',
  'js-bundle': 'JS Bundle',
  'a11y-quick-wins': 'Accessibility',
  'seo-basics': 'SEO',
  'best-practices': 'Best Practices',
  'crux': 'CrUX',
  'agentic-browsing': 'Agentic Browsing',
  'nuxt': 'Nuxt',
}

export function formatCheckDisplayName(packName: string): string {
  return CHECK_DISPLAY_LABELS[packName] ?? packName.replace(/-/g, ' ')
}

export function hasRealCheckDelta(delta: FormattedCheckDelta): boolean {
  return delta.hasData && delta.deltaText !== null && delta.deltaText !== '0'
}

export interface CheckChangeRow<TPack extends PackDiff = PackDiff> {
  pack: TPack
  label: string
  findings: FormattedCheckDelta
  critical: FormattedCheckDelta
  wasted: FormattedCheckDelta
}

export function buildCheckChangeRows<TPack extends PackDiff>(
  packDiffs: readonly TPack[],
  fmtBytes: (bytes: number | null | undefined) => string,
): Array<CheckChangeRow<TPack>> {
  const rows: Array<CheckChangeRow<TPack>> = []
  for (const pack of packDiffs) {
    if (pack.packName === 'cwv' || pack.packName === 'overview' || !pack.hasChanges)
      continue
    if (!pack.baseSummary || !pack.currentSummary)
      continue
    const findings = formatCheckDelta(pack.baseSummary.findings, pack.currentSummary.findings)
    const critical = formatCheckDelta(pack.baseSummary.critical, pack.currentSummary.critical, val => String(val), true)
    const wasted = formatCheckDelta(pack.baseSummary.totalBytesSavable, pack.currentSummary.totalBytesSavable, val => fmtBytes(val), true)
    if (!hasRealCheckDelta(findings) && !hasRealCheckDelta(critical) && !hasRealCheckDelta(wasted))
      continue
    rows.push({
      pack,
      label: formatCheckDisplayName(pack.packName),
      findings,
      critical,
      wasted,
    })
  }
  return rows
}
