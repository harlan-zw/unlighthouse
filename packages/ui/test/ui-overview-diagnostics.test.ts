import { describe, expect, it } from 'vitest'
import { isTopIssuesUnavailable, overviewDistributionRows, overviewRoutePath } from '../app/features/scan/overview-diagnostics'

describe('overview diagnostics', () => {
  it('keeps a zero-entry scan at zero without invalid percentages', () => {
    expect(overviewDistributionRows(0, { passing: 0, needsWork: 0, poor: 0 })).toEqual([])
  })

  it('counts unavailable scores separately instead of treating them as poor scores', () => {
    expect(overviewDistributionRows(4, { passing: 1, needsWork: 1, poor: 0 })).toEqual([
      { band: 'passing', count: 1, pct: 25 },
      { band: 'needsWork', count: 1, pct: 25 },
      { band: 'unscored', count: 2, pct: 50 },
    ])
  })

  it('preserves encoded audited paths, search parameters and SPA hashes', () => {
    expect(overviewRoutePath('https://example.com/app?lang=fr#/docs/a%20b')).toBe('/app#/docs/a%20b?lang=fr')
    expect(overviewRoutePath('https://example.com/search?q=%E2%9C%93#heading')).toBe('/search?q=%E2%9C%93')
  })

  it('marks topIssues unavailable when all check packs have no data or topIssues is omitted', () => {
    expect(isTopIssuesUnavailable(undefined, 'pending')).toBe(false)
    expect(isTopIssuesUnavailable({
      packs: [
        {
          name: 'cwv',
          status: 'clean',
          issueCount: 0,
          criticalCount: 0,
        },
      ],
    }, 'success')).toBe(true)
    expect(isTopIssuesUnavailable({
      packs: [
        {
          name: 'overview',
          status: 'clean',
          issueCount: 0,
          criticalCount: 0,
        },
        {
          name: 'cwv',
          status: 'no-data',
          issueCount: 0,
          criticalCount: 0,
        },
      ],
      topIssues: [],
    }, 'success')).toBe(true)
    expect(isTopIssuesUnavailable({
      packs: [
        {
          name: 'cwv',
          status: 'clean',
          issueCount: 0,
          criticalCount: 0,
        },
      ],
      topIssues: [],
    }, 'success')).toBe(false)
  })
})
