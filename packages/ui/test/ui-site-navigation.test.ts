import type { Scan } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import { formatScanSwitcherLabel, partitionPackLinks, scanSwitchDestination, siteSwitchDestination } from '../app/features/navigation/pack-triage'
import { buildWorkspaceTabs, resolveWorkspaceScanId } from '../app/features/navigation/workspace-header'

const packInputs = [
  {
    name: 'cwv',
    tab: 'Core Web Vitals',
    icon: 'gauge',
    to: '/s/cwv',
    active: () => false,
  },
  {
    name: 'images',
    tab: 'Images',
    icon: 'image',
    to: '/s/images',
    active: () => false,
  },
  {
    name: 'crux',
    tab: 'CrUX',
    icon: 'activity',
    to: '/s/crux',
    active: () => false,
  },
]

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
    ciBranch: 'main',
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 3,
      completed: 3,
      failed: 0,
      scoreAverage: 0.87,
      scoresByCategory: {},
      durationMs: 1200,
      devices: ['mobile', 'desktop'],
    },
    ...overrides,
  }
}

describe('sidebar pack triage and scan switcher', () => {
  it('keeps all packs primary when summaries are unavailable', () => {
    const result = partitionPackLinks(packInputs, null)
    expect(result.primary.map(p => p.label)).toEqual(['Core Web Vitals', 'Images', 'CrUX'])
    expect(result.other).toEqual([])
  })

  it('adds issue badges, tucks clean/no-data packs, and keeps the active pack visible', () => {
    const result = partitionPackLinks(packInputs, [
      {
        name: 'cwv',
        status: 'issues',
        issueCount: 4,
        criticalCount: 2,
      },
      {
        name: 'images',
        status: 'clean',
        issueCount: 0,
        criticalCount: 0,
      },
      {
        name: 'crux',
        status: 'no-data',
        issueCount: 0,
        criticalCount: 0,
      },
    ], 'crux')

    expect(result.primary).toEqual([
      expect.objectContaining({ label: 'Core Web Vitals', badge: '4', badgeColor: 'neutral' }),
      expect.objectContaining({ label: 'CrUX' }),
    ])
    expect(result.other).toEqual([
      expect.objectContaining({ label: 'Images' }),
    ])
  })

  it('uses neutral badge when issues exist without critical severity', () => {
    const result = partitionPackLinks([packInputs[0]!], [
      {
        name: 'cwv',
        status: 'issues',
        issueCount: 3,
        criticalCount: 0,
      },
    ])
    expect(result.primary[0]).toMatchObject({ badge: '3', badgeColor: 'neutral' })
  })

  it('preserves scan sub-route, compare route, and device query when switching scans', () => {
    expect(scanSwitchDestination({
      path: '/sites/example.com/scans/old-scan/packs/cwv',
      query: { device: 'desktop' },
    }, 'example.com', 'new-scan')).toEqual({
      path: '/sites/example.com/scans/new-scan/packs/cwv',
      query: { device: 'desktop' },
    })

    expect(scanSwitchDestination({
      path: '/sites/example.com/scans/old-scan/route/%2Fabout',
      query: { device: 'mobile' },
    }, 'example.com', 'new-scan')).toEqual({
      path: '/sites/example.com/scans/new-scan/routes',
      query: { device: 'mobile' },
    })

    expect(scanSwitchDestination({
      path: '/sites/example.com/scans/old-scan',
    }, 'localhost:3000', 'new-scan')).toEqual({
      path: '/sites/localhost%3A3000/scans/new-scan',
    })

    expect(scanSwitchDestination({
      path: '/sites/example.com/compare',
      query: { current: 'old-scan', device: 'desktop' },
    }, 'example.com', 'new-scan')).toEqual({
      path: '/sites/example.com/compare',
      query: { current: 'new-scan', device: 'desktop' },
    })
  })

  it('formats scan switcher labels with date, branch, device, and score', () => {
    expect(formatScanSwitcherLabel(makeScan(), () => 'Oct 1')).toBe('Oct 1 · main · both · 87')
  })
})

