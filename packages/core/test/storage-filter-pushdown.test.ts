// Filter / sort push-down to storage. The drizzle + memory adapters now
// implement the RouteListQuery `filter` and `sort` fields directly, so
// scan.results / query.routes don't have to pull every row over the wire
// just to filter in JS. Behaviour is identical between the two adapters.
//
// This test exercises the memory adapter (no native deps in CI) and
// asserts the same shape the SQL path produces.

import type { ExtractedMetrics, Storage } from '@unlighthouse/contracts'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { beforeEach, describe, expect, it } from 'vitest'
import { testHandlerCtx, testScanId, testUrl } from '../../../test/helpers/contracts'

const handlers = createHandlers()
const queryRoutes = handlers['query.routes']
const scanResults = handlers['scan.results']

const SCAN = testScanId('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa')

function makeMetric(url: string, partial: Partial<{
  scorePerformance: number
  lcp: number
  cls: number
}> = {}): ExtractedMetrics {
  return {
    url: testUrl(url),
    path: new URL(url).pathname,
    routeName: null,
    scorePerformance: partial.scorePerformance ?? 0.5,
    scoreAccessibility: 0.8,
    scoreSeo: 0.9,
    scoreBestPractices: 0.85,
    lcp: partial.lcp ?? 1500,
    cls: partial.cls ?? 0.05,
    inp: 100,
    fcp: 900,
    ttfb: 200,
    tbt: 50,
    si: 1200,
    lighthouseVersion: '12.0.0',
    capturedAt: new Date().toISOString(),
  }
}

async function seedStorage(storage: Storage): Promise<void> {
  await storage.scans.create({
    scanId: SCAN,
    site: testUrl('http://example.com'),
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt: new Date().toISOString(),
    completedAt: null,
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
  })
  await storage.routes.putBatch(SCAN, 'mobile', [
    makeMetric('http://example.com/fast', { scorePerformance: 0.95, lcp: 800 }),
    makeMetric('http://example.com/medium', { scorePerformance: 0.6, lcp: 2200 }),
    makeMetric('http://example.com/slow', { scorePerformance: 0.3, lcp: 4500 }),
    makeMetric('http://example.com/about', { scorePerformance: 0.9, lcp: 1100 }),
  ])
}

