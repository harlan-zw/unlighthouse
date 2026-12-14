import { describe, expect, it, vi } from 'vitest'
import { createEdgeRiplhAuditor } from '../src/auditors/riplh'

const HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Edge riplh test page.">
  <title>Edge Test</title>
</head>
<body>
  <main><h1>Edge Worker</h1><p>Zero container overhead.</p></main>
</body>
</html>`

describe('createEdgeRiplhAuditor', () => {
  it('audits in pure-WASM static mode when no browser binding is passed', async () => {
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      if (url.endsWith('/robots.txt'))
        return new Response('User-agent: *\nAllow: /\n', { status: 200 })
      if (url.endsWith('/llms.txt'))
        return new Response('# Edge\n', { status: 200 })
      return new Response(HTML, {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    }) as unknown as typeof globalThis.fetch

    const auditor = createEdgeRiplhAuditor({ fetch: fetchMock })
    expect(auditor.capabilities.reliablePerfScores).toBe(false)
    expect(auditor.capabilities.supportsThrottling).toBe(false)
    expect(auditor.capabilities.categories).toContain('agentic-browsing')

    const report = await auditor.audit('https://edge.test/', undefined, { device: 'mobile' })
    expect(report.auditor).toBe('riplh')
    expect(report.extracted?.scoreSeo).toBeTypeOf('number')
    expect(report.extracted?.scoreAccessibility).toBeTypeOf('number')
    expect(report.extracted?.scoreAgenticBrowsing).toBeTypeOf('number')
    expect(report.performanceSource).toMatchObject({ _tag: 'unavailable' })

    await auditor.close?.()
  })

  it('delegates to browserLayer and reports lab capabilities when browserLayer is supplied', async () => {
    const close = vi.fn(async () => {})
    const run = vi.fn(async (ctx: any) => ({
      ...ctx.audit({
        url: ctx.url,
        html: HTML,
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
        options: ctx.options,
      }),
      layer: 'browser',
    }))

    const auditor = createEdgeRiplhAuditor({
      layer: 'browser',
      browserLayer: {
        fingerprint: () => 'fp',
        run,
        applyVerdict: output => output,
        close,
      },
    })

    expect(auditor.capabilities.reliablePerfScores).toBe(true)
    expect(auditor.capabilities.supportsThrottling).toBe(true)

    const report = await auditor.audit('https://edge.test/app', undefined, { device: 'desktop' })
    expect(run).toHaveBeenCalledTimes(1)
    expect(report.auditor).toBe('riplh')
    expect(report.performanceSource).toBeUndefined()
    expect(report.extracted).toMatchObject({
      executionLayer: 'browser',
      warningsCount: expect.any(Number),
      hasRuntimeError: false,
    })
    expect((report as { riplh?: unknown }).riplh).toMatchObject({
      layer: 'browser',
      escalation: {
        emptySpaShell: false,
        prepaintMutationsApplied: false,
      },
    })

    await auditor.close?.()
    expect(close).toHaveBeenCalledTimes(1)
  })

  it('preserves browserProvenance and marks budgetFallback unavailable on edge', async () => {
    const auditor = createEdgeRiplhAuditor({
      layer: 'browser',
      browserLayer: {
        fingerprint: () => 'fp',
        async run(ctx) {
          return {
            ...ctx.audit({
              url: ctx.url,
              html: HTML,
              statusCode: 200,
              headers: { 'content-type': 'text/html' },
              options: ctx.options,
            }),
            layer: 'hybrid-deduped',
            browserProvenance: {
              layer: 'hybrid-deduped',
              inheritedFrom: 'https://edge.test/',
              budgetFallback: true,
              scriptDiffScore: 0.72,
            },
          }
        },
        applyVerdict: output => output,
        close: async () => {},
      },
    })

    const report = await auditor.audit('https://edge.test/other', undefined, { device: 'mobile' })
    expect(report.extracted?.executionLayer).toBe('hybrid-deduped')
    expect(report.performanceSource).toMatchObject({
      _tag: 'unavailable',
      reason: expect.stringMatching(/Chrome pool budget limit/i),
    })
    expect((report as { riplh?: unknown }).riplh).toMatchObject({
      layer: 'hybrid-deduped',
      browserProvenance: {
        inheritedFrom: 'https://edge.test/',
        budgetFallback: true,
        scriptDiffScore: 0.72,
      },
    })
    await auditor.close?.()
  })
})
