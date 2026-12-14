import type { ComputedRef, MaybeRef, Ref } from 'vue'
import { computed, isRef } from 'vue'
import { percentChange } from '../utils/number'
import { semanticColors } from './semanticColors'

// `Intl.*` constructors are expensive; hoist to module scope so per-cell
// formatters across large tables reuse one instance instead of allocating
// a new one on every call.
// The app is English-only, so pin display formatting to one locale. Letting
// Node and the browser choose independently produced different compact suffixes
// (`1.2K` during SSR, `1.2k` in Chrome) and guaranteed hydration mismatches.
// Every display formatter in the layer reads this constant. A bare
// `toLocaleString()` or `Intl.*(undefined)` is lint-banned in the layer, because
// it reads the runtime locale and the server and the browser disagree.
export const DISPLAY_LOCALE = 'en-US'
const compactNumberFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { notation: 'compact', maximumFractionDigits: 1 })
// `narrowSymbol` keeps the "$" glyph (prices are USD) while still localising
// grouping/decimal separators, rather than degrading to the "USD" code in
// locales that disambiguate the dollar sign (e.g. en-AU).
const compactUsdFormat = new Intl.NumberFormat(DISPLAY_LOCALE, {
  style: 'currency',
  currency: 'USD',
  currencyDisplay: 'narrowSymbol',
  notation: 'compact',
  maximumFractionDigits: 1,
})
const usdFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol' })
const relativeTimeFormatNarrow = new Intl.RelativeTimeFormat(DISPLAY_LOCALE, { numeric: 'auto', style: 'narrow' })
const relativeTimeFormatLong = new Intl.RelativeTimeFormat(DISPLAY_LOCALE, { numeric: 'auto', style: 'long' })
const signedPercentFormat = new Intl.NumberFormat(DISPLAY_LOCALE, {
  style: 'percent',
  signDisplay: 'exceptZero',
  minimumFractionDigits: 1,
  maximumFractionDigits: 1,
})
const ctrPercentFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { style: 'percent', minimumFractionDigits: 1, maximumFractionDigits: 1 })
const positionFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { minimumFractionDigits: 1, maximumFractionDigits: 1 })
const groupedNumberFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 3 })

/** A plain grouped number (`12,345.6`): the default chart and table formatter. */
export function formatGroupedNumber(n: number): string {
  return groupedNumberFormat.format(n)
}

/**
 * Pure trend percentage between two values.
 * For metrics where lower is better (e.g. position), pass `invert: true`.
 * Returns 0 when prev is 0/null/undefined to avoid Infinity.
 */
export function calcTrendPercent(current: number, prev: number, invert = false): number {
  const pct = percentChange(current, prev)
  return (invert
    ? -pct
    : pct) || 0
}

const lowerBoundFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { notation: 'compact', maximumFractionDigits: 1, roundingMode: 'floor' })

/**
 * A count that is a floor, such as a total that leaves out a Site it could not
 * read: "≥ 1.1K". It rounds down, so the label never claims more than was
 * counted (1,151 is "≥ 1.1K", never "≥ 1.2K").
 */
export function formatLowerBound(count: number): string {
  return `≥ ${lowerBoundFormat.format(count)}`
}

/**
 * A missing value (`null`, `undefined`, `''`, or anything that is not a finite
 * number) reads as a dash. `Number(null)` is 0 and `Number(undefined)` is NaN,
 * so coercing first printed "0" or "NaN" for a value that was never measured.
 */
