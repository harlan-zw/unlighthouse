// D-029: query.routes is the cross-scan query surface. Two bugs surfaced
// after the matrix-scan runtime landed:
//
//   1. The scanId-scoped branch ignored input.device and returned every
//      (url, device) row in a matrix scan even when the caller asked for
//      just one form-factor.
//   2. The projection branch dropped the device field. Matrix rows then
//      lost the only thing distinguishing them on the wire — two rows
//      with the same URL but different device, indistinguishable.

import type { ScanId, Storage } from '@unlighthouse/contracts'
import { createUnlighthouseCore } from '@unlighthouse/core'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { createMockAuditor } from '@unlighthouse/core/auditors/mock'
import { parallelMapCrawler } from '@unlighthouse/core/crawlers'
import { manualSeeds } from '@unlighthouse/core/seeds'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { beforeAll, describe, expect, it } from 'vitest'
import { testConfig, testHandlerCtx } from '../../../test/helpers/contracts'

const queryRoutes = createHandlers()['query.routes']

async function runMatrixScan(storage: Storage): Promise<ScanId> {
  const core = createUnlighthouseCore({
    config: testConfig({ site: 'http://example.com' }),
    auditor: createMockAuditor(),
    seeds: manualSeeds({
      urls: ['http://example.com/'],
    }),
    crawler: parallelMapCrawler({ concurrency: 1 }),
    storage,
  })
  const session = core.run({
    overrides: {
      device: ['mobile', 'desktop'],
    },
  })
  await session.done
  return session.scanId
}

describe('query.routes honours input.device', () => {
  let storage: Storage
  let scanId: ScanId

  beforeAll(async () => {
    storage = memoryStorage()
    scanId = await runMatrixScan(storage)
  })

  it('scanId-scoped: no device → both rows', async () => {
    const out = await queryRoutes.run(
      { scanId, page: 1, pageSize: 50 },
      testHandlerCtx(storage),
    )
    expect(out.total).toBe(2)
    expect(out.items.map(r => r.device).sort()).toEqual(['desktop', 'mobile'])
  })

  it('scanId-scoped: device filter narrows to one row', async () => {
    const out = await queryRoutes.run(
      {
        scanId,
        device: 'desktop',
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.total).toBe(1)
    expect(out.items[0].device).toBe('desktop')
    expect(out.items[0].scorePerformance).toBe(0.98)
  })

  it('projection preserves the device field so matrix rows stay distinguishable', async () => {
    const out = await queryRoutes.run(
      {
        scanId,
        projection: ['lcp'],
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.items).toHaveLength(2)
    // Both rows carry device; projection didn't strip it.
    for (const r of out.items)
      expect(r.device).toMatch(/^(mobile|desktop)$/)
    // Same URL but different device — the only thing distinguishing them
    // is the device field, so dropping it would have collapsed the wire.
    expect(out.items[0].url).toBe(out.items[1].url)
    expect(out.items[0].device).not.toBe(out.items[1].device)
  })

  it('projection preserves auditor, execution provenance columns, routeName, capturedAt, and screenshotBlobKey', async () => {
    const customStorage = memoryStorage()
    const customScanId = scanId
    await customStorage.scans.create({
      scanId: customScanId,
      siteId: null,
      site: 'http://example.com' as never,
      mode: 'site',
      device: 'mobile',
      status: 'complete',
      startedAt: '2026-01-01T00:00:00.000Z',
      completedAt: '2026-01-01T00:01:00.000Z',
      ciBranch: null,
      ciCommit: null,
      ciCommitMessage: null,
      summary: null,
    })
    await customStorage.routes.putBatch(customScanId, 'mobile', [
      {
        url: 'http://example.com/projected' as never,
        path: '/projected',
        routeName: 'blog-post',
        scorePerformance: 0.91,
        scoreAccessibility: 0.95,
        scoreSeo: 1,
        scoreBestPractices: 0.9,
        lcp: 1400,
        cls: 0.02,
        inp: 80,
        fcp: 900,
        ttfb: 120,
        tbt: 40,
        si: 1300,
        lighthouseVersion: '13.7.0',
        auditor: 'riplh',
        executionLayer: 'hybrid-deduped',
        timingMs: 32.5,
        warningsCount: 2,
        hasRuntimeError: true,
        capturedAt: '2026-01-01T00:00:30.000Z',
        screenshotBlobKey: 'scans/x/screenshots/p.webp',
      },
    ])

    const out = await queryRoutes.run(
      {
        scanId: customScanId,
        projection: ['lcp'],
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(customStorage),
    )

    expect(out.items[0]).toMatchObject({
      auditor: 'riplh',
      executionLayer: 'hybrid-deduped',
      timingMs: 32.5,
      warningsCount: 2,
      hasRuntimeError: true,
      routeName: 'blog-post',
      capturedAt: '2026-01-01T00:00:30.000Z',
      screenshotBlobKey: 'scans/x/screenshots/p.webp',
      lcp: 1400,
      cls: null,
    })
  })

  it('cross-scan: device=desktop returns desktop rows from multi-device scans whose primary scan.device is mobile', async () => {
    const out = await queryRoutes.run(
      {
        site: 'http://example.com' as never,
        device: 'desktop',
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )
    expect(out.total).toBe(1)
    expect(out.items).toHaveLength(1)
    expect(out.items[0].device).toBe('desktop')
    expect(out.items[0].scanId).toBe(scanId)
  })

  it('throws INPUT_INVALID on invalid urlPattern regex in both single-scan and cross-scan paths', async () => {
    await expect(queryRoutes.run(
      {
        scanId,
        urlPattern: '[unclosed',
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )).rejects.toMatchObject({ code: 'INPUT_INVALID' })

    await expect(queryRoutes.run(
      {
        site: 'http://example.com' as never,
        urlPattern: '(unclosed',
        page: 1,
        pageSize: 50,
      },
      testHandlerCtx(storage),
    )).rejects.toMatchObject({ code: 'INPUT_INVALID' })
  })
})
