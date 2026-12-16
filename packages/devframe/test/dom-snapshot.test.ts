import type { AuditorReport } from '@unlighthouse/contracts/ports'
import { describe, expect, it } from 'vitest'
import { fitToDomSnapshot, vitalsToMetrics } from '../extension/dom-snapshot'

function report(): AuditorReport {
  return {
    lighthouseVersion: '13.7.0',
    requestedUrl: 'https://example.com/',
    finalUrl: 'https://example.com/',
    categories: {
      accessibility: {
        score: 0.5,
        auditRefs: [
          { id: 'image-alt', weight: 10 },
          { id: 'target-size', weight: 10 },
          { id: 'aria-allowed-role', weight: 3 },
        ],
      },
      performance: {
        score: null,
        auditRefs: [
          { id: 'document-latency-insight', weight: 0 },
        ],
      },
    },
    audits: {
      'image-alt': { id: 'image-alt', score: 1, scoreDisplayMode: 'binary' },
      'target-size': { id: 'target-size', score: 0, scoreDisplayMode: 'binary' },
      'aria-allowed-role': { id: 'aria-allowed-role', score: null, scoreDisplayMode: 'notApplicable' },
      'document-latency-insight': { id: 'document-latency-insight', score: 0, scoreDisplayMode: 'binary' },
    },
  }
}

describe('fitting a report to a DOM snapshot', () => {
  it('drops audits that need a network trace or layout, and rescores the category without them', () => {
    const fitted = fitToDomSnapshot(report())

    expect(Object.keys(fitted.audits)).toEqual(['image-alt', 'aria-allowed-role'])
    expect(fitted.categories.accessibility?.score).toBe(1)
    expect(fitted.categories.accessibility?.auditRefs?.map(ref => ref.id)).toEqual(['image-alt', 'aria-allowed-role'])
  })

  it('keeps an unscored category unscored', () => {
    expect(fitToDomSnapshot(report()).categories.performance?.score).toBeNull()
  })
})

describe('page measurements', () => {
  it('bands each metric by its Web Vitals thresholds and skips missing ones', () => {
    expect(vitalsToMetrics({
      ttfb: 2000,
      fcp: null,
      lcp: 2500,
      cls: 0.1,
    }).map(m => [m.id, m.score])).toEqual([
      ['lcp', 1],
      ['cls', 1],
      ['ttfb', 0],
    ])
  })
})
