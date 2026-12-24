// The static (offline) client serves the dashboard's read commands from an
// embedded snapshot via the real handlers + a seeded memory storage — no API.
// This pins the data layer behind `--build-static`.

import type { Pack, PackRun } from '@unlighthouse/contracts/packs'
import type { ReconciledReport, Scan, ScanRoute } from '@unlighthouse/contracts/types/atoms'
import { buildStaticSnapshot, createStaticClient } from '@unlighthouse/core/api/static-client'
import { createPackRegistry } from '@unlighthouse/core/packs'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { testConfig, testScanId, testUrl } from '../../../test/helpers/contracts'

const SCAN_ID = testScanId('scan-static-0001')
const SITE_URL = testUrl('https://example.com')

function makeScan(overrides: Partial<Scan> = {}): Scan {
  const base: Scan = {
    scanId: SCAN_ID,
    siteId: 'https://example.com',
    site: SITE_URL,
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt: '2025-01-01T00:00:00.000Z',
    completedAt: '2025-01-01T00:05:00.000Z',
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 2,
      completed: 2,
      failed: 0,
      scoreAverage: 0.9,
      scoresByCategory: { performance: 0.9 },
      durationMs: 1234,
    },
  }
  return {
    ...base,
    ...overrides,
    summary: overrides.summary ?? base.summary,
  }
}

function makeRoute(path: string, perf: number): ScanRoute {
  return {
    url: testUrl(`https://example.com${path}`),
    path,
    routeName: null,
    scorePerformance: perf,
    scoreAccessibility: 0.8,
    scoreSeo: 1,
    scoreBestPractices: 0.95,
    scoreAgenticBrowsing: null,
    lcp: 1200,
    cls: 0.01,
    inp: null,
    fcp: 1000,
    ttfb: null,
    tbt: 100,
    si: 1500,
    lighthouseVersion: '13.0.0',
    capturedAt: '2025-01-01T00:01:00.000Z',
    scanId: SCAN_ID,
    device: 'mobile',
    lhrBlobKey: `scans/${SCAN_ID}/lhr/abc-mobile.json.gz`,
    reportBlobKey: `scans/${SCAN_ID}/reports/abc-mobile.json`,
  }
}

function makePackRun(): PackRun {
  return {
    scanId: SCAN_ID,
    packName: 'cwv',
    packVersion: '2.0.0',
    startedAt: '2025-01-01T00:02:00.000Z',
    completedAt: '2025-01-01T00:02:01.000Z',
    report: {
      scanId: SCAN_ID,
      routesAnalysed: 2,
      metrics: [
        {
          metric: 'lcp',
          source: 'unavailable',
          sources: [
            { _tag: 'unavailable', reason: 'Historical source unavailable.' },
          ],
          coverage: { eligible: 2, analysed: 2, missing: 0 },
          p75: 1200,
          verdict: 'good',
          distribution: {
            good: 2,
            needsImprovement: 0,
            poor: 0,
            unknown: 0,
          },
          worstRoutes: [
            { url: 'https://example.com/about', value: 1200 },
          ],
        },
      ],
      topFixes: [],
    },
    reportBlobKey: null,
  }
}

const config = testConfig()

function makeClient() {
  return createStaticClient({
    scans: [
      makeScan(),
    ],
    routes: [
      makeRoute('/', 1),
      makeRoute('/about', 0.4),
    ],
    blobs: {},
    packRuns: [
      makePackRun(),
    ],
    sites: [
      {
        id: 'https://example.com',
        name: 'example.com',
        url: 'https://example.com',
        group: null,
        createdAt: '2025-01-01T00:00:00.000Z',
      },
    ],
    config,
  })
}

