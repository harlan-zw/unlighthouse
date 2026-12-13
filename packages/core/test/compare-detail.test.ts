import type { CompareRouteRow } from '@unlighthouse/contracts/commands'
import type { Device, Scan, ScanId, ScanRoute } from '@unlighthouse/contracts/types/atoms'
import { createClient } from '@unlighthouse/contracts/client'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { createHttpRouter } from '@unlighthouse/core/api/http'
import { selectDetailRows } from '@unlighthouse/core/comparison'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { createApp, toWebHandler } from 'h3'
import { describe, expect, it } from 'vitest'
import { testHandlerCtx, testScanId, testUrl } from '../../../test/helpers/contracts'

const handlers = createHandlers()
const compareDetail = handlers['compare.detail']
const compareFindPrevious = handlers['compare.findPrevious']

type MetricDeltas = CompareRouteRow['deltas']

function emptyDeltas(overrides: Partial<MetricDeltas> = {}): MetricDeltas {
  return {
    scorePerformance: null,
    scoreAccessibility: null,
    scoreSeo: null,
    scoreBestPractices: null,
    scoreAgenticBrowsing: null,
    lcp: null,
    cls: null,
    inp: null,
    fcp: null,
    ttfb: null,
    tbt: null,
    si: null,
    ...overrides,
  }
}

function makeDetailRow(path: string, deltas: Partial<MetricDeltas>): CompareRouteRow {
  return {
    url: testUrl(`https://example.com${path}`),
    path,
    device: 'mobile',
    base: emptyDeltas(),
    current: emptyDeltas(),
    deltas: emptyDeltas(deltas),
    status: 'changed' as CompareRouteRow['status'],
  }
}

function makeRoute(scanId: ScanId, path: string, device: Device, overrides: Partial<ScanRoute> = {}): ScanRoute {
  return {
    scanId,
    url: testUrl(`https://example.com${path}`),
    path,
    routeName: null,
    device,
    scorePerformance: 0.9,
    scoreAccessibility: 0.9,
    scoreSeo: 0.9,
    scoreBestPractices: 0.9,
    scoreAgenticBrowsing: 0.8,
    lcp: 1200,
    cls: 0.05,
    inp: 100,
    fcp: 800,
    ttfb: 150,
    tbt: 50,
    si: 1400,
    lighthouseVersion: '13.0.0',
    capturedAt: '2026-07-01T00:01:00.000Z',
    lhrBlobKey: `scans/${scanId}/lhr/${device}${path}.json.gz`,
    ...overrides,
  }
}

function makeScan(scanId: ScanId, startedAt: string, overrides: Partial<Scan> = {}): Scan {
  return {
    scanId,
    siteId: 'https://example.com',
    site: testUrl('https://example.com'),
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt,
    completedAt: startedAt,
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 2,
      completed: 2,
      failed: 0,
      scoreAverage: 0.9,
      scoresByCategory: {
        'performance': 0.9,
        'accessibility': 0.9,
        'seo': 0.9,
        'best-practices': 0.9,
      },
      durationMs: 1000,
    },
    ...overrides,
  }
}

describe('selectDetailRows delta sorting', () => {
  it.each<[string, keyof MetricDeltas, number[]]>([
    [
      'delta-perf-desc',
      'scorePerformance',
      [-0.4, -0.1, 0, 0.25],
    ],
    [
      'delta-a11y-desc',
      'scoreAccessibility',
      [-0.4, -0.1, 0, 0.25],
    ],
    [
      'delta-seo-desc',
      'scoreSeo',
      [-0.4, -0.1, 0, 0.25],
    ],
    [
      'delta-bp-desc',
      'scoreBestPractices',
      [-0.4, -0.1, 0, 0.25],
    ],
    [
      'delta-agentic-desc',
      'scoreAgenticBrowsing',
      [-0.4, -0.1, 0, 0.25],
    ],
    [
      'delta-perf-asc',
      'scorePerformance',
      [0.25, 0, -0.1, -0.4],
    ],
    [
      'delta-lcp-desc',
      'lcp',
      [1200, 300, 0, -400],
    ],
    [
      'delta-lcp-asc',
      'lcp',
      [-400, 0, 300, 1200],
    ],
    [
      'delta-cls-desc',
      'cls',
      [0.25, 0.05, 0, -0.1],
    ],
    [
      'delta-cls-asc',
      'cls',
      [-0.1, 0, 0.05, 0.25],
    ],
  ])('%s sorts regressions/improvements in order and pushes null deltas last', (sort, key, expectedOrder) => {
    const [v0, v1, v2, v3] = expectedOrder
    const rows = [
      makeDetailRow('/null-a', { [key]: null }),
      makeDetailRow('/mid-high', { [key]: v2 }),
      makeDetailRow('/last', { [key]: v3 }),
      makeDetailRow('/null-b', { [key]: null }),
      makeDetailRow('/first', { [key]: v0 }),
      makeDetailRow('/mid-low', { [key]: v1 }),
    ]

    const sorted = selectDetailRows(rows, {}, sort)
    expect(sorted.map(r => r.deltas[key])).toEqual([v0, v1, v2, v3, null, null])
  })
})