export function useProHumanFriendlyNumber(number: Ref<string | number | null | undefined>, decimals?: number): ComputedRef<string>
export function useProHumanFriendlyNumber(number: string | number | null | undefined, decimals?: number): string
export function useProHumanFriendlyNumber(number: MaybeRef<string | number | null | undefined>, decimals?: number) {
  const format = (raw: string | number | null | undefined) => {
    if (raw == null || (typeof raw === 'string' && raw.trim() === ''))
      return '—'
    const n = Number(raw)
    if (!Number.isFinite(n))
      return '—'
    // Intl holds the digit count. Rounding through `toFixed` dropped a trailing
    // zero, so one column printed `20` beside `6.2`, and the compact format cut
    // a second decimal.
    if (typeof decimals !== 'undefined') {
      return new Intl.NumberFormat(DISPLAY_LOCALE, {
        notation: 'compact',
        minimumFractionDigits: decimals,
        maximumFractionDigits: decimals,
      }).format(n)
    }
    return compactNumberFormat.format(n)
  }
  if (isRef(number))
    return computed(() => format(number.value))
  return format(number)
}

export const useHumanFriendlyNumber = useProHumanFriendlyNumber

/**
 * A timestamp as a Date. A raw `number` may be unix SECONDS (our
 * `mode:'timestamp'` columns) or unix MILLISECONDS (the raw-`integer` audit
 * columns: billingEvents, adminEvents, loginEvents, runtimeErrors; ADR-0082).
 * Magnitude decides: seconds for any plausible date are < 1e11, ms are >= 1e12.
 * Every component that takes a numeric timestamp reads it through here, so the
 * label and the relative text always name the same instant.
 */
export function toTimestampDate(timestamp: number | string | Date): Date {
  if (typeof timestamp === 'number') {
    return new Date(timestamp < 1e11
      ? timestamp * 1000
      : timestamp)
  }
  return new Date(timestamp)
}

/**
 * Relative distance from now, signed. `narrow` ("in 3d", "5m ago") is the
 * default for dense cells; `long` ("in 3 days") reads as a sentence where the
 * value stands alone, such as a scheduled send.
 */
export function formatTimeAgo(timestamp: number | string | Date | null | undefined, style: 'narrow' | 'long' = 'narrow') {
  if (!timestamp)
    return null
  const relativeTimeFormat = style === 'long'
    ? relativeTimeFormatLong
    : relativeTimeFormatNarrow
  const date = toTimestampDate(timestamp)
  // Result is relative to the current time, so it differs between SSR and
  // client render — callers showing this in initial HTML should wrap it in
  // <ClientOnly> to avoid a hydration mismatch.
  // Signed distance, so a FUTURE date reads forward ("in 6 days"). It used to
  // subtract one way only, so every future date fell through `minutes < 1` and
  // rendered as "just now" — a 7-day invitation expiry announced itself as
  // already expiring.
  const diff = Date.now() - date.getTime()
  const ahead = diff < 0
  const distance = Math.abs(diff)
  const minutes = Math.floor(distance / 60000)
  const hours = Math.floor(distance / 3600000)
  const days = Math.floor(distance / 86400000)
  const signed = (n: number) => ahead
    ? n
    : -n
  if (minutes < 1)
    return 'just now'
  if (minutes < 60)
    return relativeTimeFormat.format(signed(minutes), 'minute')
  if (hours < 24)
    return relativeTimeFormat.format(signed(hours), 'hour')
  if (days < 30)
    return relativeTimeFormat.format(signed(days), 'day')
  const months = Math.floor(days / 30)
  if (months < 12)
    return relativeTimeFormat.format(signed(months), 'month')
  // `days / 30` reaches 12 at day 360 while `days / 365` is still 0, so days
  // 360 to 364 printed "this yr.". Past the month range it is at least a year.
  return relativeTimeFormat.format(signed(Math.max(1, Math.floor(days / 365))), 'year')
}

export function formatNumber(n: number | null | undefined): string {
  if (n == null)
    return '—'
  return compactNumberFormat.format(n)
}

export function formatCurrency(n: number | null | undefined): string {
  if (n == null)
    return '—'
  return compactUsdFormat.format(n)
}

// `n` is a percentage-point value (e.g. 5 → "+5.0%"), so divide before the
// percent formatter (which multiplies by 100).
export function formatPercent(n: number): string {
  return signedPercentFormat.format(n / 100)
}