describe('createStaticClient — offline read commands', () => {
  it('scan.results returns the seeded routes (with filter/sort/paging in-browser)', async () => {
    const api = makeClient()
    const all = await api['scan.results']({ scanId: SCAN_ID, page: 1, pageSize: 50 })
    expect(all.total).toBe(2)
    expect(all.items.map(r => r.path).sort()).toEqual(['/', '/about'])

    // Sort + filter run through the same handler/storage logic as the live API.
    const sorted = await api['scan.results']({
      scanId: SCAN_ID,
      page: 1,
      pageSize: 50,
      sort: 'score-asc',
    })
    expect(sorted.items[0].path).toBe('/about') // perf 0.4 first
    const filtered = await api['scan.results']({
      scanId: SCAN_ID,
      page: 1,
      pageSize: 50,
      filter: { urlPattern: '/about' },
    })
    expect(filtered.items.map(r => r.path)).toEqual(['/about'])
  })

  it('scan.meta returns scan metadata offline', async () => {
    const api = makeClient()
    const meta = await api['scan.meta']({ scanId: SCAN_ID })
    expect(meta.site).toBe('https://example.com')
    expect(meta.device).toBe('mobile')
  })

  it('sites.list and history.list resolve from the snapshot', async () => {
    const api = makeClient()
    const sites = await api['sites.list']({})
    expect(sites.sites.map(s => s.url)).toContain('https://example.com')

    const history = await api['history.list']({ site: 'https://example.com', page: 1, pageSize: 50 })
    expect(history.items.map(s => s.scanId)).toContain(SCAN_ID)
  })

  it('pack.run returns the pre-seeded report as a cache hit (no API, no inflate)', async () => {
    const api = makeClient()
    const res = await api['pack.run']({ scanId: SCAN_ID, pack: 'cwv' })
    expect(res.cache).toBe('hit')
    expect((res.report as { metrics: unknown[] }).metrics).toHaveLength(1)
  })

  it('write commands reject — a static report is frozen', async () => {
    const api = makeClient()
    await expect(api['scan.rescanAll']({ scanId: SCAN_ID })).rejects.toThrow(/static report/i)
    await expect(api['route.rescan']({
      scanId: SCAN_ID,
      url: testUrl('https://example.com/'),
    })).rejects.toThrow(/static report/i)
  })
})

