import type { Scan } from '@unlighthouse/contracts'
import type { Site } from '../app/features/sites/registry'
import { describe, expect, it } from 'vitest'
import {
  buildSidebarSites,
  filterSidebarSites,
  formatSidebarRunTime,
  isSiteExpanded,
} from '../app/features/navigation/sidebar-tree'

function makeSite(overrides: Partial<Site> & { id: string, url: string }): Site {
  return {
    name: overrides.name ?? '',
    group: overrides.group ?? null,
    createdAt: overrides.createdAt ?? '2026-10-01T00:00:00.000Z',
    ...overrides,
  }
}

function makeScan(overrides: Partial<Scan> & { scanId: string, site: string }): Scan {
  return {
    siteId: null,
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt: '2026-10-01T00:00:00.000Z',
    completedAt: '2026-10-01T00:01:00.000Z',
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 10,
      completed: 10,
      failed: 0,
      scoreAverage: 0.92,
      scoresByCategory: { performance: 0.92 },
      durationMs: 30_000,
      devices: ['mobile'],
    },
    ...overrides,
  }
}

describe('sidebar tree model', () => {
  it('merges registered sites and unregistered origins cleanly', () => {
    const sites = [
      makeSite({ id: 's1', name: 'Marketing', url: 'https://example.com/' }),
      makeSite({ id: 's2', name: 'Local App', url: 'http://localhost:3000' }),
    ]
    const scans = [
      makeScan({
        scanId: 'scan-1',
        site: 'https://example.com/pricing',
        startedAt: '2026-10-02T10:00:00.000Z',
        summary: {
          routes: 5,
          completed: 5,
          failed: 0,
          scoreAverage: 0.85,
          scoresByCategory: {},
          durationMs: 1000,
          devices: ['mobile'],
        },
      }),
      makeScan({
        scanId: 'scan-2',
        site: 'https://orphan.test',
        startedAt: '2026-10-03T12:00:00.000Z',
      }),
      makeScan({
        scanId: 'scan-3',
        site: 'http://localhost:4000',
        startedAt: '2026-10-01T08:00:00.000Z',
      }),
    ]

    const result = buildSidebarSites({ sites, scans })

    expect(result.map(site => ({
      slug: site.slug,
      name: site.name,
      registered: site.registered,
      latestScore: site.latestScore,
      runCount: site.runs.length,
    }))).toEqual([
      {
        slug: 'example.com',
        name: 'Marketing',
        registered: true,
        latestScore: 85,
        runCount: 1,
      },
      {
        slug: 'localhost:3000',
        name: 'Local App',
        registered: true,
        latestScore: null,
        runCount: 0,
      },
      {
        slug: 'orphan.test',
        name: 'orphan.test',
        registered: false,
        latestScore: 92,
        runCount: 1,
      },
      {
        slug: 'localhost:4000',
        name: 'localhost:4000',
        registered: false,
        latestScore: 92,
        runCount: 1,
      },
    ])

    expect(result[1]!.to).toBe('/sites/localhost%3A3000')
    expect(result[0]!.runs[0]!.to).toBe('/sites/example.com/scans/scan-1')
  })

  it('caps runs to 5 and reports totalRuns and hasMoreRuns', () => {
    const sites = [
      makeSite({ id: 's1', name: 'Example', url: 'https://example.com' }),
    ]
    const scans = Array.from({ length: 7 }, (_, i) =>
      makeScan({
        scanId: `scan-${i + 1}`,
        site: 'https://example.com',
        startedAt: `2026-10-0${i + 1}T00:00:00.000Z`,
      }))

    const [site] = buildSidebarSites({ sites, scans })
    expect(site!.runs.map(r => r.scanId)).toEqual([
      'scan-7',
      'scan-6',
      'scan-5',
      'scan-4',
      'scan-3',
    ])
    expect(site!.totalRuns).toBe(7)
    expect(site!.hasMoreRuns).toBe(true)
  })

  it('injects and updates active live scans and marks failed runs', () => {
    const sites = [
      makeSite({ id: 's1', name: 'Example', url: 'https://example.com' }),
    ]
    const scans = [
      makeScan({
        scanId: 'scan-failed',
        site: 'https://example.com',
        status: 'error',
        startedAt: '2026-10-02T00:00:00.000Z',
        summary: null,
      }),
      makeScan({
        scanId: 'scan-ok',
        site: 'https://example.com',
        status: 'complete',
        startedAt: '2026-10-01T00:00:00.000Z',
      }),
    ]

    const result = buildSidebarSites({
      sites,
      scans,
      activeScan: {
        scanId: 'scan-live',
        site: 'https://example.com',
        status: 'scanning',
        device: 'desktop',
        startedAt: '2026-10-03T00:00:00.000Z',
        percent: 42,
        isActive: true,
        isFinished: false,
      },
    })

    expect(result[0]!.hasLiveRun).toBe(true)
    expect(result[0]!.hasMultipleDevices).toBe(true)
    expect(result[0]!.runs[0]).toMatchObject({
      scanId: 'scan-live',
      isLive: true,
      isPaused: false,
      livePercent: 42,
      device: 'desktop',
    })
    expect(result[0]!.runs[1]).toMatchObject({
      scanId: 'scan-failed',
      isFailed: true,
      score: null,
    })
    expect(result[0]!.latestScore).toBe(92)

    // Remote live scan (different scanId from store) omits percentage instead of reporting 0%.
    const remoteResult = buildSidebarSites({
      sites,
      scans: [
        makeScan({
          scanId: 'scan-remote',
          site: 'https://example.com',
          status: 'scanning',
          startedAt: '2026-10-03T00:00:00.000Z',
          summary: null,
        }),
        ...scans,
      ],
      activeScan: null,
    })
    expect(remoteResult[0]!.runs[0]).toMatchObject({
      scanId: 'scan-remote',
      isLive: true,
      livePercent: null,
    })
  })

  it('clears live status once activeScan finishes even before history refreshes', () => {
    const sites = [
      makeSite({ id: 's1', name: 'Example', url: 'https://example.com' }),
    ]
    const scans = [
      makeScan({
        scanId: 'scan-live',
        site: 'https://example.com',
        status: 'scanning',
        startedAt: '2026-10-03T00:00:00.000Z',
        summary: null,
      }),
    ]

    const [site] = buildSidebarSites({
      sites,
      scans,
      activeScan: {
        scanId: 'scan-live',
        site: 'https://example.com',
        status: 'complete',
        percent: 100,
        isActive: false,
        isFinished: true,
      },
    })

    expect(site!.hasLiveRun).toBe(false)
    expect(site!.runs[0]!.isLive).toBe(false)
    expect(site!.runs[0]!.status).toBe('complete')
  })

  it('computes default and user-toggled site expansion state', () => {
    expect(isSiteExpanded({
      slug: 'a.com',
      hasRuns: false,
      activeSiteId: 'a.com',
      totalSites: 1,
    })).toBe(false)
    expect(isSiteExpanded({ slug: 'a.com', hasRuns: true, totalSites: 1 })).toBe(true)
    expect(isSiteExpanded({
      slug: 'a.com',
      hasRuns: true,
      activeSiteId: 'a.com',
      totalSites: 3,
    })).toBe(true)
    expect(isSiteExpanded({
      slug: 'b.com',
      hasRuns: true,
      activeSiteId: 'a.com',
      totalSites: 3,
    })).toBe(false)
    expect(isSiteExpanded({
      slug: 'a.com',
      hasRuns: true,
      activeSiteId: 'a.com',
      totalSites: 3,
      userToggled: { 'a.com': false },
    })).toBe(false)
    expect(isSiteExpanded({
      slug: 'b.com',
      hasRuns: true,
      activeSiteId: 'a.com',
      totalSites: 3,
      userToggled: { 'b.com': true },
    })).toBe(true)
  })

  it('filters sites by name, slug, or url and formats run timestamps', () => {
    const sites = buildSidebarSites({
      sites: [
        makeSite({ id: 's1', name: 'Marketing', url: 'https://example.com' }),
        makeSite({ id: 's2', name: 'Docs', url: 'https://docs.unlighthouse.dev' }),
      ],
      scans: [],
    })

    expect(filterSidebarSites(sites, '')).toHaveLength(2)
    expect(filterSidebarSites(sites, 'doc').map(s => s.slug)).toEqual(['docs.unlighthouse.dev'])
    expect(filterSidebarSites(sites, 'example.com').map(s => s.name)).toEqual(['Marketing'])

    const now = Date.parse('2026-10-10T12:00:00.000Z')
    expect(formatSidebarRunTime('2026-10-10T11:30:00.000Z', () => '30m ago', now)).toBe('30m ago')
    expect(formatSidebarRunTime('2026-10-01T11:30:00.000Z', () => '9d ago', now)).not.toBe('9d ago')
  })
})