describe('compare.detail optional device scoping', () => {
  it('scopes summary and routes to the requested device on matrix scans', async () => {
    const storage = memoryStorage()
    const baseScanId = testScanId('matrix-base')
    const currentScanId = testScanId('matrix-curr')

    await storage.scans.create(makeScan(baseScanId, '2026-07-01T00:00:00.000Z', {
      summary: {
        routes: 4,
        completed: 4,
        failed: 0,
        scoreAverage: 0.85,
        scoresByCategory: {
          'performance': 0.85,
          'accessibility': 0.9,
          'seo': 0.9,
          'best-practices': 0.9,
        },
        durationMs: 1000,
        devices: ['mobile', 'desktop'],
        scoresByDevice: {
          mobile: {
            scoreAverage: 0.75,
            scoresByCategory: {
              'performance': 0.6,
              'accessibility': 0.8,
              'seo': 0.8,
              'best-practices': 0.8,
            },
          },
          desktop: {
            scoreAverage: 0.95,
            scoresByCategory: {
              'performance': 0.95,
              'accessibility': 0.95,
              'seo': 0.95,
              'best-practices': 0.95,
            },
          },
        },
      },
    }))

    await storage.scans.create(makeScan(currentScanId, '2026-07-02T00:00:00.000Z', {
      summary: {
        routes: 4,
        completed: 4,
        failed: 0,
        scoreAverage: 0.8,
        scoresByCategory: {
          'performance': 0.7,
          'accessibility': 0.9,
          'seo': 0.9,
          'best-practices': 0.9,
        },
        durationMs: 1000,
        devices: ['mobile', 'desktop'],
        scoresByDevice: {
          mobile: {
            scoreAverage: 0.8,
            scoresByCategory: {
              'performance': 0.8,
              'accessibility': 0.8,
              'seo': 0.8,
              'best-practices': 0.8,
            },
          },
          desktop: {
            scoreAverage: 0.85,
            scoresByCategory: {
              'performance': 0.65,
              'accessibility': 0.95,
              'seo': 0.9,
              'best-practices': 0.9,
            },
          },
        },
      },
    }))

    await storage.routes.putBatch(baseScanId, 'mobile', [
      makeRoute(baseScanId, '/', 'mobile', { scorePerformance: 0.6 }),
      makeRoute(baseScanId, '/about', 'mobile', { scorePerformance: 0.6 }),
    ])
    await storage.routes.putBatch(baseScanId, 'desktop', [
      makeRoute(baseScanId, '/', 'desktop', { scorePerformance: 0.95 }),
      makeRoute(baseScanId, '/about', 'desktop', { scorePerformance: 0.95 }),
    ])

    await storage.routes.putBatch(currentScanId, 'mobile', [
      makeRoute(currentScanId, '/', 'mobile', { scorePerformance: 0.8 }),
      makeRoute(currentScanId, '/about', 'mobile', { scorePerformance: 0.8 }),
    ])
    await storage.routes.putBatch(currentScanId, 'desktop', [
      makeRoute(currentScanId, '/', 'desktop', { scorePerformance: 0.65 }),
      makeRoute(currentScanId, '/about', 'desktop', { scorePerformance: 0.95 }),
    ])

    const desktopReport = await compareDetail.run(
      { baseScanId, currentScanId, device: 'desktop' },
      testHandlerCtx(storage),
    )

    expect(desktopReport.routes.total).toBe(2)
    expect(desktopReport.routes.items.every(r => r.device === 'desktop')).toBe(true)
    expect(desktopReport.routes.items[0]?.path).toBe('/')
    expect(desktopReport.routes.items[0]?.deltas.scorePerformance).toBeCloseTo(-0.3)
    expect(desktopReport.summary.totalRoutes).toBe(2)
    expect(desktopReport.summary.regressedRoutes).toBe(1)
    expect(desktopReport.summary.improvedRoutes).toBe(0)
    expect(desktopReport.summary.avgScoreDelta).toBeCloseTo(-0.1)
    const desktopPerfDelta = desktopReport.summary.categoryDeltas.find(c => c.category === 'performance')
    expect(desktopPerfDelta?.base).toBeCloseTo(0.95)
    expect(desktopPerfDelta?.current).toBeCloseTo(0.65)
    expect(desktopPerfDelta?.delta).toBeCloseTo(-0.3)
  })

  it('aggregates scoped route scores when matrix scans lack scoresByDevice', async () => {
    const storage = memoryStorage()
    const baseScanId = testScanId('legacy-matrix-base')
    const currentScanId = testScanId('legacy-matrix-curr')

    await storage.scans.create(makeScan(baseScanId, '2026-07-01T00:00:00.000Z', {
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.5,
        scoresByCategory: { performance: 0.5 },
        durationMs: 1000,
        devices: ['mobile', 'desktop'],
      },
    }))
    await storage.scans.create(makeScan(currentScanId, '2026-07-02T00:00:00.000Z', {
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.5,
        scoresByCategory: { performance: 0.5 },
        durationMs: 1000,
        devices: ['mobile', 'desktop'],
      },
    }))

    await storage.routes.putBatch(baseScanId, 'mobile', [
      makeRoute(baseScanId, '/', 'mobile', { scorePerformance: 0.4 }),
    ])
    await storage.routes.putBatch(baseScanId, 'desktop', [
      makeRoute(baseScanId, '/', 'desktop', { scorePerformance: 0.9 }),
    ])
    await storage.routes.putBatch(currentScanId, 'mobile', [
      makeRoute(currentScanId, '/', 'mobile', { scorePerformance: 0.4 }),
    ])
    await storage.routes.putBatch(currentScanId, 'desktop', [
      makeRoute(currentScanId, '/', 'desktop', { scorePerformance: 0.7 }),
    ])

    const desktopReport = await compareDetail.run(
      { baseScanId, currentScanId, device: 'desktop' },
      testHandlerCtx(storage),
    )

    const perfDelta = desktopReport.summary.categoryDeltas.find(c => c.category === 'performance')
    expect(perfDelta?.base).toBeCloseTo(0.9)
    expect(perfDelta?.current).toBeCloseTo(0.7)
    expect(perfDelta?.delta).toBeCloseTo(-0.2)
  })
})

