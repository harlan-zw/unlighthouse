import { describe, expect, it } from 'vitest'
import { createScanProgressState } from '../app/features/scan/progress-state'

describe('live scan progress state', () => {
  it('hydrates crawler capabilities and progress snapshots on refresh', () => {
    const state = createScanProgressState()
    state.applyStatusSnapshot({
      status: 'scanning',
      discovered: 12,
      scanned: 5,
      failed: 0,
      total: 24,
      pausable: false,
    })
    state.applySummarySnapshot({
      routesScanned: 5,
      categoryAverages: { performance: 0.96 },
      distribution: { passing: 4, needsWork: 1, poor: 0 },
    } as Parameters<typeof state.applySummarySnapshot>[0])

    expect(state.pausable.value).toBe(false)
    expect(state.avgPerfScore.value).toBe(0.96)
    expect([state.passCount.value, state.needsWorkCount.value, state.poorCount.value]).toEqual([4, 1, 0])
  })

  it('uses the scanning event discovery count immediately', () => {
    const state = createScanProgressState()
    state.applyScanning({ scanId: 'scan-id', discovered: 7 } as Parameters<typeof state.applyScanning>[0])
    expect(state.discovered.value).toBe(7)
    expect(state.total.value).toBe(7)
  })

  it('tracks active audits across audit:before/audit:after and clears on terminal events', () => {
    const state = createScanProgressState()
    state.applyAuditBefore({
      scanId: 'scan-1',
      url: 'https://example.com/pricing',
      auditor: 'riplh',
      layer: 'browser',
      device: 'mobile',
    } as Parameters<typeof state.applyAuditBefore>[0])
    state.applyAuditBefore({
      scanId: 'scan-1',
      url: 'https://example.com/about',
      auditor: 'riplh',
      layer: 'static',
      device: 'desktop',
    } as Parameters<typeof state.applyAuditBefore>[0])

    expect(state.activeAudits.value).toHaveLength(2)
    expect(state.activeAudits.value[0]?.layer).toBe('browser')

    state.applyAuditAfter({
      scanId: 'scan-1',
      url: 'https://example.com/pricing',
      auditor: 'riplh',
      durationMs: 2150,
      ok: true,
      layer: 'browser',
      device: 'mobile',
    } as Parameters<typeof state.applyAuditAfter>[0])

    expect(state.activeAudits.value).toHaveLength(1)
    expect(state.activeAudits.value[0]?.url).toBe('https://example.com/about')

    state.applyComplete({
      scanId: 'scan-1',
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.9,
        scoresByCategory: {},
        durationMs: 3000,
      },
    } as Parameters<typeof state.applyComplete>[0])
    expect(state.activeAudits.value).toHaveLength(0)
  })

  it('accounts for skipped and failed counts in remaining and etaMs, and freezes timers when paused', () => {
    const state = createScanProgressState()
    const startedAt = new Date(Date.now() - 10_000).toISOString()
    state.prepareStartedScan('scan-1' as Parameters<typeof state.prepareStartedScan>[0], 'https://example.com', startedAt)
    state.applyProgress({
      scanId: 'scan-1',
      discovered: 10,
      scanned: 4,
      failed: 1,
      skipped: 2,
      // Core sets total to (discovered - skipped) * devices = 8.
      total: 8,
    } as Parameters<typeof state.applyProgress>[0])

    expect(state.skipped.value).toBe(2)
    expect(state.remaining.value).toBe(3)
    expect(state.etaMs.value).not.toBeNull()
    expect(state.etaMs.value!).toBeGreaterThan(0)
    expect(state.etaMs.value!).toBeLessThan(10_000)

    state.applyPaused()
    expect(state.status.value).toBe('paused')
    expect(state.etaMs.value).toBeNull()
    const frozenElapsed = state.getElapsedMs(Date.now() + 60_000)
    expect(frozenElapsed).not.toBeNull()
    expect(frozenElapsed!).toBeLessThan(15_000)
  })

  it('records layer, durationMs, and failed routes in recentRoutes without snapshot clobbering live WS scores', () => {
    const state = createScanProgressState()
    state.applyCreated({
      scanId: 'scan-1',
      site: 'https://example.com',
      startedAt: '2026-08-10T00:00:00.000Z',
    } as Parameters<typeof state.applyCreated>[0])

    state.applyAuditAfter({
      scanId: 'scan-1',
      url: 'https://example.com/fast',
      auditor: 'riplh',
      durationMs: 420,
      ok: true,
      layer: 'static',
      device: 'mobile',
    } as Parameters<typeof state.applyAuditAfter>[0])

    state.applyRouteComplete({
      scanId: 'scan-1',
      url: 'https://example.com/fast',
      device: 'mobile',
      metrics: {
        url: 'https://example.com/fast',
        path: '/fast',
        routeName: null,
        scorePerformance: 0.92,
        scoreAccessibility: 1,
        scoreSeo: 1,
        scoreBestPractices: 1,
        lcp: 1200,
        cls: 0.01,
        inp: null,
        fcp: 800,
        ttfb: 120,
        tbt: 20,
        si: 1000,
        lighthouseVersion: '13.0.0',
        capturedAt: '2026-08-10T00:00:05.000Z',
      },
    } as Parameters<typeof state.applyRouteComplete>[0])

    state.applyRouteFailed({
      scanId: 'scan-1',
      url: 'https://example.com/broken',
      device: 'mobile',
      error: { code: 'NAV_TIMEOUT', message: 'Navigation timed out' },
    } as Parameters<typeof state.applyRouteFailed>[0])

    expect(state.recentRoutes.value).toHaveLength(2)
    expect(state.recentRoutes.value[0]).toMatchObject({
      url: 'https://example.com/broken',
      status: 'failed',
      errorCode: 'NAV_TIMEOUT',
      errorMessage: 'Navigation timed out',
    })
    expect(state.recentRoutes.value[1]).toMatchObject({
      url: 'https://example.com/fast',
      status: 'complete',
      layer: 'static',
      durationMs: 420,
      score: 0.92,
    })

    // Snapshot during active WS scan must not overwrite live WS scoreSum/scoreCount.
    state.applySummarySnapshot({
      routesScanned: 1,
      categoryAverages: { performance: 0.5 },
      distribution: { passing: 0, needsWork: 1, poor: 0 },
    } as Parameters<typeof state.applySummarySnapshot>[0])

    expect(state.avgPerfScore.value).toBe(0.92)
    expect(state.passCount.value).toBe(1)
  })

  it('sorts routes snapshot by capturedAt descending and preserves capturedAt timestamps', () => {
    const state = createScanProgressState()
    state.applyRoutesSnapshot({
      total: 2,
      page: 1,
      pageSize: 50,
      items: [
        {
          url: 'https://example.com/older',
          path: '/older',
          device: 'mobile',
          scorePerformance: 0.7,
          capturedAt: '2026-08-10T00:01:00.000Z',
          executionLayer: 'static',
          timingMs: 180,
        },
        {
          url: 'https://example.com/newer',
          path: '/newer',
          device: 'mobile',
          scorePerformance: 0.95,
          capturedAt: '2026-08-10T00:02:00.000Z',
          executionLayer: 'browser',
          timingMs: 2400,
        },
      ],
    } as unknown as Parameters<typeof state.applyRoutesSnapshot>[0])

    expect(state.recentRoutes.value.map(r => r.url)).toEqual([
      'https://example.com/newer',
      'https://example.com/older',
    ])
    expect(state.recentRoutes.value[0]?.timestamp).toBe(Date.parse('2026-08-10T00:02:00.000Z'))
    expect(state.recentRoutes.value[0]?.layer).toBe('browser')
    expect(state.recentRoutes.value[0]?.durationMs).toBe(2400)
  })

  it('omits terminal log tracking while keeping live scan state intact', () => {
    const state = createScanProgressState()
    expect('logs' in state).toBe(false)
    expect('addLog' in state).toBe(false)
    expect('applyLog' in state).toBe(false)
  })
})
