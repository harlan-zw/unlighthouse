import type { CwvMetric } from '../../utils/scoring'
import { bandFromBounds, PERFORMANCE_THRESHOLDS } from '../../utils/scoring'

// Percentile + summary stats for a metric across a scan's routes. Mirrors the
// linear-interpolation percentile the cwv pack uses (PageSpeed/CrUX convention)
// so the dashboard's p75 matches the backend's.

function percentile(sortedAsc: number[], p: number): number | null {
  if (!sortedAsc.length)
    return null
  const pos = (sortedAsc.length - 1) * p
  const lo = Math.floor(pos)
  const hi = Math.ceil(pos)
  const a = sortedAsc[lo]
  const b = sortedAsc[hi]
  if (a == null || b == null)
    return null
  return lo === hi
    ? a
    : a + (b - a) * (pos - lo)
}

export interface MetricStats {
  count: number
  min: number
  max: number
  avg: number
  median: number
  p75: number
  p95: number
  /** Sorted ascending — handy for histograms. */
  sorted: number[]
}

export function metricStats(values: Array<number | null | undefined>): MetricStats | null {
  const nums = values.filter((v): v is number => typeof v === 'number').sort((a, b) => a - b)
  if (!nums.length)
    return null
  const min = nums[0]
  const max = nums.at(-1)
  const median = percentile(nums, 0.5)
  const p75 = percentile(nums, 0.75)
  const p95 = percentile(nums, 0.95)
  if (min === undefined || max === undefined || median === null || p75 === null || p95 === null)
    return null
  const sum = nums.reduce((a, b) => a + b, 0)
  return {
    count: nums.length,
    min,
    max,
    avg: sum / nums.length,
    median,
    p75,
    p95,
    sorted: nums,
  }
}

export interface MetricDistributionCounts {
  good: number
  average: number
  poor: number
}

export function metricDistributionCounts(
  values: Array<number | null | undefined>,
  thresholds: readonly [number, number],
): MetricDistributionCounts {
  const counts = { good: 0, average: 0, poor: 0 }
  for (const v of values) {
    const band = bandFromBounds(v ?? null, thresholds[0], thresholds[1])
    if (band)
      counts[band]++
  }
  return counts
}

export interface MetricSummaryDefinition {
  key: CwvMetric
  shortLabel: string
  label: string
  unit: 'ms' | ''
  thresholds: readonly [number, number]
}

export const METRIC_SUMMARY_DEFS: readonly MetricSummaryDefinition[] = [
  {
    key: 'lcp',
    shortLabel: 'LCP',
    label: 'Largest Contentful Paint',
    unit: 'ms',
    thresholds: PERFORMANCE_THRESHOLDS.lcp,
  },
  {
    key: 'cls',
    shortLabel: 'CLS',
    label: 'Cumulative Layout Shift',
    unit: '',
    thresholds: PERFORMANCE_THRESHOLDS.cls,
  },
  {
    key: 'tbt',
    shortLabel: 'TBT',
    label: 'Total Blocking Time',
    unit: 'ms',
    thresholds: PERFORMANCE_THRESHOLDS.tbt,
  },
  {
    key: 'inp',
    shortLabel: 'INP',
    label: 'Interaction to Next Paint',
    unit: 'ms',
    thresholds: PERFORMANCE_THRESHOLDS.inp,
  },
  {
    key: 'fcp',
    shortLabel: 'FCP',
    label: 'First Contentful Paint',
    unit: 'ms',
    thresholds: PERFORMANCE_THRESHOLDS.fcp,
  },
  {
    key: 'si',
    shortLabel: 'SI',
    label: 'Speed Index',
    unit: 'ms',
    thresholds: PERFORMANCE_THRESHOLDS.si,
  },
  {
    key: 'ttfb',
    shortLabel: 'TTFB',
    label: 'Time to First Byte',
    unit: 'ms',
    thresholds: PERFORMANCE_THRESHOLDS.ttfb,
  },
]

export interface MetricSummaryRow extends MetricSummaryDefinition {
  stats: MetricStats | null
  counts: MetricDistributionCounts
}

export function buildMetricSummaryRows(
  rows: ReadonlyArray<Partial<Record<CwvMetric, number | null | undefined>>>,
): MetricSummaryRow[] {
  return METRIC_SUMMARY_DEFS.map((def) => {
    const values = rows.map(r => r[def.key])
    return {
      ...def,
      stats: metricStats(values),
      counts: metricDistributionCounts(values, def.thresholds),
    }
  })
}