describe('site workspace header navigation', () => {
  it('resolves scan id from route param, query.current, active scan, or latest history', () => {
    const scans = [
      makeScan({ scanId: 'scan-old', startedAt: '2026-10-01T00:00:00.000Z', status: 'complete' }),
      makeScan({ scanId: 'scan-new', startedAt: '2026-10-02T00:00:00.000Z', status: 'complete' }),
      makeScan({ scanId: 'scan-failed', startedAt: '2026-10-03T00:00:00.000Z', status: 'error' }),
    ]

    expect(resolveWorkspaceScanId({
      routeScanId: 'scan-route',
      queryCurrent: 'scan-query',
      slug: 'example.com',
      scans,
    })).toBe('scan-route')

    expect(resolveWorkspaceScanId({
      queryCurrent: 'scan-query',
      slug: 'example.com',
      scans,
    })).toBe('scan-query')

    expect(resolveWorkspaceScanId({
      slug: 'example.com',
      scans,
      activeScan: {
        scanId: 'scan-live',
        site: 'https://example.com',
        status: 'scanning',
        percent: 42,
        isActive: true,
        isFinished: false,
      },
    })).toBe('scan-live')

    expect(resolveWorkspaceScanId({
      slug: 'example.com',
      scans,
    })).toBe('scan-new')

    expect(resolveWorkspaceScanId({
      slug: 'other.com',
      scans,
    })).toBeUndefined()
  })

  it('builds workspace tabs with route count, device preservation, static hiding, and active matching', () => {
    const tabs = buildWorkspaceTabs({
      slug: 'localhost:3000',
      resolvedScanId: 'scan-1',
      activeDevice: 'mobile',
      routesCount: 14,
      isStatic: false,
    })

    expect(tabs.map(t => ({
      id: t.id,
      label: t.label,
      to: t.to,
      count: t.count,
    }))).toEqual([
      {
        id: 'overview',
        label: 'Overview',
        to: '/sites/localhost%3A3000/scans/scan-1?device=mobile',
        count: undefined,
      },
      {
        id: 'routes',
        label: 'Routes',
        to: '/sites/localhost%3A3000/scans/scan-1/routes?device=mobile',
        count: 14,
      },
      {
        id: 'checks',
        label: 'Checks',
        to: '/sites/localhost%3A3000/scans/scan-1/packs/cwv?device=mobile',
        count: undefined,
      },
      {
        id: 'history',
        label: 'History',
        to: '/sites/localhost%3A3000',
        count: undefined,
      },
      {
        id: 'compare',
        label: 'Compare',
        to: '/sites/localhost%3A3000/compare?current=scan-1&device=mobile',
        count: undefined,
      },
    ])

    expect(tabs.find(t => t.id === 'overview')!.isActive('/sites/localhost%3A3000/scans/scan-1')).toBe(true)
    expect(tabs.find(t => t.id === 'overview')!.isActive('/sites/localhost%3A3000/scans/scan-1/overview')).toBe(true)
    expect(tabs.find(t => t.id === 'routes')!.isActive('/sites/localhost%3A3000/scans/scan-1/routes')).toBe(true)
    expect(tabs.find(t => t.id === 'routes')!.isActive('/sites/localhost%3A3000/scans/scan-1/route/%2Fabout')).toBe(true)
    expect(tabs.find(t => t.id === 'checks')!.isActive('/sites/localhost%3A3000/scans/scan-1/packs/images')).toBe(true)
    expect(tabs.find(t => t.id === 'history')!.isActive('/sites/localhost%3A3000')).toBe(true)
    expect(tabs.find(t => t.id === 'history')!.isActive('/sites/localhost:3000/')).toBe(true)
    expect(tabs.find(t => t.id === 'history')!.isActive('/sites/localhost%3A3000/scans/scan-1')).toBe(false)
    expect(tabs.find(t => t.id === 'compare')!.isActive('/sites/localhost%3A3000/compare')).toBe(true)
  })

  it('omits scan tabs when no scan exists and omits compare in static mode', () => {
    const emptySiteTabs = buildWorkspaceTabs({
      slug: 'example.com',
      isStatic: false,
    })
    expect(emptySiteTabs.map(t => t.id)).toEqual(['history', 'compare'])
    expect(emptySiteTabs.find(t => t.id === 'compare')!.to).toBe('/sites/example.com/compare')

    const staticTabs = buildWorkspaceTabs({
      slug: 'example.com',
      resolvedScanId: 'scan-1',
      isStatic: true,
    })
    expect(staticTabs.map(t => t.id)).toEqual([
      'overview',
      'routes',
      'checks',
      'history',
    ])
  })
})

describe('site switch destination', () => {
  it('keeps the section on the latest scan of the other site', () => {
    expect(siteSwitchDestination({
      path: '/sites/a.com/scans/old/routes',
      query: { device: 'mobile', q: 'x' },
    }, 'b.com', 'new'))
      .toEqual({
        path: '/sites/b.com/scans/new/routes',
        query: { device: 'mobile' },
      })
    expect(siteSwitchDestination({ path: '/sites/a.com/scans/old/route/%2Fabout' }, 'b.com', 'new'))
      .toEqual({ path: '/sites/b.com/scans/new/routes' })
  })

  it('opens history from history, or when the site has no scan', () => {
    expect(siteSwitchDestination({ path: '/sites/a.com' }, 'localhost:3000', 'new')).toEqual({ path: '/sites/localhost%3A3000' })
    expect(siteSwitchDestination({ path: '/sites/a.com/scans/old' }, 'b.com', null)).toEqual({ path: '/sites/b.com' })
  })
})
