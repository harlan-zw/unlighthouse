import { describe, expect, it } from 'vitest'
import { buildMetricSummaryRows } from '../app/features/scan/metric-stats'

describe('route metrics summary table stats', () => {
  it('computes p75, median, p95, min, max, and threshold distributions for all 7 metrics', () => {
    const rows = buildMetricSummaryRows([
      {
        lcp: 1200,
        cls: 0.02,
        tbt: 80,
        inp: 100,
        fcp: 900,
        si: 1500,
        ttfb: 200,
      },
      {
        lcp: 2800,
        cls: 0.15,
        tbt: 350,
        inp: 250,
        fcp: 2000,
        si: 3600,
        ttfb: 900,
      },
      {
        lcp: 4600,
        cls: 0.3,
        tbt: 700,
        inp: 600,
        fcp: 3500,
        si: 6000,
        ttfb: 2000,
      },
    ])

    expect(rows.map(r => r.key)).toEqual([
      'lcp',
      'cls',
      'tbt',
      'inp',
      'fcp',
      'si',
      'ttfb',
    ])
    const lcp = rows[0]!
    expect(lcp.counts).toEqual({ good: 1, average: 1, poor: 1 })
    expect(lcp.stats).toMatchObject({
      count: 3,
      min: 1200,
      max: 4600,
      median: 2800,
      p75: 3700,
    })
  })

  it('returns null stats and zero counts when metrics are absent', () => {
    const rows = buildMetricSummaryRows([
      { lcp: null },
    ])
    expect(rows[0]?.stats).toBeNull()
    expect(rows[0]?.counts).toEqual({ good: 0, average: 0, poor: 0 })
  })
})
