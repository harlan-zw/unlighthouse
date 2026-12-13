import type { Scan } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import { formatScanSwitcherLabel, partitionPackLinks, scanSwitchDestination } from '../app/features/navigation/pack-triage'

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

  it('preserves scan sub-route and device query when switching scans', () => {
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
  })

  it('formats scan switcher labels with date, branch, device, and score', () => {
    const scan: Scan = {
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
    }

    expect(formatScanSwitcherLabel(scan, () => 'Oct 1')).toBe('Oct 1 · main · both · 87')
  })
})
