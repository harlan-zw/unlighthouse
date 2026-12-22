import { describe, expect, it } from 'vitest'
import { hasMeaningfulTrend, observedPoints, performanceTrendSeries } from '../app/features/sites/trend-presentation'

describe('trend presentation', () => {
  it('keeps lab and field observations in separate series with gaps', () => {
    const series = performanceTrendSeries('LCP', [
      { t: 1, v: 1000, source: 'lab' },
      { t: 2, v: 2000, source: 'field' },
      { t: 3, v: 1500, source: 'lab' },
    ])
    expect(series.map(s => [s.label, s.points])).toEqual([
      [
        'LCP · Lighthouse lab results',
        [
          { t: 1, v: 1000 },
          { t: 2, v: null },
          { t: 3, v: 1500 },
        ],
      ],
      [
        'LCP · Field measurements',
        [
          { t: 1, v: null },
          { t: 2, v: 2000 },
          { t: 3, v: null },
        ],
      ],
    ])
  })
  it('leaves an unknown source out of the label', () => {
    expect(performanceTrendSeries('LCP', [
      { t: 1, v: 900, source: 'unavailable' },
    ]).map(s => s.label)).toEqual(['LCP'])
  })

  it('orders measured points and drops gaps instead of drawing them as zero', () => {
    expect(observedPoints([
      { t: 3, v: 44 },
      { t: 1, v: 63 },
      { t: 2, v: null },
    ])).toEqual([
      { t: 1, v: 63, delta: null },
      { t: 3, v: 44, delta: -19 },
    ])
    expect(observedPoints([])).toEqual([])
  })

  it('requires two distinct dated observations', () => {
    expect(hasMeaningfulTrend([
      { t: 1, v: 90 },
    ])).toBe(false)
    expect(hasMeaningfulTrend([
      { t: 1, v: 90 },
      { t: 1, v: 95 },
    ])).toBe(false)
    expect(hasMeaningfulTrend([
      { t: 1, v: null },
      { t: 2, v: 95 },
    ])).toBe(false)
    expect(hasMeaningfulTrend([
      { t: 1, v: 90 },
      { t: 2, v: 95 },
    ])).toBe(true)
  })
})
