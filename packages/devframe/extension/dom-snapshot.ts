// Fits a riplh report to what a captured DOM can prove. The extension has the
// rendered page but no network trace, response headers, or layout geometry,
// so audits that need those would report guesses. Lighthouse's own snapshot
// mode skips them too.

import type { AuditorReport } from '@unlighthouse/contracts/ports'
import type { Metric } from '../src/shared/protocol'
import type { PageVitals } from './capture'

/** Audits that need data a DOM capture does not have. */
export const DOM_SNAPSHOT_UNSUPPORTED = new Set([
  // Response headers, redirects, and compression.
  'document-latency-insight',
  'redirects',
  'uses-text-compression',
  'cache-insight',
  'uses-long-cache-ttl',
  // A network trace.
  'network-dependency-tree-insight',
  'critical-request-chains',
  'modern-http-insight',
  'uses-http2',
  'total-byte-weight',
  'third-parties-insight',
  'third-party-summary',
  'bootup-time',
  'mainthread-work-breakdown',
  'font-display-insight',
  'image-delivery-insight',
  // The LCP element and layout shifts, which only a trace identifies.
  'lcp-lazy-loaded',
  'prioritize-lcp-image',
  'largest-contentful-paint-element',
  'lcp-discovery-insight',
  'lcp-phases-insight',
  'layout-shifts',
  'cls-culprits-insight',
  // Rendered geometry.
  'target-size',
])

const UNSCORED_MODES = new Set([
  'informative',
  'manual',
  'notApplicable',
  'error',
])

/**
 * Removes the unsupported audits and recomputes each category score the way
 * Lighthouse does: the weighted mean of the scored audits that remain.
 */
export function fitToDomSnapshot(report: AuditorReport): AuditorReport {
  const audits = Object.fromEntries(Object.entries(report.audits).filter(([id]) => !DOM_SNAPSHOT_UNSUPPORTED.has(id)))
  const categories = Object.fromEntries(Object.entries(report.categories).map(([id, category]) => {
    if (!category)
      return [id, category]
    const auditRefs = (category.auditRefs ?? []).filter(ref => !DOM_SNAPSHOT_UNSUPPORTED.has(ref.id))
    let weighted = 0
    let weights = 0
    for (const ref of auditRefs) {
      const audit = audits[ref.id]
      if (!audit || !ref.weight || typeof audit.score !== 'number' || UNSCORED_MODES.has(audit.scoreDisplayMode ?? ''))
        continue
      weighted += audit.score * ref.weight
      weights += ref.weight
    }
    // A category with no scored audits left keeps Lighthouse's null, such as performance in snapshot mode.
    const score = category.score === null || weights === 0
      ? null
      : Math.round((weighted / weights) * 100) / 100
    return [
      id,
      { ...category, auditRefs, score },
    ]
  }))
  return { ...report, audits, categories }
}

/** Web Vitals thresholds: good at or below the first, poor above the second. */
const THRESHOLDS: Record<Metric['id'], [number, number]> = {
  ttfb: [800, 1800],
  fcp: [1800, 3000],
  lcp: [2500, 4000],
  cls: [0.1, 0.25],
  tbt: [200, 600],
  si: [3400, 5800],
}

/** Turns the page's own measurements into the panel's metrics, scored by Web Vitals bands. */
export function vitalsToMetrics(vitals: PageVitals): Metric[] {
  const metrics: Metric[] = []
  for (const id of ['lcp', 'cls', 'fcp', 'ttfb'] as const) {
    const value = vitals[id]
    if (value == null)
      continue
    const [good, poor] = THRESHOLDS[id]
    metrics.push({
      id,
      value,
      displayValue: null,
      score: value <= good
        ? 1
        : value <= poor
          ? 0.5
          : 0,
    })
  }
  return metrics
}
