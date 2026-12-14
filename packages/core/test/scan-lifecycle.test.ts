import type { HookMap } from '@unlighthouse/contracts/hooks'
import type { ScanRoute } from '@unlighthouse/contracts/types/atoms'
import type { CreateScanLifecycleOptions } from '@unlighthouse/core/runtime'
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import { createScanLifecycle } from '@unlighthouse/core/runtime'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { describe, expect, it } from 'vitest'

function fixture() {
  const storage = memoryStorage()
  const events: Array<{ event: keyof HookMap, payload: unknown }> = []
  const emit: CreateScanLifecycleOptions['emit'] = async (event, payload) => {
    events.push({ event, payload })
  }
  const startedAtMs = Date.now() - 100
  const scanId = parseScanId('scan_lifecycle00000000000000000')
  const lifecycle = createScanLifecycle({
    storage,
    config: { site: 'https://example.com/docs' },
    emit,
    scan: {
      scanId,
      site: 'https://example.com/docs',
      devices: ['mobile'],
      mode: 'site',
      startedAt: new Date(startedAtMs).toISOString(),
      startedAtMs,
      ciBuild: { branch: 'main', hash: 'abc123', message: 'test' },
    },
  })
  return { storage, events, scanId, lifecycle }
}

function scoredRoute(scanId: ReturnType<typeof parseScanId>): ScanRoute {
  return {
    scanId,
    url: 'https://example.com/docs',
    path: '/docs',
    routeName: null,
    device: 'mobile',
    scorePerformance: 0.9,
    scoreAccessibility: 0.8,
    scoreSeo: 1,
    scoreBestPractices: 0.95,
    scoreAgenticBrowsing: null,
    lcp: 1200,
    cls: 0.01,
    inp: null,
    fcp: 1000,
    ttfb: 100,
    tbt: 50,
    si: 1100,
    lighthouseVersion: '13.4.0',
    capturedAt: '2026-08-10T00:00:00.000Z',
    lhrBlobKey: null,
  }
}