export function formatCurrencyFromCents(cents: number | null | undefined): string {
  if (cents == null)
    return '—'
  return usdFormat.format(cents / 100)
}

// GSC metric formatter (replaces duplicated fmtMetric across SC pages)
export function fmtGscMetric(val: number, metric: string): string {
  if (metric === 'ctr')
    return ctrPercentFormat.format(val)
  if (metric === 'position')
    return positionFormat.format(val)
  return formatNumber(val)
}

// Color utilities
export function getDifficultyInfo(kd: number | null): { label: string, color: string, bg: string, description: string } {
  if (kd === null) {
    return {
      label: '—',
      color: 'text-muted',
      bg: 'bg-accented',
      description: 'No difficulty data',
    }
  }
  if (kd <= 20) {
    return {
      label: 'Easy',
      color: 'text-success',
      bg: 'bg-success/15',
      description: 'Low competition, great opportunity',
    }
  }
  if (kd <= 40) {
    return {
      label: 'Low',
      color: 'text-success',
      bg: 'bg-success/15',
      description: 'Achievable with quality content',
    }
  }
  if (kd <= 60) {
    return {
      label: 'Medium',
      color: 'text-warning',
      bg: 'bg-warning/15',
      description: 'Needs strong content + backlinks',
    }
  }
  if (kd <= 80) {
    return {
      label: 'Hard',
      color: 'text-warning',
      bg: 'bg-warning/15',
      description: 'Requires niche authority',
    }
  }
  return {
    label: 'Very hard',
    color: 'text-error',
    bg: 'bg-error/15',
    description: 'Dominated by major sites',
  }
}

export function getDomainRankColor(rank: number | null | undefined): string {
  if (!rank)
    return 'text-muted'
  if (rank >= 70)
    return 'text-success'
  if (rank >= 40)
    return 'text-warning'
  return 'text-error'
}

export function trendColor(change: number | null): string {
  if (!change)
    return semanticColors.neutral.color
  return change > 0
    ? semanticColors.success.color
    : semanticColors.error.color
}

// URL/path helpers
export function getPath(url: string): string {
  if (!url?.startsWith('http'))
    return url || '/'
  return new URL(url).pathname || '/'
}

export function getSitemapName(path: string): string {
  try {
    return new URL(path).pathname || path
  }
  catch {
    return path
  }
}

// --- Reporting-day buckets (GSC/analytics daily rows keyed "YYYY-MM-DD") ---
// These are calendar-day LABELS owned by the data source (GSC buckets in Pacific
// Time), not instants. We never shift them into the viewer's timezone — doing so
// is the off-by-one-day bug. Parse in a fixed UTC frame so the round-trip is
// identity, and ALWAYS format with `timeZone: 'UTC'` so the label never drifts.
// See ADR-0082. The `Z`/UTC here is a neutral frame for an opaque label, not a
// claim that the data is UTC.
const reportingDayFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, { month: 'short', day: 'numeric', timeZone: 'UTC' })

/** Parse a "YYYY-MM-DD" reporting-day label into a stable, viewer-independent Date. */
export function parseReportingDay(iso: string): Date {
  return new Date(`${iso}T00:00:00Z`)
}

/**
 * Format a "YYYY-MM-DD" reporting-day label. Defaults to "Jun 24"; pass `opts` for
 * other shapes — `timeZone: 'UTC'` is forced so the label can't drift per viewer.
 */
export function formatReportingDay(iso: string | null | undefined, opts?: Intl.DateTimeFormatOptions): string {
  if (!iso)
    return '—'
  if (opts)
    return new Intl.DateTimeFormat(DISPLAY_LOCALE, { ...opts, timeZone: 'UTC' }).format(parseReportingDay(iso))
  return reportingDayFormat.format(parseReportingDay(iso))
}