describe('storage filter push-down', () => {
  let storage: Storage
  beforeEach(async () => {
    storage = memoryStorage()
    await seedStorage(storage)
  })

  it('scan.results minScore narrows the row set + counts the filtered total', async () => {
    const out = await scanResults.run(
      {
        scanId: SCAN,
        filter: {
          minScore: { performance: 0.9 },
        },
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items.map(r => r.url).sort()).toEqual([
      'http://example.com/about',
      'http://example.com/fast',
    ])
    // total reflects the filtered set — not the raw 4 rows.
    expect(out.total).toBe(2)
  })

  it('scan.results maxMetric filters + ignores null columns', async () => {
    const out = await scanResults.run(
      {
        scanId: SCAN,
        filter: {
          maxMetric: { lcp: 1500 },
        },
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items.map(r => r.url).sort()).toEqual([
      'http://example.com/about',
      'http://example.com/fast',
    ])
  })

  it('scan.results sort is applied at the storage layer', async () => {
    const out = await scanResults.run(
      {
        scanId: SCAN,
        sort: 'lcp-asc',
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items.map(r => r.url)).toEqual([
      'http://example.com/fast', // 800
      'http://example.com/about', // 1100
      'http://example.com/medium', // 2200
      'http://example.com/slow', // 4500
    ])
  })

  it('scan.results pagination is post-filter (correct totals + page slice)', async () => {
    // Asking for page 2 of size 1 of the lcp-asc sort should return /about
    // (second smallest LCP). Total stays at 4 (no filter); pagination is on
    // top of the ordered set.
    const out = await scanResults.run(
      {
        scanId: SCAN,
        sort: 'lcp-asc',
        page: 2,
        pageSize: 1,
      },
      testHandlerCtx(storage),
    )
    expect(out.total).toBe(4)
    expect(out.items).toHaveLength(1)
    expect(out.items[0].url).toBe('http://example.com/about')
  })

  it('scan.results urlPattern (literal) pushes to storage', async () => {
    const out = await scanResults.run(
      {
        scanId: SCAN,
        filter: { urlPattern: '/medium' },
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items.map(r => r.url)).toEqual(['http://example.com/medium'])
  })

  it('scan.results urlPattern (regex) falls back to JS after storage returns', async () => {
    // `^http://example\.com/(fast|slow)$` is a real regex — the handler
    // detects this and skips storage's substring path, applying the regex
    // on the returned page.
    const out = await scanResults.run(
      {
        scanId: SCAN,
        filter: { urlPattern: '^http://example\\.com/(fast|slow)$' },
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items.map(r => r.url).sort()).toEqual([
      'http://example.com/fast',
      'http://example.com/slow',
    ])
  })

  it('query.routes single-scan path uses storage push-down', async () => {
    const out = await queryRoutes.run(
      {
        scanId: SCAN,
        filter: {
          minScore: { performance: 0.8 },
        },
        sort: 'score-desc',
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items.map(r => r.url)).toEqual([
      'http://example.com/fast', // 0.95
      'http://example.com/about', // 0.9
    ])
    expect(out.total).toBe(2)
  })

  it('supports agentic-browsing minScore filter and all 18 RouteSort values in both Drizzle SQLite and memory storage', async () => {
    const { drizzleStorage, INIT_SQL_STATEMENTS } = await import('@unlighthouse/core/storage/drizzle')
    const Database = (await import('better-sqlite3')).default
    const { drizzle } = await import('drizzle-orm/better-sqlite3')

    const sqlite = new Database(':memory:')
    for (const statement of INIT_SQL_STATEMENTS) {
      try {
        sqlite.exec(statement)
      }
      catch (err) {
        if (!(err instanceof Error && /duplicate column name/i.test(err.message)))
          throw err
      }
    }
    const db = drizzle(sqlite)
    const drizzleRows = drizzleStorage({ driver: db })
    const drizzleStore: Storage = { scans: drizzleRows.scans, routes: drizzleRows.routes, blobs: memoryStorage().blobs }
    const memStore = memoryStorage()

    const rows: ExtractedMetrics[] = [
      {
        ...makeMetric('http://example.com/a', { scorePerformance: 0.9, lcp: 1000, cls: 0.02 }),
        scoreAgenticBrowsing: 0.95,
        fcp: 500,
        tbt: 20,
        ttfb: 100,
        si: 900,
        inp: 50,
        capturedAt: '2026-01-01T00:00:01.000Z',
      },
      {
        ...makeMetric('http://example.com/b', { scorePerformance: 0.4, lcp: 3000, cls: 0.25 }),
        scoreAgenticBrowsing: 0.4,
        fcp: 1500,
        tbt: 400,
        ttfb: 600,
        si: 3000,
        inp: 350,
        capturedAt: '2026-01-01T00:00:02.000Z',
      },
    ]

    for (const store of [drizzleStore, memStore]) {
      await store.scans.create({
        scanId: SCAN,
        site: testUrl('http://example.com'),
        mode: 'site',
        device: 'mobile',
        status: 'complete',
        startedAt: '2026-01-01T00:00:00.000Z',
        completedAt: null,
        ciBranch: null,
        ciCommit: null,
        ciCommitMessage: null,
      })
      await store.routes.putBatch(SCAN, 'mobile', rows)

      // agentic-browsing minScore filter
      const filtered = await store.routes.listForScan(SCAN, {
        filter: {
          minScore: { 'agentic-browsing': 0.8 },
        },
      })
      expect(filtered.items.map(r => r.url)).toEqual(['http://example.com/a'])
      expect(filtered.total).toBe(1)

      // All 18 RouteSort values
      const ascSorts = [
        'score-asc',
        'lcp-asc',
        'cls-asc',
        'fcp-asc',
        'tbt-asc',
        'ttfb-asc',
        'si-asc',
        'inp-asc',
      ] as const
      const descSorts = [
        'score-desc',
        'lcp-desc',
        'cls-desc',
        'fcp-desc',
        'tbt-desc',
        'ttfb-desc',
        'si-desc',
        'inp-desc',
      ] as const

      for (const sort of ascSorts) {
        const res = await store.routes.listForScan(SCAN, { sort })
        const expected = sort === 'score-asc'
          ? ['http://example.com/b', 'http://example.com/a']
          : ['http://example.com/a', 'http://example.com/b']
        expect(res.items.map(r => r.url), `${sort}`).toEqual(expected)
      }
      for (const sort of descSorts) {
        const res = await store.routes.listForScan(SCAN, { sort })
        const expected = sort === 'score-desc'
          ? ['http://example.com/a', 'http://example.com/b']
          : ['http://example.com/b', 'http://example.com/a']
        expect(res.items.map(r => r.url), `${sort}`).toEqual(expected)
      }

      expect((await store.routes.listForScan(SCAN, { sort: 'url-asc' })).items.map(r => r.url))
        .toEqual(['http://example.com/a', 'http://example.com/b'])
      expect((await store.routes.listForScan(SCAN, { sort: 'capturedAt-desc' })).items.map(r => r.url))
        .toEqual(['http://example.com/b', 'http://example.com/a'])
    }
  })

  it('escapes SQL LIKE wildcards (%, _, \\) for literal urlPattern in Drizzle SQLite and memory storage', async () => {
    const { drizzleStorage, INIT_SQL_STATEMENTS } = await import('@unlighthouse/core/storage/drizzle')
    const Database = (await import('better-sqlite3')).default
    const { drizzle } = await import('drizzle-orm/better-sqlite3')

    const sqlite = new Database(':memory:')
    for (const statement of INIT_SQL_STATEMENTS) {
      try {
        sqlite.exec(statement)
      }
      catch (err) {
        if (!(err instanceof Error && /duplicate column name/i.test(err.message)))
          throw err
      }
    }
    const db = drizzle(sqlite)
    const drizzleRows = drizzleStorage({ driver: db })
    const drizzleStore: Storage = {
      ...memoryStorage(),
      scans: drizzleRows.scans,
      routes: drizzleRows.routes,
    }
    const memStore = memoryStorage()

    const rows: ExtractedMetrics[] = [
      makeMetric('http://example.com/foo_bar'),
      makeMetric('http://example.com/fooXbar'),
      makeMetric('http://example.com/sale-50%25'),
      makeMetric('http://example.com/sale-50-off'),
    ]

    for (const store of [drizzleStore, memStore]) {
      await store.scans.create({
        scanId: SCAN,
        site: testUrl('http://example.com'),
        mode: 'site',
        device: 'mobile',
        status: 'complete',
        startedAt: '2026-01-01T00:00:00.000Z',
        completedAt: null,
        ciBranch: null,
        ciCommit: null,
        ciCommitMessage: null,
      })
      await store.routes.putBatch(SCAN, 'mobile', rows)

      const underscoreRes = await queryRoutes.run(
        {
          scanId: SCAN,
          urlPattern: '/foo_bar',
          page: 1,
          pageSize: 50,
        },
        testHandlerCtx(store),
      )
      expect(underscoreRes.items.map(r => r.url)).toEqual(['http://example.com/foo_bar'])
      expect(underscoreRes.total).toBe(1)

      const percentRes = await queryRoutes.run(
        {
          scanId: SCAN,
          urlPattern: '50%25',
          page: 1,
          pageSize: 50,
        },
        testHandlerCtx(store),
      )
      expect(percentRes.items.map(r => r.url)).toEqual(['http://example.com/sale-50%25'])
      expect(percentRes.total).toBe(1)

      const barePercentRes = await queryRoutes.run(
        {
          scanId: SCAN,
          urlPattern: '50%',
          page: 1,
          pageSize: 50,
        },
        testHandlerCtx(store),
      )
      expect(barePercentRes.items.map(r => r.url)).toEqual(['http://example.com/sale-50%25'])
      expect(barePercentRes.total).toBe(1)
    }
  })

  it('applies pagination after regex urlPattern filtering in query.routes and scan.results', async () => {
    const pattern = '^http://example\\.com/(fast|slow)$'

    const page1 = await queryRoutes.run(
      {
        scanId: SCAN,
        urlPattern: pattern,
        sort: 'url-asc',
        page: 1,
        pageSize: 1,
      },
      testHandlerCtx(storage),
    )
    expect(page1.total).toBe(2)
    expect(page1.items.map(r => r.url)).toEqual(['http://example.com/fast'])

    const page2 = await queryRoutes.run(
      {
        scanId: SCAN,
        urlPattern: pattern,
        sort: 'url-asc',
        page: 2,
        pageSize: 1,
      },
      testHandlerCtx(storage),
    )
    expect(page2.total).toBe(2)
    expect(page2.items.map(r => r.url)).toEqual(['http://example.com/slow'])

    const scanPage1 = await scanResults.run(
      {
        scanId: SCAN,
        filter: { urlPattern: pattern },
        sort: 'url-asc',
        page: 1,
        pageSize: 1,
      },
      testHandlerCtx(storage),
    )
    expect(scanPage1.total).toBe(2)
    expect(scanPage1.items.map(r => r.url)).toEqual(['http://example.com/fast'])

    const scanPage2 = await scanResults.run(
      {
        scanId: SCAN,
        filter: { urlPattern: pattern },
        sort: 'url-asc',
        page: 2,
        pageSize: 1,
      },
      testHandlerCtx(storage),
    )
    expect(scanPage2.total).toBe(2)
    expect(scanPage2.items.map(r => r.url)).toEqual(['http://example.com/slow'])
  })

  it('scan.results rejects invalid urlPattern regex with INPUT_INVALID', async () => {
    await expect(scanResults.run(
      {
        scanId: SCAN,
        filter: { urlPattern: '[invalid' },
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )).rejects.toMatchObject({ code: 'INPUT_INVALID' })
  })
})