describe('scan lifecycle', () => {
  it('owns site association, status/progress persistence, and hook emission', async () => {
    const { storage, events, scanId, lifecycle } = fixture()

    await lifecycle.create()
    await lifecycle.create()
    await lifecycle.discovering()
    await lifecycle.scanning(2)
    await lifecycle.progress({
      discovered: 2,
      scanned: 1,
      failed: 0,
      total: 2,
    })
    await lifecycle.pause()
    await lifecycle.pause()
    await lifecycle.resume()

    expect(await storage.sites.get(encodeURIComponent('https://example.com'))).toMatchObject({
      name: 'example.com',
      url: 'https://example.com',
    })
    expect(await storage.scans.get(scanId)).toMatchObject({
      siteId: encodeURIComponent('https://example.com'),
      mode: 'site',
      device: 'mobile',
      status: 'scanning',
      ciBranch: 'main',
      ciCommit: 'abc123',
      summary: {
        routes: 2,
        completed: 1,
        failed: 0,
        devices: ['mobile'],
      },
    })
    expect(events.map(event => event.event)).toEqual([
      'scan:created',
      'scan:started',
      'scan:discovering',
      'scan:scanning',
      'scan:progress',
      'scan:paused',
      'scan:resumed',
    ])
  })

  it('finalizes idempotently through the shared core aggregation path', async () => {
    const { storage, events, scanId, lifecycle } = fixture()
    await lifecycle.create()
    await lifecycle.scanning(0)

    const first = await lifecycle.complete({ discovered: 0, scanned: 0, failed: 0 })
    const second = await lifecycle.complete({ discovered: 0, scanned: 0, failed: 0 })

    expect(second).toEqual(first)
    expect(await storage.scans.get(scanId)).toMatchObject({ status: 'complete', summary: first })
    expect(events.filter(event => event.event === 'scan:complete')).toHaveLength(1)
  })

  it('keeps terminal cancellation and error transitions idempotent', async () => {
    const cancelled = fixture()
    await cancelled.lifecycle.create()
    await cancelled.lifecycle.scanning(1)
    await cancelled.lifecycle.cancel('user requested')
    await cancelled.lifecycle.cancel('duplicate')
    await cancelled.lifecycle.fail(new Error('late error'))

    expect(await cancelled.storage.scans.get(cancelled.scanId)).toMatchObject({ status: 'cancelled' })
    expect(cancelled.events.filter(event => event.event === 'scan:cancelled')).toHaveLength(1)
    expect(cancelled.events.some(event => event.event === 'scan:error')).toBe(false)

    const failed = fixture()
    await failed.lifecycle.create()
    await failed.lifecycle.fail(new Error('scheduler failed'))
    await failed.lifecycle.fail(new Error('duplicate'))

    expect(await failed.storage.scans.get(failed.scanId)).toMatchObject({ status: 'error' })
    expect(failed.events.filter(event => event.event === 'scan:error')).toHaveLength(1)
  })

  it('persists a scored partial summary from actual audited rows on cancellation', async () => {
    const cancelled = fixture()
    await cancelled.lifecycle.create()
    await cancelled.lifecycle.scanning(214)
    await cancelled.lifecycle.progress({
      discovered: 214,
      scanned: 13,
      failed: 0,
      total: 214,
    })
    await cancelled.storage.routes.putBatch(cancelled.scanId, 'mobile', [
      scoredRoute(cancelled.scanId),
    ])

    await cancelled.lifecycle.cancel('user requested')

    const persisted = await cancelled.storage.scans.get(cancelled.scanId)
    expect(persisted).toMatchObject({
      status: 'cancelled',
      summary: {
        routes: 214,
        completed: 1,
        failed: 0,
        scoresByCategory: {
          'performance': 0.9,
          'accessibility': 0.8,
          'seo': 1,
          'best-practices': 0.95,
        },
      },
    })
    expect(persisted?.summary?.scoreAverage).toBeCloseTo(0.9125)
  })

  it('does not let progress() overwrite paused or terminal scan states', async () => {
    // Paused scan stays paused on default progress() call.
    const paused = fixture()
    await paused.lifecycle.create()
    await paused.lifecycle.scanning(4)
    await paused.lifecycle.pause()
    await paused.lifecycle.progress({
      discovered: 4,
      scanned: 2,
      failed: 0,
      total: 4,
    })
    expect((await paused.storage.scans.get(paused.scanId))?.status).toBe('paused')

    // Complete scan stays complete and retains its scored summary.
    const completed = fixture()
    await completed.lifecycle.create()
    await completed.lifecycle.scanning(1)
    await completed.storage.routes.putBatch(completed.scanId, 'mobile', [
      scoredRoute(completed.scanId),
    ])
    const finalSummary = await completed.lifecycle.complete({ discovered: 1, scanned: 1, failed: 0 })
    const progressBeforeComplete = completed.events.filter(e => e.event === 'scan:progress').length
    await completed.lifecycle.progress({
      discovered: 1,
      scanned: 1,
      failed: 0,
      total: 1,
    })
    expect(await completed.storage.scans.get(completed.scanId)).toMatchObject({
      status: 'complete',
      summary: finalSummary,
    })
    expect(completed.events.filter(e => e.event === 'scan:progress')).toHaveLength(progressBeforeComplete)

    // Cancelled scan stays cancelled and emits no scan:progress.
    const cancelled = fixture()
    await cancelled.lifecycle.create()
    await cancelled.lifecycle.scanning(2)
    await cancelled.lifecycle.cancel('stop')
    await cancelled.lifecycle.progress({
      discovered: 2,
      scanned: 1,
      failed: 0,
      total: 2,
    })
    expect((await cancelled.storage.scans.get(cancelled.scanId))?.status).toBe('cancelled')
    expect(cancelled.events.some(e => e.event === 'scan:progress')).toBe(false)

    // Errored scan stays error and emits no scan:progress.
    const failed = fixture()
    await failed.lifecycle.create()
    await failed.lifecycle.scanning(2)
    await failed.lifecycle.fail(new Error('boom'))
    await failed.lifecycle.progress({
      discovered: 2,
      scanned: 1,
      failed: 1,
      total: 2,
    })
    expect((await failed.storage.scans.get(failed.scanId))?.status).toBe('error')
    expect(failed.events.some(e => e.event === 'scan:progress')).toBe(false)
  })

  it('does not let complete() / finalizeScan() overwrite cancelled or error states', async () => {
    const cancelled = fixture()
    await cancelled.lifecycle.create()
    await cancelled.lifecycle.scanning(1)
    await cancelled.storage.routes.putBatch(cancelled.scanId, 'mobile', [
      scoredRoute(cancelled.scanId),
    ])
    await cancelled.lifecycle.cancel('user cancelled')

    await cancelled.lifecycle.complete({ discovered: 1, scanned: 1, failed: 0 })
    expect((await cancelled.storage.scans.get(cancelled.scanId))?.status).toBe('cancelled')
    expect(cancelled.events.some(e => e.event === 'scan:complete')).toBe(false)
    expect(await cancelled.storage.packRuns.listForScan(cancelled.scanId)).toEqual([])

    const failed = fixture()
    await failed.lifecycle.create()
    await failed.lifecycle.scanning(1)
    await failed.lifecycle.fail(new Error('fatal'))

    await failed.lifecycle.complete({ discovered: 1, scanned: 0, failed: 1 })
    expect((await failed.storage.scans.get(failed.scanId))?.status).toBe('error')
    expect(failed.events.some(e => e.event === 'scan:complete')).toBe(false)
  })
})
