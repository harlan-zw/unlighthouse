export type PositionTier = 'top3' | 'page1' | 'page2' | 'deep' | 'unavailable'
export type PositionMetricSource = 'gsc' | 'bing' | 'dataforseo'
export type PositionRingTone = 'monochrome' | 'position-hue' | 'emerald-top3'
export type CtrHealthStatus = 'underperforming' | 'overperforming' | 'normal' | 'unavailable'

export const POSITION_CTR_IMPRESSION_FLOOR = 100
export const POSITION_SIGNIFICANT_DROP_PLACES = 3

/**
 * Standard organic Google CTR reference curve by position (1..10).
 * Always presented as a reference curve, never claimed as observed Site CTR.
 */
const GOOGLE_REFERENCE_CTR: Record<number, number> = {
  1: 0.285,
  2: 0.165,
  3: 0.105,
  4: 0.072,
  5: 0.052,
  6: 0.04,
  7: 0.032,
  8: 0.026,
  9: 0.021,
  10: 0.017,
}

export function parsePosition(value?: number | string | null): number | null {
  if (value == null)
    return null
  if (typeof value === 'string' && value.trim() === '')
    return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed > 0
    ? parsed
    : null
}

export function parseCtr(value?: number | string | null, impressions?: number): number | null {
  if (impressions != null && impressions <= 0)
    return null
  if (value == null)
    return null
  if (typeof value === 'string' && value.trim() === '')
    return null
  const parsed = Number(value)
  return Number.isFinite(parsed) && parsed >= 0
    ? parsed
    : null
}

/**
 * Inclusive rank tiers aligned across Position rings, Position Tiers charts,
 * and SERP rankings:
 * - top3:  <= 3.0
 * - page1: <= 10.0 (fixes the 9.6 rounded-to-10 green vs 10.0 amber mismatch)
 * - page2: <= 20.0
 * - deep:  > 20.0
 */
export function resolvePositionTier(position: number | null): PositionTier {
  if (position == null || !Number.isFinite(position) || position <= 0)
    return 'unavailable'
  if (position <= 3.0)
    return 'top3'
  if (position <= 10.0)
    return 'page1'
  if (position <= 20.0)
    return 'page2'
  return 'deep'
}

export function positionTierLabel(tier: PositionTier): string {
  switch (tier) {
    case 'top3': return 'Top 3'
    case 'page1': return 'Page 1'
    case 'page2': return 'Page 2'
    case 'deep': return '20+'
    default: return 'Unavailable'
  }
}

/**
 * Continuous position-to-arc fill ratio (0..1) for the 14px Position ring:
 * - pos 1.0  -> 1.00 (full ring)
 * - pos 10.0 -> 0.50 (exact half-ring = page-1 fold)
 * - pos 20.0 -> 0.24 (page-2 boundary)
 * - pos 40+  -> 0.10 (floor so deep ranks stay visible)
 */
export function positionRingFill(position: number | null): number {
  if (position == null || !Number.isFinite(position) || position <= 0)
    return 0
  if (position <= 1.05)
    return 1
  if (position <= 10)
    return Number((1 - ((position - 1) / 9) * 0.5).toFixed(4))
  if (position <= 20)
    return Number((0.5 - ((position - 10) / 10) * 0.26).toFixed(4))
  return Number(Math.max(0.1, 0.24 - ((position - 20) / 30) * 0.14).toFixed(4))
}

export function formatPositionValue(
  position: number | null,
  opts?: { source?: PositionMetricSource, prefix?: boolean },
): string {
  if (position == null || !Number.isFinite(position) || position <= 0)
    return '—'
  const isSingleSerp = opts?.source === 'dataforseo'
  const num = isSingleSerp
    ? String(Math.round(position))
    : position.toFixed(1)
  const usePrefix = opts?.prefix ?? isSingleSerp
  return usePrefix
    ? `#${num}`
    : num
}

export function formatCtrValue(
  ctr: number | null,
  opts?: { impressions?: number, decimals?: 1 | 2 },
): string {
  const parsed = parseCtr(ctr, opts?.impressions)
  if (parsed == null)
    return '—'
  const decimals = opts?.decimals ?? 1
  return `${(parsed * 100).toFixed(decimals)}%`
}

export function isSignificantPositionDrop(
  current: number | null,
  previous?: number | null,
  impressions?: number,
): boolean {
  if (current == null || previous == null || !Number.isFinite(current) || !Number.isFinite(previous))
    return false
  if (impressions != null && impressions < POSITION_CTR_IMPRESSION_FLOOR)
    return false
  return current - previous >= POSITION_SIGNIFICANT_DROP_PLACES
}

export function expectedCtrForPosition(position: number | null): number | null {
  if (position == null || !Number.isFinite(position) || position < 1)
    return null
  if (position <= 10) {
    const low = Math.floor(position)
    const high = Math.min(10, Math.ceil(position))
    const t = position - low
    const cLow = GOOGLE_REFERENCE_CTR[low] ?? 0.017
    const cHigh = GOOGLE_REFERENCE_CTR[high] ?? 0.017
    return Number((cLow + (cHigh - cLow) * t).toFixed(4))
  }
  if (position <= 20)
    return Number(Math.max(0.004, 0.015 - (position - 10) * 0.0011).toFixed(4))
  return 0.003
}

export interface CtrHealthResult {
  status: CtrHealthStatus
  expected: number | null
  gapPoints: number | null
  missedClicks: number
}

export function evaluateCtrHealth(opts: {
  ctr: number | null
  position?: number | null
  impressions?: number
  source?: PositionMetricSource
  expectedCtr?: number | null
}): CtrHealthResult {
  const source = opts.source ?? 'gsc'
  const parsedCtr = parseCtr(opts.ctr, opts.impressions)
  const parsedPos = parsePosition(opts.position)

  // Never misapply Google's fixed organic curve to Bing or DataForSEO unless an explicit curve is passed.
  const expected = opts.expectedCtr !== undefined
    ? opts.expectedCtr
    : source === 'gsc'
      ? expectedCtrForPosition(parsedPos)
      : null

  if (parsedCtr == null || expected == null) {
    return {
      status: 'unavailable',
      expected,
      gapPoints: null,
      missedClicks: 0,
    }
  }

  if (opts.impressions != null && opts.impressions < POSITION_CTR_IMPRESSION_FLOOR) {
    return {
      status: 'unavailable',
      expected,
      gapPoints: null,
      missedClicks: 0,
    }
  }

  const gapPoints = Number(((parsedCtr - expected) * 100).toFixed(2))
  const ratio = expected > 0
    ? parsedCtr / expected
    : 1
  const missedClicks = gapPoints < 0 && opts.impressions != null
    ? Math.round((expected - parsedCtr) * opts.impressions)
    : 0

  if (ratio <= 0.55 && Math.abs(gapPoints) >= 1.5) {
    return {
      status: 'underperforming',
      expected,
      gapPoints,
      missedClicks,
    }
  }
  if (ratio >= 1.45 && Math.abs(gapPoints) >= 1.5) {
    return {
      status: 'overperforming',
      expected,
      gapPoints,
      missedClicks: 0,
    }
  }
  return {
    status: 'normal',
    expected,
    gapPoints,
    missedClicks,
  }
}
