import type { ScanId } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import { createScanEventStream, eventColor, formatEventSummary } from '../app/features/scan/event-stream'

describe('scan event stream', () => {
  it('preserves the event envelope timestamp during replay and supports initialFollow', async () => {
    const timestamp = '2026-08-10T02:15:30.000Z'
    const stream = createScanEventStream({
      scanId: 'scan-id' as ScanId,
      initialFollow: true,
      requestFrame: callback => callback(),
      async* tailEvents() {
        yield {
          event: 'scan:complete',
          payload: { scanId: 'scan-id' },
          timestamp,
        }
      },
    })

    expect(stream.follow.value).toBe(true)
    stream.startStream()
    await new Promise(resolve => setTimeout(resolve, 0))
    expect(stream.events.value[0]?.timestamp).toBe(Date.parse(timestamp))
  })

  it('assigns semantic colors for audit:after failures, paused, and cancelled', () => {
    expect(eventColor('audit:after', { ok: false })).toBe('error')
    expect(eventColor('audit:after', { ok: true })).toBe('success')
    expect(eventColor('scan:paused')).toBe('warning')
    expect(eventColor('scan:cancelled')).toBe('warning')
    expect(eventColor('log', { level: 'error', message: 'boom' })).toBe('error')
    expect(eventColor('log', { level: 'warn', message: 'slow' })).toBe('warning')
  })

  it('formats crisp single-line summaries and filters by Errors, Audits, and Lifecycle', async () => {
    const stream = createScanEventStream({
      scanId: 'scan-id' as ScanId,
      requestFrame: callback => callback(),
      async* tailEvents() {
        yield {
          event: 'scan:progress',
          payload: {
            scanned: 3,
            total: 10,
            failed: 1,
            skipped: 2,
          },
          timestamp: '2026-08-10T02:15:00.000Z',
        }
        yield {
          event: 'audit:after',
          payload: {
            url: 'https://example.com/pricing',
            layer: 'browser',
            durationMs: 2150,
            ok: false,
            error: 'Timeout',
          },
          timestamp: '2026-08-10T02:15:01.000Z',
        }
        yield {
          event: 'scan:route-complete',
          payload: {
            url: 'https://example.com/about',
            metrics: { scorePerformance: 0.94, executionLayer: 'static', timingMs: 120 },
          },
          timestamp: '2026-08-10T02:15:02.000Z',
        }
      },
    })

    stream.startStream()
    await new Promise(resolve => setTimeout(resolve, 0))

    expect(formatEventSummary('scan:progress', {
      scanned: 3,
      total: 10,
      failed: 1,
      skipped: 2,
    }))
      .toBe('3/10 audited · 1 failed · 2 skipped')
    expect(formatEventSummary('audit:after', {
      url: 'https://example.com/pricing',
      layer: 'browser',
      durationMs: 2150,
      ok: false,
      error: 'Timeout',
    }))
      .toBe('/pricing · browser · 2.1s · Timeout')
    expect(formatEventSummary('scan:route-complete', {
      url: 'https://example.com/about',
      metrics: { scorePerformance: 0.94, executionLayer: 'static', timingMs: 120 },
    }))
      .toBe('/about · perf 94 · static · 120ms')

    stream.severityFilter.value = 'errors'
    expect(stream.filteredEvents.value.map(e => e.event)).toEqual(['audit:after'])

    stream.severityFilter.value = 'audits'
    expect(stream.filteredEvents.value.map(e => e.event)).toEqual(['audit:after', 'scan:route-complete'])

    stream.severityFilter.value = 'lifecycle'
    expect(stream.filteredEvents.value.map(e => e.event)).toEqual(['scan:progress'])
  })
})