describe('buildStaticSnapshot → createStaticClient round-trip', () => {
  it('collects a scan from storage and serves it back offline', async () => {
    // Seed a live-shaped storage the way a real scan leaves it.
    const storage = memoryStorage()
    await storage.scans.create(makeScan())
    await storage.routes.putBatch(SCAN_ID, 'mobile', [
      makeRoute('/', 1),
      makeRoute('/about', 0.4),
    ])
    await storage.packRuns.put(makePackRun())
    await storage.sites.create({
      id: 'https://example.com',
      name: 'example.com',
      url: 'https://example.com',
      group: null,
      createdAt: '2025-01-01T00:00:00.000Z',
    })

    // Collect only already-cached packs (skip re-running, which needs LHR blobs).
    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packs: [],
    })
    expect(snapshot.scans).toHaveLength(1)
    expect(snapshot.routes).toHaveLength(2)
    expect(snapshot.packRuns.map(p => p.packName)).toContain('cwv')
    expect(snapshot.sites).toHaveLength(1)

    // Feed the collected snapshot to the offline client — full producer→consumer.
    const api = createStaticClient(snapshot)
    const results = await api['scan.results']({ scanId: SCAN_ID, page: 1, pageSize: 50 })
    expect(results.total).toBe(2)
    const pack = await api['pack.run']({ scanId: SCAN_ID, pack: 'cwv' })
    expect(pack.cache).toBe('hit')
  })

  it('keeps credentials out of the embedded config', async () => {
    const storage = memoryStorage()
    await storage.scans.create(makeScan())

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config: testConfig({
        googleApiKey: 'secret-api-key',
        auth: { username: 'admin', password: 'secret-password' },
        extraHeaders: { Authorization: 'secret-header' },
        localStorage: { token: 'secret-storage' },
        lighthouseOptions: {
          extraHeaders: { Authorization: 'secret-header' },
        },
        scanner: { throttle: false },
      }),
      packs: [],
    })

    expect(JSON.stringify(snapshot)).not.toContain('secret-')
    expect(snapshot.config).toEqual({
      site: 'https://example.com',
      scanner: { throttle: false },
    })
  })

  it('includes spilled pack report blobs using the PackRun contract key', async () => {
    const storage = memoryStorage()
    const reportBlobKey = `scans/${SCAN_ID}/packs/cwv-1.0.0.json`
    const inlineRun = makePackRun()
    await storage.scans.create(makeScan())
    await storage.packRuns.put({
      ...inlineRun,
      report: null,
      reportBlobKey,
    })
    await storage.blobs.put(reportBlobKey, new TextEncoder().encode(JSON.stringify(inlineRun.report)))

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packs: [],
    })

    expect(snapshot.blobs[reportBlobKey]).toBe(JSON.stringify(inlineRun.report))
  })

  it('filters unrelated sites and synthesizes a registered SiteRecord when none match scan.site', async () => {
    const storage = memoryStorage()
    await storage.scans.create(makeScan())
    await storage.sites.create({
      id: 'https%3A%2F%2Fother.example.com',
      name: 'other.example.com',
      url: 'https://other.example.com',
      group: null,
      createdAt: '2025-01-01T00:00:00.000Z',
    })

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packs: [],
    })

    expect(snapshot.sites).toHaveLength(1)
    expect(snapshot.sites[0]).toMatchObject({
      name: 'example.com',
      url: SITE_URL,
      group: null,
    })

    const api = createStaticClient(snapshot)
    const listed = await api['sites.list']({})
    expect(listed.sites).toHaveLength(1)
    expect(listed.sites[0]?.url).toBe(SITE_URL)
  })

  it('keeps only matching-origin sites when multiple sites exist in storage', async () => {
    const storage = memoryStorage()
    await storage.scans.create(makeScan())
    await storage.sites.create({
      id: 'https%3A%2F%2Fexample.com',
      name: 'Custom Example',
      url: 'https://example.com',
      group: 'prod',
      createdAt: '2025-01-01T00:00:00.000Z',
    })
    await storage.sites.create({
      id: 'https%3A%2F%2Fghost.example.com',
      name: 'Ghost',
      url: 'https://ghost.example.com',
      group: null,
      createdAt: '2025-01-01T00:00:00.000Z',
    })

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packs: [],
    })

    expect(snapshot.sites.map(s => s.url)).toEqual(['https://example.com'])
    expect(snapshot.sites[0]?.name).toBe('Custom Example')
  })

  it('serves pack.summaries offline from cached snapshot packRuns', async () => {
    const api = makeClient()
    const summaries = await api['pack.summaries']({ scanId: SCAN_ID })
    const cwv = summaries.packs.find(p => p.name === 'cwv')
    expect(cwv).toEqual({
      name: 'cwv',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })
  })

  it('pre-runs unscoped and per-device packs for multi-device scans and serves device-scoped pack.run + pack.summaries offline', async () => {
    const storage = memoryStorage()
    const multiScan: Scan = {
      ...makeScan(),
      summary: {
        routes: 4,
        completed: 4,
        failed: 0,
        scoreAverage: 0.75,
        scoresByCategory: { performance: 0.75 },
        durationMs: 1234,
        devices: ['mobile', 'desktop'],
      },
    }
    const makeContract = (device: 'mobile' | 'desktop', lcp: number, perf: number): ReconciledReport => ({
      schemaVersion: 2,
      scanId: SCAN_ID,
      url: testUrl('https://example.com/'),
      device,
      metrics: {
        scorePerformance: perf,
        scoreAccessibility: 0.8,
        scoreSeo: 1,
        scoreBestPractices: 0.95,
        scoreAgenticBrowsing: null,
        lcp,
        cls: 0.01,
        inp: null,
        fcp: 1000,
        ttfb: null,
        tbt: 100,
        si: 1500,
      },
      categories: {},
      audits: {},
      provenance: {
        lighthouseVersion: '13.0.0',
        userAgent: null,
        capturedAt: '2025-01-01T00:01:00.000Z',
        benchmarkIndex: null,
        timingTotal: null,
        warnings: [],
        runtimeError: null,
        performanceSource: {
          _tag: 'lab',
          auditor: 'local',
          capturedAt: '2025-01-01T00:01:00.000Z',
        },
      },
      stackPacks: null,
      entities: null,
    })

    await storage.scans.create(multiScan)
    await storage.routes.putBatch(SCAN_ID, 'mobile', [
      {
        ...makeRoute('/', 0.4),
        device: 'mobile',
        lcp: 4800,
      },
    ])
    await storage.routes.putBatch(SCAN_ID, 'desktop', [
      {
        ...makeRoute('/', 0.95),
        device: 'desktop',
        lcp: 1100,
        reportBlobKey: `scans/${SCAN_ID}/reports/abc-desktop.json`,
      },
    ])
    await storage.blobs.put(
      `scans/${SCAN_ID}/reports/abc-mobile.contract.json`,
      new TextEncoder().encode(JSON.stringify(makeContract('mobile', 4800, 0.4))),
    )
    await storage.blobs.put(
      `scans/${SCAN_ID}/reports/abc-desktop.contract.json`,
      new TextEncoder().encode(JSON.stringify(makeContract('desktop', 1100, 0.95))),
    )

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packs: ['cwv', 'overview'],
    })

    const runNames = snapshot.packRuns.map(r => r.packName)
    expect(runNames).toContain('cwv')
    expect(runNames).toContain('cwv@mobile')
    expect(runNames).toContain('cwv@desktop')
    expect(runNames).toContain('overview')
    expect(runNames).toContain('overview@mobile')
    expect(runNames).toContain('overview@desktop')

    const api = createStaticClient(snapshot)
    const mobileCwv = await api['pack.run']({ scanId: SCAN_ID, pack: 'cwv', device: 'mobile' })
    expect(mobileCwv.cache).toBe('hit')
    expect((mobileCwv.report as { metrics: Array<{ p75: number }> }).metrics[0]?.p75).toBe(4800)

    const desktopCwv = await api['pack.run']({ scanId: SCAN_ID, pack: 'cwv', device: 'desktop' })
    expect(desktopCwv.cache).toBe('hit')
    expect((desktopCwv.report as { metrics: Array<{ p75: number }> }).metrics[0]?.p75).toBe(1100)

    const mobileSummaries = await api['pack.summaries']({ scanId: SCAN_ID, device: 'mobile' })
    expect(mobileSummaries.packs.find(p => p.name === 'cwv')).toMatchObject({ status: 'issues' })

    const desktopSummaries = await api['pack.summaries']({ scanId: SCAN_ID, device: 'desktop' })
    expect(desktopSummaries.packs.find(p => p.name === 'cwv')).toMatchObject({ status: 'clean' })
  })

  it('threads custom packRegistry into buildStaticSnapshot and serves custom packs offline', async () => {
    const customPack: Pack<{ routesAnalysed: number, findings: Array<{ severity: string }> }> = {
      name: 'custom-headers',
      description: 'Custom headers pack',
      version: '1.0.0',
      reportSchema: z.object({
        routesAnalysed: z.number(),
        findings: z.array(z.object({
          severity: z.string(),
        })),
      }),
      reconciler: async ctx => ({
        routesAnalysed: ctx.routes.length,
        findings: ctx.routes.map(() => ({ severity: 'critical' })),
      }),
      ui: { tab: 'Headers', icon: 'shield-check' },
    }
    const registry = createPackRegistry([customPack])
    const storage = memoryStorage()
    await storage.scans.create(makeScan())
    await storage.routes.putBatch(SCAN_ID, 'mobile', [
      makeRoute('/', 0.9),
      makeRoute('/about', 0.8),
    ])

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packRegistry: registry,
    })

    expect(snapshot.packRuns.map(r => r.packName)).toContain('custom-headers')

    // Works both with explicit registry and in the browser with snapshot alone.
    for (const api of [
      createStaticClient(snapshot, { packs: registry }),
      createStaticClient(snapshot),
    ]) {
      const listed = await api['pack.list']({})
      expect(listed.packs.map(p => p.name)).toContain('custom-headers')

      const run = await api['pack.run']({ scanId: SCAN_ID, pack: 'custom-headers' })
      expect(run.cache).toBe('hit')
      expect(run.report).toEqual({
        routesAnalysed: 2,
        findings: [
          { severity: 'critical' },
          { severity: 'critical' },
        ],
      })

      const summaries = await api['pack.summaries']({ scanId: SCAN_ID })
      expect(summaries.packs.find(p => p.name === 'custom-headers')).toEqual({
        name: 'custom-headers',
        status: 'issues',
        issueCount: 2,
        criticalCount: 2,
      })
    }
  })

  it('registers scoped third-party custom packs offline when built from snapshot packRuns', async () => {
    const scopedName = '@unlighthouse-pack/security-headers'
    const scopedPack: Pack<unknown> = {
      name: scopedName,
      description: 'Scoped custom check',
      version: '1.0.0',
      reportSchema: z.object({
        routesAnalysed: z.number(),
        findings: z.array(z.object({
          severity: z.string(),
        })),
      }),
      reconciler: async ctx => ({
        routesAnalysed: ctx.routes.length,
        findings: [],
      }),
      ui: { tab: 'Security', icon: 'shield-check' },
    }
    const registry = createPackRegistry([scopedPack])
    const storage = memoryStorage()
    await storage.scans.create(makeScan({
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.92,
        scoresByCategory: { performance: 0.92 },
        durationMs: 1234,
        devices: ['mobile', 'desktop'],
      },
    }))
    await storage.routes.putBatch(SCAN_ID, 'mobile', [
      makeRoute('/', 0.9),
    ])
    await storage.routes.putBatch(SCAN_ID, 'desktop', [
      {
        ...makeRoute('/', 0.95),
        device: 'desktop',
      },
    ])

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packRegistry: registry,
    })

    const api = createStaticClient(snapshot)
    const listed = await api['pack.list']({})
    expect(listed.packs.map(p => p.name)).toContain(scopedName)

    const run = await api['pack.run']({ scanId: SCAN_ID, pack: scopedName, device: 'desktop' })
    expect(run.cache).toBe('hit')
    expect(run.report).toEqual({ routesAnalysed: 1, findings: [] })
  })

  it('precomputes scan.categories and lazily fetches externalized blobUrls on demand', async () => {
    const storage = memoryStorage()
    const reportBlobKey = `scans/${SCAN_ID}/reports/root-mobile.json`
    const contractKey = `scans/${SCAN_ID}/reports/root-mobile.contract.json`
    const contract: ReconciledReport = {
      schemaVersion: 2,
      scanId: SCAN_ID,
      url: testUrl('https://example.com/'),
      device: 'mobile',
      metrics: {
        scorePerformance: 0.94,
        scoreAccessibility: 0.98,
        scoreSeo: 1,
        scoreBestPractices: 1,
        scoreAgenticBrowsing: null,
        lcp: 1400,
        cls: 0,
        inp: null,
        fcp: 900,
        ttfb: 45,
        tbt: 20,
        si: 1200,
      },
      categories: {
        performance: {
          score: 0.94,
          categoryScoreDisplayMode: 'gauge',
          auditRefs: [
            { id: 'largest-contentful-paint', weight: 25 },
          ],
        },
      },
      audits: {
        'largest-contentful-paint': {
          id: 'largest-contentful-paint',
          score: 0.95,
          scoreDisplayMode: 'numeric',
          numericValue: 1400,
          displayValue: '1.4 s',
          title: 'Largest Contentful Paint',
          description: null,
          severity: 'pass',
          metricSavings: null,
          items: null,
        },
      },
      provenance: {
        lighthouseVersion: '13.0.0',
        userAgent: null,
        capturedAt: '2025-01-01T00:01:00.000Z',
        benchmarkIndex: null,
        timingTotal: null,
        warnings: [],
        runtimeError: null,
        performanceSource: {
          _tag: 'lab',
          auditor: 'local',
          capturedAt: '2025-01-01T00:01:00.000Z',
        },
      },
      stackPacks: null,
      entities: null,
    }
    await storage.scans.create(makeScan())
    await storage.routes.putBatch(SCAN_ID, 'mobile', [
      {
        ...makeRoute('/', 0.94),
        reportBlobKey,
      },
    ])
    await storage.blobs.put(contractKey, new TextEncoder().encode(JSON.stringify(contract)))

    const snapshot = await buildStaticSnapshot({
      storage,
      scanId: SCAN_ID,
      config,
      packs: [],
    })
    expect(snapshot.categories?.[SCAN_ID]).toEqual([
      expect.objectContaining({ id: 'performance', passingCount: 1, failingCount: 0 }),
    ])

    // Simulate generateClient externalizing snapshot.blobs into static files.
    const externalFiles: Record<string, string> = {
      '/assets/blobs/root-mobile.json': snapshot.blobs[contractKey]!,
    }
    const externalSnapshot = {
      ...snapshot,
      blobs: {},
      blobUrls: { [contractKey]: '/assets/blobs/root-mobile.json' },
    }

    const fetchedUrls: string[] = []
    const api = createStaticClient(externalSnapshot, {
      fetchBlob: async (url) => {
        fetchedUrls.push(url)
        const json = externalFiles[url]
        return json
          ? new TextEncoder().encode(json)
          : null
      },
    })

    // Overview reads `scan.summary` (unscoped and device-scoped) and `scan.categories` with zero blob fetches.
    const summaryUnscoped = await api['scan.summary']({ scanId: SCAN_ID })
    expect(summaryUnscoped.categoryFractions?.performance).toEqual({ passing: 1, total: 1 })
    const summaryMobile = await api['scan.summary']({ scanId: SCAN_ID, device: 'mobile' })
    expect(summaryMobile.categoryFractions?.performance).toEqual({ passing: 1, total: 1 })
    const categories = await api['scan.categories']({ scanId: SCAN_ID })
    expect(categories.categories).toEqual([
      expect.objectContaining({ id: 'performance', passingCount: 1, failingCount: 0 }),
    ])
    expect(fetchedUrls).toEqual([])

    // Concurrent route.audits calls fetch the blob exactly once and cache it.
    const [auditsA, auditsB] = await Promise.all([
      api['route.audits']({ scanId: SCAN_ID, url: 'https://example.com/', device: 'mobile' }),
      api['route.audits']({ scanId: SCAN_ID, url: 'https://example.com/', device: 'mobile' }),
    ])
    expect(auditsA.audits.map(a => a.id)).toContain('largest-contentful-paint')
    expect(auditsB.audits.map(a => a.id)).toContain('largest-contentful-paint')
    expect(fetchedUrls).toEqual(['/assets/blobs/root-mobile.json'])

    // Subsequent call hits the in-memory cache without re-fetching.
    await api['route.audits']({ scanId: SCAN_ID, url: 'https://example.com/', device: 'mobile' })
    expect(fetchedUrls).toEqual(['/assets/blobs/root-mobile.json'])

    // Failed blob fetches degrade cleanly to missing blobs instead of rejecting the command.
    const failingApi = createStaticClient(externalSnapshot, {
      fetchBlob: async () => {
        throw new Error('offline network error')
      },
    })
    const degraded = await failingApi['route.audits']({ scanId: SCAN_ID, url: 'https://example.com/', device: 'mobile' })
    expect(degraded.audits).toEqual([])
  })
})