describe('compare.findPrevious ordering, matrix, and cross-branch behavior', () => {
  it('uses currentScanId startedAt strictly so older scans never receive a future scan as base', async () => {
    const storage = memoryStorage()
    const oldest = makeScan(testScanId('scan-oldest'), '2026-07-01T00:00:00.000Z', {
      device: 'mobile',
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.9,
        scoresByCategory: {},
        durationMs: 1000,
        devices: ['mobile', 'desktop'],
      },
    })
    const viewed = makeScan(testScanId('scan-viewed'), '2026-07-02T00:00:00.000Z', {
      device: 'desktop',
      ciBranch: 'feat',
    })
    const emptyCompleted = makeScan(testScanId('scan-empty'), '2026-07-01T12:00:00.000Z', {
      device: 'desktop',
      ciBranch: 'feat',
      summary: {
        routes: 2,
        completed: 0,
        failed: 2,
        scoreAverage: null,
        scoresByCategory: {},
        durationMs: 500,
      },
    })
    const future = makeScan(testScanId('scan-future'), '2026-07-03T00:00:00.000Z', {
      device: 'desktop',
      ciBranch: 'feat',
    })

    for (const scan of [oldest, viewed, emptyCompleted, future])
      await storage.scans.create(scan)

    const ctx = testHandlerCtx(storage)

    // Without allowCrossBranch, `feat` has no strictly older completed scan (future is excluded, emptyCompleted has 0 completed).
    const sameBranchOnly = await compareFindPrevious.run({
      site: testUrl('https://example.com'),
      device: 'desktop',
      branch: 'feat',
      currentScanId: viewed.scanId,
    }, ctx)
    expect(sameBranchOnly.scanId).toBeNull()

    // With allowCrossBranch: true, resolves the strictly older matrix scan on another branch, not `future`.
    const crossBranch = await compareFindPrevious.run({
      site: testUrl('https://example.com'),
      device: 'desktop',
      branch: 'feat',
      currentScanId: viewed.scanId,
      allowCrossBranch: true,
    }, ctx)
    expect(crossBranch.scanId).toBe(oldest.scanId)
  })

  it('round-trips allowCrossBranch over the GET HTTP client and router', async () => {
    const storage = memoryStorage()
    const mainOld = makeScan(testScanId('http-main-old'), '2026-07-01T00:00:00.000Z', {
      ciBranch: 'main',
    })
    const featCurrent = makeScan(testScanId('http-feat-curr'), '2026-07-02T00:00:00.000Z', {
      ciBranch: 'feat',
    })
    await storage.scans.create(mainOld)
    await storage.scans.create(featCurrent)

    const ctx = testHandlerCtx(storage)
    const app = createApp()
    app.use(createHttpRouter({ handlers, ctx }))
    const webHandler = toWebHandler(app)

    const client = createClient({
      baseUrl: 'http://localhost',
      fetch: (input, init) => webHandler(new Request(input, init)),
    })

    const strict = await client['compare.findPrevious']({
      site: testUrl('https://example.com'),
      device: 'mobile',
      branch: 'feat',
      currentScanId: featCurrent.scanId,
      allowCrossBranch: false,
    })
    expect(strict.scanId).toBeNull()

    const fallback = await client['compare.findPrevious']({
      site: testUrl('https://example.com'),
      device: 'mobile',
      branch: 'feat',
      currentScanId: featCurrent.scanId,
      allowCrossBranch: true,
    })
    expect(fallback.scanId).toBe(mainOld.scanId)
  })
})
