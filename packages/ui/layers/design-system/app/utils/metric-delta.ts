import { DISPLAY_LOCALE } from '../composables/formatting'
import { percentChange } from './number'

/**
 * What a metric measures decides the unit its Delta speaks: a count moves in
 * percent, a rate in percentage points, a rank in positions, and an amount
 * (a timing or a layout shift) in its own unit.
 */
export type MetricDeltaKind = 'count' | 'rate' | 'rank' | 'amount'

/** The unit an amount prints after its number: `ms`, or none for a ratio such as CLS. */
export type MetricDeltaUnit = 'ms' | null

/**
 * One comparison of a metric against the previous period, in the metric's own
 * unit. A percent, points or positions value is signed so positive is better:
 * a rank that falls from 8 to 4 is +4 positions. An amount keeps the metric's
 * own sign, so +120 ms is slower, and `lowerIsBetter` says which way is good.
 * `significant` is false for a move inside the noise band, so it never takes
 * colour.
 */
export type MetricDelta
  = | { _tag: 'none' }
    | { _tag: 'new' }
    | { _tag: 'percent' | 'points' | 'positions', value: number, significant: boolean }
    | { _tag: 'amount', value: number, unit: MetricDeltaUnit, lowerIsBetter: boolean, significant: boolean }

interface MetricDeltaValues {
  /** `null` when the period has no value, such as a rank with no impressions. */
  current: number | null
  previous: number | null
}

export type MetricDeltaInput = MetricDeltaValues & (
  | {
    kind: 'count' | 'rate' | 'rank'
    /** The volume behind the move. Defaults to the larger of the two values. */
    volume?: number
    /** Below this volume a move is noise. Default 0. */
    floor?: number
  }
  | {
    kind: 'amount'
    unit: MetricDeltaUnit
    lowerIsBetter: boolean
    /** The smallest move that is a direction, in the metric's unit. */
    noise: number
  })

const round = (n: number, digits: number) => Math.round(n * 10 ** digits) / 10 ** digits || 0

/**
 * Resolve one metric's Delta. A rate is a fraction (0.05 is 5%), so a move
 * from 50% to 66.7% is +16.7 points. A rank below 1 is not a rank, so it has
 * no comparison. A count from zero is `new`: it has no percent. A count whose
 * previous value sits under `floor` states its absolute change, neutral: 1 to
 * 4 clicks is "+3", never "+300%".
 */
export function resolveMetricDelta(input: MetricDeltaInput): MetricDelta {
  const { current, previous } = input
  if (current == null || previous == null || !Number.isFinite(current) || !Number.isFinite(previous))
    return { _tag: 'none' }
  if (input.kind === 'amount') {
    // Milliseconds round to whole numbers; a ratio such as CLS to 2 decimals.
    const value = round(current - previous, input.unit === 'ms'
      ? 0
      : 2)
    // Compare in thousandths, so a CLS move of exactly the noise floor counts.
    const significant = value !== 0 && Math.round(Math.abs(value) * 1000) >= Math.round(input.noise * 1000)
    return {
      _tag: 'amount',
      value,
      unit: input.unit,
      lowerIsBetter: input.lowerIsBetter,
      significant,
    }
  }
  const { kind, volume, floor = 0 } = input
  const loud = (value: number, base: number) => value !== 0 && (volume ?? base) >= floor
  if (kind === 'rank') {
    if (current < 1 || previous < 1)
      return { _tag: 'none' }
    const value = round(previous - current, 1)
    return {
      _tag: 'positions',
      value,
      significant: loud(value, Number.POSITIVE_INFINITY),
    }
  }
  if (kind === 'rate') {
    const value = round((current - previous) * 100, 2)
    return {
      _tag: 'points',
      value,
      significant: loud(value, Number.POSITIVE_INFINITY),
    }
  }
  if (previous === 0 && current > 0)
    return { _tag: 'new' }
  if (floor > 0 && Math.abs(previous) < floor) {
    return {
      _tag: 'amount',
      value: round(current - previous, 0),
      unit: null,
      lowerIsBetter: false,
      significant: false,
    }
  }
  const value = percentChange(current, previous)
  return {
    _tag: 'percent',
    value,
    significant: loud(value, Math.max(Math.abs(current), Math.abs(previous))),
  }
}

export interface MetricDeltaText {
  /** The short form beside a value: "-17%", "+0.06 points", "up 2.3", "+64 ms", "new". */
  label: string
  /** The full sentence for a tooltip and an accessible name. */
  title: string
}

const POINTS = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 2 })
// The same digits `UiTrend` draws: a whole percent bare, else one decimal. A
// card's "-15%" and a row's label for that move must never read "-15.0%".
const PERCENT = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 1 })
const AMOUNT = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 2 })

/**
 * The words for a Delta, or `null` when there is nothing to say: no comparison
 * or no move. The position strings are COPY.md's "Position change" asset.
 */
export function metricDeltaText(delta: MetricDelta, since = 'the previous period'): MetricDeltaText | null {
  if (delta._tag === 'none')
    return null
  if (delta._tag === 'new')
    return { label: 'new', title: 'Zero in the previous period' }
  if (delta.value === 0)
    return null
  const up = delta.value > 0
  const abs = Math.abs(delta.value)
  if (delta._tag === 'positions') {
    const positions = abs.toFixed(1)
    return { label: `${up ? 'up' : 'down'} ${positions}`, title: `${up ? 'Up' : 'Down'} ${positions} positions from ${since}` }
  }
  if (delta._tag === 'amount') {
    const amount = `${AMOUNT.format(abs)}${delta.unit
      ? ` ${delta.unit}`
      : ''}`
    return { label: `${up ? '+' : '-'}${amount}`, title: `${up ? 'Up' : 'Down'} ${amount} from ${since}` }
  }
  if (delta._tag === 'points') {
    const points = POINTS.format(abs)
    return { label: `${up ? '+' : '-'}${points} points`, title: `${up ? 'Up' : 'Down'} ${points} percentage points from ${since}` }
  }
  const percent = `${PERCENT.format(abs)}%`
  return { label: `${up ? '+' : '-'}${percent}`, title: `${up ? 'Up' : 'Down'} ${percent} from ${since}` }
}

/** The comparison a row of Deltas speaks to. */
export interface DeltaComparisonCaption {
  /** The one caption under a metric strip: "vs previous 28 days". */
  label: string
  /** The end of each Delta's sentence: "Down 17% from the previous 28 days". */
  since: string
}

/**
 * Name the period a row of Deltas compares against. COPY.md, "Search Console
 * comparison caption". `days` is the length of the displayed range, so a
 * zoomed range names its own length. No comparison has no caption.
 */
export function deltaComparisonCaption(compareMode: 'previous' | 'year' | 'none', days: number): DeltaComparisonCaption | null {
  if (compareMode === 'none' || !(days > 0))
    return null
  if (compareMode === 'year')
    return { label: 'vs same dates last year', since: 'the same dates last year' }
  const span = days === 1
    ? 'day'
    : `${days} days`
  return { label: `vs previous ${span}`, since: `the previous ${span}` }
}
