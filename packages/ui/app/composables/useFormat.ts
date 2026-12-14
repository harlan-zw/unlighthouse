import { DISPLAY_LOCALE } from '../../layers/design-system/app/composables/formatting'
import { formatMetricValue, formatMs } from '../utils/format'

// Formatting helpers — single source of truth across the dashboard.
//
// Hoist Intl.* formatters to module scope and pin to DISPLAY_LOCALE (from
// layers/design-system/app/composables/formatting.ts) so table cells never
// allocate formatters per render or drift across locales.
const percentFormat = new Intl.NumberFormat(DISPLAY_LOCALE, { maximumFractionDigits: 1 })
const dateOnlyFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE)
const timestampShortFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, { dateStyle: 'short', timeStyle: 'short' })
const timestampLongFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, { dateStyle: 'short', timeStyle: 'medium' })
const clockTimeFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})
const clockTimeFractionalFormat = new Intl.DateTimeFormat(DISPLAY_LOCALE, {
  hour12: false,
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  fractionalSecondDigits: 3,
})

export function createFormatters() {
  // Lighthouse score (0..1) → integer percentage. Null when the audit
  // couldn't produce a score (notApplicable / manual / error path).
  function fmtScore(v: number | null | undefined): string {
    if (v == null)
      return '—'
    return String(Math.round(v * 100))
  }

  // Millisecond metric. Switches to seconds at 1000ms so e.g. LCP
  // reads "2.4s" rather than "2400ms" in tables. Pure rule lives in
  // ~/utils/format so the .ts feature tables share it without the composable.
  function fmtMs(v: number | null | undefined): string {
    return formatMs(v)
  }

  // Delta of a score (-1..1) or a ms metric. `isScore` switches
  // between percentage-point and ms/s rendering. Sign is always
  // included so the cell shows direction at a glance.
  function fmtDelta(v: number | null | undefined, isScore: boolean, metric?: string): string {
    if (v == null)
      return '—'
    if (isScore) {
      const n = (v * 100).toFixed(1)
      return v > 0
        ? `+${n}`
        : n
    }
    if (metric === 'cls') {
      const n = v.toFixed(3)
      return v > 0
        ? `+${n}`
        : n
    }
    if (Math.abs(v) >= 1000) {
      return `${v > 0
        ? '+'
        : ''}${(v / 1000).toFixed(1)}s`
    }
    return `${v > 0
      ? '+'
      : ''}${Math.round(v)}ms`
  }

  // Picks between score and ms format based on metric kind. Used by
  // the per-route detail tables that mix categories + CWV.
  function fmtMetric(v: number | null | undefined, isScore: boolean, metric?: string): string {
    if (isScore)
      return fmtScore(v)
    return formatMetricValue(v, metric === 'cls'
      ? ''
      : 'ms')
  }

  // Byte sizes used by pack reports (wasted bytes) and the asset
  // tables. KB/MB cutoffs match the convention browsers and devtools
  // use; B as the base for sub-1KB so we don't render "0KB" for
  // genuinely small responses.
  function fmtBytes(v: number | null | undefined): string {
    if (v == null)
      return '—'
    if (v >= 1024 * 1024)
      return `${(v / (1024 * 1024)).toFixed(1)}MB`
    if (v >= 1024)
      return `${(v / 1024).toFixed(1)}KB`
    return `${Math.round(v)}B`
  }

  function fmtPercent(v: number | null | undefined): string {
    if (v == null)
      return '—'
    return `${percentFormat.format(v)}%`
  }

  // Human-readable relative time. Used by live-scan views that need sub-minute
  // seconds granularity; static tables use DS <UiRelativeTime>. Falls back to
  // absolute date for >24h so we don't render meaningless "8327h ago".
  function fmtRelTime(iso: string | number | null | undefined): string {
    if (iso == null)
      return '—'
    const ms = typeof iso === 'number'
      ? iso
      : Date.parse(iso)
    if (Number.isNaN(ms))
      return '—'
    const diff = Date.now() - ms
    if (diff < 0)
      return 'just now'
    const sec = Math.round(diff / 1000)
    if (sec < 60)
      return `${sec}s ago`
    const m = Math.floor(sec / 60)
    if (m < 60)
      return `${m}m ago`
    const h = Math.floor(m / 60)
    if (h < 24)
      return `${h}h ago`
    return dateOnlyFormat.format(ms)
  }

  // Long-form duration for scan progress / ETA. 12345ms → "12s",
  // 90000ms → "1m 30s", 3700000ms → "1h 1m".
  function fmtDuration(ms: number | null | undefined): string {
    if (ms == null || ms < 0)
      return '—'
    if (ms < 60_000)
      return `${Math.round(ms / 1000)}s`
    const m = Math.floor(ms / 60_000)
    const s = Math.round((ms % 60_000) / 1000)
    if (m < 60) {
      return s
        ? `${m}m ${s}s`
        : `${m}m`
    }
    const h = Math.floor(m / 60)
    return `${h}h ${m % 60}m`
  }

  // Absolute timestamp for headers and tooltips. Default ('long') includes
  // seconds; 'short' strips seconds for compact rows.
  function fmtTimestamp(iso: string | number | null | undefined, style: 'long' | 'short' = 'long'): string {
    if (iso == null)
      return '—'
    const d = new Date(iso)
    if (Number.isNaN(d.getTime()))
      return '—'
    return style === 'short'
      ? timestampShortFormat.format(d)
      : timestampLongFormat.format(d)
  }

  function fmtClockTime(value: string | number | null | undefined, fractional = false): string {
    if (value == null)
      return '—'
    const d = new Date(value)
    if (Number.isNaN(d.getTime()))
      return '—'
    return fractional
      ? clockTimeFractionalFormat.format(d)
      : clockTimeFormat.format(d)
  }

  return {
    fmtScore,
    fmtMs,
    fmtDelta,
    fmtMetric,
    fmtBytes,
    fmtPercent,
    fmtRelTime,
    fmtDuration,
    fmtTimestamp,
    fmtClockTime,
  }
}
