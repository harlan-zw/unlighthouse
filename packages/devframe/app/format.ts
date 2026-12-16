import type { MetricId } from '../src/shared/protocol'

export type Band = 'good' | 'average' | 'poor'

/** Lighthouse bands: 90 and up passes, 50 to 89 needs work, below 50 is poor. */
export function band(score: number | null | undefined): Band | null {
  if (score == null)
    return null
  return score >= 0.9
    ? 'good'
    : score >= 0.5
      ? 'average'
      : 'poor'
}

export const BAND_WORDS: Record<Band, string> = { good: 'passing', average: 'needs work', poor: 'poor' }

export function score100(score: number | null): string {
  return score == null
    ? '–'
    : String(Math.round(score * 100))
}

export const METRIC_NAMES: Record<MetricId, { short: string, name: string }> = {
  lcp: { short: 'LCP', name: 'Largest Contentful Paint' },
  cls: { short: 'CLS', name: 'Cumulative Layout Shift' },
  tbt: { short: 'TBT', name: 'Total Blocking Time' },
  fcp: { short: 'FCP', name: 'First Contentful Paint' },
  si: { short: 'SI', name: 'Speed Index' },
  ttfb: { short: 'TTFB', name: 'Time to First Byte' },
}

const number = new Intl.NumberFormat('en', { maximumFractionDigits: 1 })
const shift = new Intl.NumberFormat('en', { maximumFractionDigits: 3 })

/** Returns the number and its unit apart, so the panel can set the unit smaller. */
export function metricParts(id: MetricId, value: number | null): { value: string, unit: string } {
  if (value == null)
    return { value: '–', unit: '' }
  if (id === 'cls') {
    return {
      value: shift.format(value),
      unit: '',
    }
  }
  if (value >= 1000) {
    return {
      value: number.format(value / 1000),
      unit: 's',
    }
  }
  return {
    value: String(Math.round(value)),
    unit: 'ms',
  }
}

export function savingsLabel(metric: string, value: number): string {
  if (metric === 'CLS')
    return `CLS −${shift.format(value)}`
  const parts = metricParts('lcp', value)
  return `${metric} −${parts.value} ${parts.unit}`
}

export function durationLabel(ms: number): string {
  return ms >= 1000
    ? `${number.format(ms / 1000)} s`
    : `${Math.round(ms)} ms`
}

export function clockTime(iso: string): string {
  const date = new Date(iso)
  return Number.isNaN(date.getTime())
    ? iso
    : date.toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' })
}

/** Splits Lighthouse text on backticks, so code renders as code. */
export function codeSegments(text: string): { text: string, code: boolean }[] {
  return text.split('`').map((part, index) => ({ text: part, code: index % 2 === 1 })).filter(part => part.text)
}
