import type { Scan } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import { findActiveHistoryScan, isActiveScanStatus, resolveRootLanding } from '../app/features/sites/landing'

function makeScan(overrides: Partial<Scan> = {}): Scan {
  return {
    scanId: 'scan-1',
    siteId: null,
    site: 'https://example.com/',
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt: '2026-10-01T00:00:00.000Z',
    completedAt: '2026-10-01T00:01:00.000Z',
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 5,
      completed: 5,
      failed: 0,
      scoreAverage: 0.9,
      scoresByCategory: { performance: 0.9 },
      durationMs: 10_000,
    },
    ...overrides,
  }
}

describe('root auto-landing resolution', () => {
  it('stays on / when ?all=1 is requested', () => {
    expect(resolveRootLanding({
      showAll: true,
      isStatic: false,
      sites: [
        { url: 'https://example.com/' },
      ],
      scans: [
        makeScan(),
      ],
    })).toBeNull()
  })

  it('sends brand-new live installs with zero sites and zero scans to /onboarding', () => {
    expect(resolveRootLanding({
      showAll: false,
      isStatic: false,
      sites: [],
      scans: [],
    })).toBe('/onboarding')
  })

  it('keeps static reports with zero sites and zero scans on /', () => {
    expect(resolveRootLanding({
      showAll: false,
      isStatic: true,
      sites: [],
      scans: [],
    })).toBeNull()
  })

  it('lands on an active scan before falling back to single-site history', () => {
    expect(isActiveScanStatus('starting')).toBe(true)
    expect(isActiveScanStatus('discovering')).toBe(true)
    expect(isActiveScanStatus('scanning')).toBe(true)
    expect(isActiveScanStatus('auditing')).toBe(true)
    expect(isActiveScanStatus('complete')).toBe(false)

    const active = findActiveHistoryScan([
      makeScan({ scanId: 'older-done', status: 'complete', startedAt: '2026-10-01T00:00:00.000Z' }),
      makeScan({
        scanId: 'live-1',
        status: 'discovering',
        site: 'http://localhost:3000/',
        startedAt: '2026-10-02T00:00:00.000Z',
      }),
    ])
    expect(active).toEqual({ scanId: 'live-1', site: 'http://localhost:3000/' })

    expect(resolveRootLanding({
      showAll: false,
      isStatic: false,
      sites: [
        { url: 'https://example.com/' },
        { url: 'https://other.test/' },
      ],
      scans: [],
      activeScan: active,
    })).toBe('/sites/localhost%3A3000/scans/live-1')
  })

  it('auto-lands single merged origin on its latest completed scan, including static mode', () => {
    const failedNewer = makeScan({
      scanId: 'failed-newer',
      status: 'error',
      startedAt: '2026-10-03T00:00:00.000Z',
      summary: null,
    })
    const completedOlder = makeScan({
      scanId: 'completed-older',
      status: 'complete',
      startedAt: '2026-10-02T00:00:00.000Z',
    })

    expect(resolveRootLanding({
      showAll: false,
      isStatic: true,
      sites: [
        { url: 'https://example.com' },
      ],
      scans: [failedNewer, completedOlder],
    })).toBe('/sites/example.com/scans/completed-older')
  })

  it('falls back to latest non-completed scan or site page when single origin has no completed scan', () => {
    const cancelledScan = makeScan({
      scanId: 'cancelled-1',
      status: 'cancelled',
      summary: null,
    })

    expect(resolveRootLanding({
      showAll: false,
      isStatic: false,
      sites: [],
      scans: [cancelledScan],
    })).toBe('/sites/example.com/scans/cancelled-1')

    expect(resolveRootLanding({
      showAll: false,
      isStatic: false,
      sites: [
        { url: 'https://example.com/' },
      ],
      scans: [],
    })).toBe('/sites/example.com')
  })

  it('stays on / when multiple distinct origins exist across sites and history', () => {
    expect(resolveRootLanding({
      showAll: false,
      isStatic: false,
      sites: [
        { url: 'https://example.com/' },
      ],
      scans: [
        makeScan({ site: 'https://staging.example.com/' }),
      ],
    })).toBeNull()
  })
})
