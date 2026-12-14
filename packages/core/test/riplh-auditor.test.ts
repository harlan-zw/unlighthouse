import type { BrowserLayerAdapter, CachedHttpResponse, CdpSessionTransport, SiteAssetCache } from 'riplh'
import { existsSync, mkdtempSync, rmSync } from 'node:fs'
import { availableParallelism, tmpdir } from 'node:os'
import { join } from 'node:path'
import { describe, expect, it, vi } from 'vitest'
import {
  createAuthenticatedCdpTransport,
  createHtmlPrefetchCache,
  createLazyBrowserLayer,
  createRiplhAuditor,
  createScopedRiplhFetch,
  createSharedRiplhBrowserPool,
  defaultRiplhPoolSize,
  isCacheableHttpResponse,
  wrapCacheableSiteCache,
} from '../src/auditors/riplh'
import { reconcileToContract } from '../src/report/extract'

const SAMPLE_HTML = `<!doctype html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <meta name="description" content="Sample page for riplh auditor tests.">
  <title>Sample Page</title>
</head>
<body>
  <main>
    <h1>Hello Unlighthouse</h1>
    <p>Fast Rust-powered Lighthouse and axe-core auditing.</p>
    <a href="/about">Read about us</a>
  </main>
</body>
</html>`

function mockHtmlFetch(html = SAMPLE_HTML): typeof globalThis.fetch {
  return vi.fn(async (input: RequestInfo | URL) => {
    const url = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url
    if (url.endsWith('/robots.txt')) {
      return new Response('User-agent: *\nAllow: /\n', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    }
    if (url.endsWith('/llms.txt')) {
      return new Response('# Sample Site\n', {
        status: 200,
        headers: { 'content-type': 'text/plain' },
      })
    }
    return new Response(html, {
      status: 200,
      headers: {
        'content-type': 'text/html; charset=utf-8',
        'cache-control': 'public, max-age=300',
      },
    })
  }) as unknown as typeof globalThis.fetch
}

function makeCachedHttpResponse(headers: Record<string, string>, status = 200): CachedHttpResponse {
  return {
    status,
    headers,
    responseHeaders: Object.entries(headers).map(([name, value]) => ({ name, value })),
    bodyBase64: '',
    bodyText: '',
    transferBytes: 0,
    contentType: 'text/css',
    protocol: 'h2',
  }
}

describe('createRiplhAuditor', () => {
  it('audits in static layer without launching Chrome and extracts all categories including agentic-browsing', async () => {
    const fetchMock = mockHtmlFetch()
    const auditor = createRiplhAuditor({
      layer: 'static',
      site: 'https://example.test',
      fetch: fetchMock,
    })

    expect(auditor.capabilities.reliablePerfScores).toBe(false)
    expect(auditor.capabilities.supportsThrottling).toBe(false)
    expect(auditor.capabilities.categories).toContain('agentic-browsing')

    const report = await auditor.audit('https://example.test/', undefined, {
      device: 'mobile',
      lighthouseFlags: { throttlingMethod: 'provided' },
    })

    expect(report.auditor).toBe('riplh')
    expect(report.requestedUrl).toBe('https://example.test/')
    expect(report.finalUrl).toBe('https://example.test/')
    expect(report.extracted?.auditor).toBe('riplh')
    expect(report.extracted?.scoreSeo).toBeTypeOf('number')
    expect(report.extracted?.scoreAccessibility).toBeTypeOf('number')
    expect(report.extracted?.scorePerformance).toBeTypeOf('number')
    expect(report.extracted?.scoreBestPractices).toBeTypeOf('number')
    expect(report.extracted?.scoreAgenticBrowsing).toBeTypeOf('number')

    const cfg = report.configSettings as { throttlingMethod?: string, throttling?: Record<string, number> }
    expect(cfg.throttlingMethod).toBe('provided')
    expect(cfg.throttling).toMatchObject({
      rttMs: 0,
      throughputKbps: 0,
      cpuSlowdownMultiplier: 1,
      requestLatencyMs: 0,
      downloadThroughputKbps: 0,
      uploadThroughputKbps: 0,
    })

    const contract = reconcileToContract({
      scanId: '00000000-0000-0000-0000-000000000001',
      url: 'https://example.test/',
      device: 'mobile',
      lhr: report,
      auditor: report.auditor,
    })
    expect(contract.provenance.performanceSource).toMatchObject({
      _tag: 'unavailable',
      reason: expect.stringContaining('Static riplh audit'),
    })

    await auditor.close?.()
  })

  it.each([
    { limit: undefined, visits: 5 },
    { limit: 4, visits: 4 },
  ])('allows $visits Chrome visits on varied pages with maxBrowserRunsPerOrigin=$limit', async ({ limit, visits }) => {
    const measured: string[] = []
    const auditor = createRiplhAuditor({
      fetch: mockHtmlFetch(),
      maxBrowserRunsPerOrigin: limit,
      browser: {
        fingerprint: url => url,
        async run(ctx) {
          measured.push(ctx.url)
          const out = ctx.audit({ url: ctx.url, html: SAMPLE_HTML, options: ctx.options })
          out.lhr.categories.performance!.score = measured.length % 2
            ? 1
            : 0.5
          return { ...out, layer: 'browser' }
        },
        applyVerdict: output => output,
        close: async () => {},
      },
    })
    try {
      const urls = Array.from({ length: 5 }, (_, i) => `https://example.test/page-${i}`)
      for (const url of urls)
        await auditor.audit(url)
      expect(measured).toEqual(urls.slice(0, visits))
    }
    finally {
      await auditor.close?.()
    }
  })

  it('bypasses bundle verdict reuse on multi-sample runs under layer=auto and serializes browser perf by default', async () => {
    let inFlight = 0
    let maxInFlight = 0
    let browserRuns = 0

    const stubBrowser: BrowserLayerAdapter = {
      fingerprint: () => 'fp-shared',
      async run(ctx) {
        browserRuns++
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        try {
          await new Promise(r => setTimeout(r, 15))
          return {
            ...ctx.audit({
              url: ctx.url,
              html: SAMPLE_HTML,
              statusCode: 200,
              headers: { 'content-type': 'text/html' },
              options: ctx.options,
            }),
            layer: 'browser',
          }
        }
        finally {
          inFlight--
        }
      },
      applyVerdict: output => output,
      close: vi.fn(async () => {}),
    }

    const auditor = createRiplhAuditor({
      layer: 'auto',
      site: 'https://example.test',
      fetch: mockHtmlFetch(),
      browser: stubBrowser,
    })

    expect(auditor.capabilities.reliablePerfScores).toBe(true)
    expect(auditor.capabilities.supportsThrottling).toBe(true)

    const reports = await Promise.all([
      auditor.audit('https://example.test/a', undefined, {
        device: 'mobile',
        sample: { index: 0, total: 3 },
      }),
      auditor.audit('https://example.test/a', undefined, {
        device: 'mobile',
        sample: { index: 1, total: 3 },
      }),
      auditor.audit('https://example.test/a', undefined, {
        device: 'mobile',
        sample: { index: 2, total: 3 },
      }),
    ])

    expect(browserRuns).toBe(3)
    expect(maxInFlight).toBe(1)
    expect(reports.every(r => r.concurrency === 1)).toBe(true)

    const browserContract = reconcileToContract({
      scanId: '00000000-0000-0000-0000-000000000002',
      url: 'https://example.test/a',
      device: 'mobile',
      lhr: reports[0]!,
      auditor: reports[0]!.auditor,
    })
    expect(browserContract.provenance.performanceSource).toMatchObject({
      _tag: 'lab',
      auditor: 'riplh',
    })

    await auditor.close?.()
    expect(stubBrowser.close).toHaveBeenCalledTimes(1)
  })

  it('reports reliablePerfScores=false when perfConcurrency=parallel or layer=escalate', () => {
    const parallelAuditor = createRiplhAuditor({
      layer: 'auto',
      perfConcurrency: 'parallel',
      site: 'https://example.test',
    })
    expect(parallelAuditor.capabilities.reliablePerfScores).toBe(false)

    const escalateAuditor = createRiplhAuditor({
      layer: 'escalate',
      site: 'https://example.test',
    })
    expect(escalateAuditor.capabilities.reliablePerfScores).toBe(false)
  })

  it('preserves escalation signals, browserProvenance, and distinguishes hybrid-deduped vs budgetFallback in performanceSource', async () => {
    const makeBrowserStub = (): BrowserLayerAdapter => {
      const verdicts = new Map<string, any>()
      const extractProfile: NonNullable<BrowserLayerAdapter['extractProfile']> = url => ({
        firstPartyScripts: [
          url.endsWith('/page-1') || url.endsWith('/page-2')
            ? 'https://example.test/shared.js'
            : `https://example.test/unique-${url}.js`,
        ],
        thirdPartyScripts: [],
        inlineHashes: [],
        inlineBytes: 0,
      })
      return {
        fingerprint: url => (url.endsWith('/page-1')
          ? 'fp-shared'
          : `fp-${url}`),
        extractProfile,
        scoreVerdict: (profile, candidate) => (profile.firstPartyScripts[0] === candidate.profile?.firstPartyScripts[0]
          ? 0
          : 0.8),
        matchVerdict: (profile, candidates, opts) => {
          if (opts?.allowBudgetFallback)
            return candidates[0]
          return candidates.find(c => c.profile?.firstPartyScripts[0] === profile.firstPartyScripts[0])
        },
        async run(ctx) {
          const out = ctx.audit({
            url: ctx.url,
            html: SAMPLE_HTML,
            statusCode: 200,
            headers: { 'content-type': 'text/html' },
            options: ctx.options,
          })
          const verdict = {
            jsFingerprint: ctx.staticJsFingerprint ?? 'fp-shared',
            sourceUrl: ctx.url,
            elementCount: out.stats.elementCount,
            formFactor: 'mobile' as const,
            deprecations: [],
            thirdPartyCookies: [],
            consoleErrors: [],
            inspectorIssues: [],
            geoOnStart: false,
            notifOnStart: false,
            tbtMs: 80,
            cls: 0.01,
            profile: ctx.staticProfile ?? extractProfile(ctx.url, SAMPLE_HTML, { scriptUrls: [], stylesheetUrls: [], imageUrls: [] } as never),
          }
          verdicts.set(verdict.jsFingerprint, verdict)
          await ctx.cache.setBundleVerdict?.(`mobile:${verdict.jsFingerprint}`, verdict)
          await ctx.cache.addOriginVerdict?.(`mobile:${new URL(ctx.url).origin}`, verdict)
          return {
            ...out,
            layer: 'browser',
            browserProvenance: {
              layer: 'browser',
              jsFingerprint: verdict.jsFingerprint,
              cdpCacheHits: 3,
              cdpCacheMisses: 1,
              cpuThrottleRate: 3,
            },
          }
        },
        applyVerdict: (output, verdict, opts) => {
          output.layer = 'hybrid-deduped'
          output.browserProvenance = {
            layer: 'hybrid-deduped',
            jsFingerprint: verdict.jsFingerprint,
            inheritedFrom: verdict.sourceUrl,
            ...(opts?.scriptDiffScore === undefined
              ? {}
              : { scriptDiffScore: opts.scriptDiffScore }),
            ...(opts?.budgetFallback
              ? { budgetFallback: true }
              : {}),
          }
          return output
        },
        close: async () => {},
      }
    }

    const auditor = createRiplhAuditor({
      layer: 'auto',
      site: 'https://example.test',
      maxBrowserRunsPerOrigin: 1,
      fetch: mockHtmlFetch(),
      browser: makeBrowserStub(),
    })

    // 1. First URL runs real browser audit
    const first = await auditor.audit('https://example.test/page-1')
    expect(first.extracted).toMatchObject({
      executionLayer: 'browser',
      warningsCount: expect.any(Number),
      hasRuntimeError: false,
    })
    expect(typeof first.extracted?.timingMs).toBe('number')

    const firstContract = reconcileToContract({
      scanId: '00000000-0000-0000-0000-000000000010',
      url: 'https://example.test/page-1',
      device: 'mobile',
      lhr: first,
      auditor: first.auditor,
    })
    expect(firstContract.provenance.executionLayer).toBe('browser')
    expect(firstContract.provenance.browserProvenance).toMatchObject({
      cdpCacheHits: 3,
      cdpCacheMisses: 1,
      cpuThrottleRate: 3,
    })
    expect(firstContract.provenance.escalation).toMatchObject({
      emptySpaShell: false,
      usesImperativeWebmcp: false,
      heavyJsTbtRisk: false,
      predictedTbtMs: expect.any(Number),
      tbtRiskTier: expect.any(String),
      prepaintMutationsApplied: false,
    })
    expect(firstContract.provenance.performanceSource).toMatchObject({
      _tag: 'lab',
      auditor: 'riplh',
    })

    // 2. Second URL shares script profile -> hybrid-deduped without budgetFallback
    const deduped = await auditor.audit('https://example.test/page-2')
    expect(deduped.extracted?.executionLayer).toBe('hybrid-deduped')
    const dedupedContract = reconcileToContract({
      scanId: '00000000-0000-0000-0000-000000000010',
      url: 'https://example.test/page-2',
      device: 'mobile',
      lhr: deduped,
      auditor: deduped.auditor,
    })
    expect(dedupedContract.provenance.executionLayer).toBe('hybrid-deduped')
    expect(dedupedContract.provenance.browserProvenance).toMatchObject({
      inheritedFrom: 'https://example.test/page-1',
      scriptDiffScore: 0,
    })
    expect(dedupedContract.provenance.performanceSource).toMatchObject({
      _tag: 'lab',
      auditor: 'riplh',
      inheritedFrom: 'https://example.test/page-1',
    })

    // 3. Third URL has distinct script and budget=1 -> budgetFallback
    const fallback = await auditor.audit('https://example.test/page-3')
    expect(fallback.extracted?.executionLayer).toBe('hybrid-deduped')
    const fallbackContract = reconcileToContract({
      scanId: '00000000-0000-0000-0000-000000000010',
      url: 'https://example.test/page-3',
      device: 'mobile',
      lhr: fallback,
      auditor: fallback.auditor,
    })
    expect(fallbackContract.provenance.browserProvenance?.budgetFallback).toBe(true)
    expect(fallbackContract.provenance.performanceSource).toMatchObject({
      _tag: 'unavailable',
      reason: expect.stringMatching(/Chrome pool budget limit/i),
    })

    await auditor.close?.()
  })
})

describe('wrapCacheableSiteCache', () => {
  it.each([
    [
      'Cache-Control: no-store',
      { 'cache-control': 'no-store' },
    ],
    [
      'Cache-Control: no-cache',
      { 'cache-control': 'no-cache' },
    ],
    [
      'Cache-Control: private',
      { 'cache-control': 'private, max-age=60' },
    ],
    [
      'Pragma: no-cache',
      { pragma: 'no-cache' },
    ],
    [
      'Vary: Cookie header',
      { 'cache-control': 'public, max-age=3600', 'vary': 'Accept-Encoding, Cookie' },
    ],
    [
      'Vary: * header',
      { 'cache-control': 'public, max-age=3600', 'vary': '*' },
    ],
    [
      'Set-Cookie header',
      { 'cache-control': 'public, max-age=3600', 'set-cookie': 'sid=abc' },
    ],
  ])('refuses to cache responses with %s', (_label, headers) => {
    const resp = makeCachedHttpResponse(headers)
    expect(isCacheableHttpResponse(resp)).toBe(false)

    const innerSet = vi.fn()
    const cache = wrapCacheableSiteCache({
      getAsset: () => undefined,
      setAsset: () => {},
      setHttpResponse: innerSet,
    } satisfies SiteAssetCache)

    cache.setHttpResponse?.('https://example.test/app.css', resp)
    expect(innerSet).not.toHaveBeenCalled()
  })

  it('caches clean 200 responses and rejects non-2xx responses', () => {
    const innerSet = vi.fn()
    const cache = wrapCacheableSiteCache({
      getAsset: () => undefined,
      setAsset: () => {},
      setHttpResponse: innerSet,
    } satisfies SiteAssetCache)

    cache.setHttpResponse?.('https://example.test/err.css', makeCachedHttpResponse({}, 401))
    expect(innerSet).not.toHaveBeenCalled()

    const ok = makeCachedHttpResponse({ 'cache-control': 'public, max-age=3600', 'vary': 'Accept-Encoding' }, 200)
    cache.setHttpResponse?.('https://example.test/ok.css', ok)
    expect(innerSet).toHaveBeenCalledTimes(1)
  })

  it('forwards listHttpResponseUrls, getOriginVerdicts, and addOriginVerdict to inner cache', async () => {
    const innerList = vi.fn(() => ['https://example.test/app.js'])
    const innerGetOrigin = vi.fn(() => [])
    const innerAddOrigin = vi.fn()
    const cache = wrapCacheableSiteCache({
      getAsset: () => undefined,
      setAsset: () => {},
      listHttpResponseUrls: innerList,
      getOriginVerdicts: innerGetOrigin,
      addOriginVerdict: innerAddOrigin,
    } satisfies SiteAssetCache)

    expect(cache.listHttpResponseUrls?.()).toEqual(['https://example.test/app.js'])
    expect(await cache.getOriginVerdicts?.('mobile:https://example.test')).toEqual([])
    const verdict = {
      jsFingerprint: 'fp-1',
      sourceUrl: 'https://example.test/',
      elementCount: 20,
      formFactor: 'mobile' as const,
      deprecations: [],
      thirdPartyCookies: [],
      consoleErrors: [],
      inspectorIssues: [],
      geoOnStart: false,
      notifOnStart: false,
      tbtMs: 50,
      cls: 0,
    }
    await cache.addOriginVerdict?.('mobile:https://example.test', verdict)
    expect(innerAddOrigin).toHaveBeenCalledWith('mobile:https://example.test', verdict)
  })

  it('allows max-age=0 without auth credentials and Vary: Origin on single-scan caches', () => {
    const maxAgeZero = makeCachedHttpResponse({ 'cache-control': 'public, max-age=0' }, 200)
    expect(isCacheableHttpResponse(maxAgeZero)).toBe(true)
    expect(isCacheableHttpResponse(maxAgeZero, { hasCredentials: true })).toBe(false)

    const varyOrigin = makeCachedHttpResponse({ 'cache-control': 'public, max-age=3600', 'vary': 'Accept-Encoding, Origin' }, 200)
    expect(isCacheableHttpResponse(varyOrigin)).toBe(true)
  })

  it('refuses caching max-age=0 subresources when credentials arrive via extraHeaders', async () => {
    let cssFetches = 0
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      if (url.endsWith('/app.css')) {
        cssFetches++
        return new Response('body { color: #111; }', {
          status: 200,
          headers: { 'content-type': 'text/css', 'cache-control': 'public, max-age=0' },
        })
      }
      if (url.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })
      }
      if (url.endsWith('/llms.txt')) {
        return new Response('# Sample\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })
      }
      return new Response('<!doctype html><html lang="en"><head><title>T</title><link rel="stylesheet" href="/app.css"></head><body><h1>Hi</h1></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    }) as unknown as typeof globalThis.fetch

    let capturedCache: SiteAssetCache | undefined
    const auditor = createRiplhAuditor({
      layer: 'browser',
      site: 'https://example.test',
      extraHeaders: { Authorization: 'Bearer secret-token' },
      fetch: fetchMock,
      browser: {
        fingerprint: () => 'fp',
        async run(ctx) {
          capturedCache = ctx.cache
          await ctx.cache.setHttpResponse?.('https://example.test/app.css', makeCachedHttpResponse({ 'cache-control': 'public, max-age=0' }, 200))
          return {
            ...ctx.audit({
              url: ctx.url,
              html: SAMPLE_HTML,
              statusCode: 200,
              headers: { 'content-type': 'text/html' },
              options: ctx.options,
            }),
            layer: 'browser',
          }
        },
        close: async () => {},
      },
    })
    await auditor.audit('https://example.test/', undefined, { device: 'mobile' })
    expect(await capturedCache?.getHttpResponse?.('https://example.test/app.css')).toBeUndefined()
    expect(cssFetches).toBe(0)
    await auditor.close?.()
  })

  it('reuses seeded robots.txt via seedSiteFile without refetching', async () => {
    const requested: string[] = []
    const fetchMock = vi.fn(async (input: RequestInfo | URL) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      requested.push(url)
      if (url.endsWith('/llms.txt')) {
        return new Response('# Sample\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })
      }
      return new Response(SAMPLE_HTML, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    }) as unknown as typeof globalThis.fetch

    const auditor = createRiplhAuditor({
      layer: 'static',
      site: 'https://example.test',
      fetch: fetchMock,
    })
    await auditor.seedSiteFile('https://example.test', '/robots.txt', {
      status: 200,
      content: 'User-agent: *\nAllow: /\n',
    })
    await auditor.audit('https://example.test/', undefined, { device: 'mobile' })
    expect(requested.some(u => u.endsWith('/robots.txt'))).toBe(false)
    await auditor.close?.()
  })
})

describe('createHtmlPrefetchCache', () => {
  it('consumes normalized entries once, honors maxEntries eviction, and expires stale entries', () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    try {
      const cache = createHtmlPrefetchCache({ maxEntries: 2, ttlMs: 500 })
      const makeDoc = (url: string, finalUrl = url) => ({
        url,
        finalUrl,
        html: `<title>${finalUrl}</title>`,
        statusCode: 200,
        headers: { 'content-type': 'text/html' },
        redirectChain: url === finalUrl
          ? []
          : [url],
        ttfbMs: 12,
      })

      cache.set(makeDoc('https://example.test/old', 'https://example.test/final'))
      expect(cache.size()).toBe(1)
      expect(cache.consume('https://example.test/final')?.html).toBe('<title>https://example.test/final</title>')
      expect(cache.consume('https://example.test/final')).toBeUndefined()
      expect(cache.consume('https://example.test/old')).toBeUndefined()

      cache.set(makeDoc('https://example.test/a'))
      cache.set(makeDoc('https://example.test/b'))
      cache.set(makeDoc('https://example.test/c'))
      expect(cache.size()).toBe(2)
      expect(cache.consume('https://example.test/a')).toBeUndefined()

      now.mockReturnValue(2_000)
      expect(cache.consume('https://example.test/b')).toBeUndefined()
    }
    finally {
      now.mockRestore()
    }
  })
})

describe('createSharedRiplhBrowserPool', () => {
  it('round-robins warm browser slots, restarts unhealthy slots, and closes all processes', async () => {
    let launchCount = 0
    const closedUrls: string[] = []
    const deadUrls = new Set<string>()

    const pool = createSharedRiplhBrowserPool({
      size: 2,
      launch: async () => {
        const id = ++launchCount
        const wsUrl = `ws://127.0.0.1:${9200 + id}/devtools/browser/${id}`
        return {
          wsUrl,
          close: async () => { closedUrls.push(wsUrl) },
        }
      },
      checkHealth: async handle => !deadUrls.has(handle.wsUrl),
    })

    const s1 = await pool.acquire()
    const s2 = await pool.acquire()
    const s3 = await pool.acquire()
    expect(s1.index).toBe(0)
    expect(s2.index).toBe(1)
    expect(s3.index).toBe(0)
    expect(s3.wsUrl).toBe(s1.wsUrl)
    expect(launchCount).toBe(2)

    // Explicit unhealthy mark restarts slot 1 on next acquire.
    s2.markUnhealthy()
    const s4 = await pool.acquire()
    expect(s4.index).toBe(1)
    expect(s4.wsUrl).not.toBe(s2.wsUrl)
    expect(closedUrls).toContain(s2.wsUrl)
    expect(launchCount).toBe(3)

    // Health-check crash detection restarts slot 0 automatically.
    deadUrls.add(s1.wsUrl)
    const s5 = await pool.acquire()
    expect(s5.index).toBe(0)
    expect(s5.wsUrl).not.toBe(s1.wsUrl)
    expect(closedUrls).toContain(s1.wsUrl)
    expect(launchCount).toBe(4)

    await pool.close()
    expect(closedUrls).toContain(s4.wsUrl)
    expect(closedUrls).toContain(s5.wsUrl)
    await expect(pool.acquire()).rejects.toThrow(/closed/i)
  })

  it('allocates a temp --user-data-dir with a 30s timeout and cleans it up on close or launch failure', async () => {
    const observedCalls: Array<{ args?: string[], timeoutMs?: number }> = []
    let failOnce = true

    const pool = createSharedRiplhBrowserPool({
      size: 1,
      chromeFlags: ['--disable-web-security'],
      launch: async (opts) => {
        observedCalls.push({ args: opts?.args, timeoutMs: opts?.timeoutMs })
        if (failOnce) {
          failOnce = false
          throw new Error('simulated launch failure')
        }
        return {
          wsUrl: 'ws://127.0.0.1:9455/devtools/browser/1',
          close: async () => {},
        }
      },
      checkHealth: async () => true,
    })

    await expect(pool.acquire()).rejects.toThrow('simulated launch failure')
    const failedDir = observedCalls[0]?.args?.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
    expect(failedDir).toBeDefined()
    expect(existsSync(failedDir!)).toBe(false)
    expect(observedCalls[0]?.timeoutMs).toBe(30_000)

    await pool.acquire()
    const activeDir = observedCalls[1]?.args?.find(a => a.startsWith('--user-data-dir='))?.slice('--user-data-dir='.length)
    expect(activeDir).toBeDefined()
    expect(existsSync(activeDir!)).toBe(true)
    expect(observedCalls[1]?.args).toContain('--disable-web-security')

    await pool.close()
    expect(existsSync(activeDir!)).toBe(false)
  })

  it('preserves a caller-supplied --user-data-dir without deleting it on close', async () => {
    const customDir = mkdtempSync(join(tmpdir(), 'unlighthouse-custom-profile-'))
    let launchedArgs: string[] | undefined
    try {
      const pool = createSharedRiplhBrowserPool({
        size: 1,
        chromeFlags: [`--user-data-dir=${customDir}`],
        launch: async (opts) => {
          launchedArgs = opts?.args
          return {
            wsUrl: 'ws://127.0.0.1:9456/devtools/browser/1',
            close: async () => {},
          }
        },
        checkHealth: async () => true,
      })

      await pool.acquire()
      expect(launchedArgs?.filter(a => a === '--user-data-dir' || a.startsWith('--user-data-dir='))).toEqual([
        `--user-data-dir=${customDir}`,
      ])
      await pool.close()
      expect(existsSync(customDir)).toBe(true)
    }
    finally {
      rmSync(customDir, { recursive: true, force: true })
    }
  })

  it('computes CPU-scaled pool sizes via defaultRiplhPoolSize() and supports size: auto', async () => {
    const expected = Math.min(16, Math.max(1, Math.floor(availableParallelism() / 2)))
    expect(defaultRiplhPoolSize()).toBe(expected)
    expect(defaultRiplhPoolSize(2)).toBe(Math.min(2, expected))
    expect(defaultRiplhPoolSize(0)).toBe(1)

    const defaultPool = createSharedRiplhBrowserPool()
    expect(defaultPool.size).toBe(1)
    await defaultPool.close()

    let launchCount = 0
    const autoPool = createSharedRiplhBrowserPool({
      size: 'auto',
      launch: async () => {
        const id = ++launchCount
        return {
          wsUrl: `ws://127.0.0.1:${9300 + id}/devtools/browser/${id}`,
          close: async () => {},
        }
      },
      checkHealth: async () => true,
    })
    expect(autoPool.size).toBe(expected)
    const slots = await Promise.all(Array.from({ length: expected }, () => autoPool.acquire()))
    expect(slots.map(s => s.index)).toEqual(Array.from({ length: expected }, (_, i) => i))
    expect(launchCount).toBe(expected)
    await autoPool.close()
  })

  it('falls back to 1 when process.getBuiltinModule is unavailable', () => {
    const proc = globalThis.process as { getBuiltinModule?: (id: string) => unknown }
    const original = proc.getBuiltinModule
    proc.getBuiltinModule = undefined
    try {
      expect(defaultRiplhPoolSize()).toBe(1)
    }
    finally {
      proc.getBuiltinModule = original
    }
  })
})

describe('createScopedRiplhFetch', () => {
  it('scopes Authorization, Cookie, and extraHeaders to siteOrigin across redirects and preserves configured userAgent', async () => {
    const seen: Array<{ url: string, headers: Record<string, string> }> = []
    const baseFetch = vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      const hdrs = Object.fromEntries(new Headers(init?.headers).entries())
      seen.push({ url, headers: hdrs })
      if (url === 'https://app.test/start') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://cdn.other.test/final' },
        })
      }
      return new Response('ok', { status: 200 })
    }) as unknown as typeof globalThis.fetch

    const scoped = createScopedRiplhFetch({
      baseFetch,
      siteOrigin: 'https://app.test',
      auth: { username: 'alice', password: 'secret' },
      cookies: [
        { name: 'session', value: 'tok123' },
      ],
      extraHeaders: { 'X-Api-Key': 'k-secret' },
      userAgent: 'CustomAgent/1.0',
    })

    const res = await scoped('https://app.test/start', {
      headers: { 'User-Agent': 'riplh-default-ua' },
    })
    expect(res.status).toBe(200)
    expect(seen).toHaveLength(2)

    // Hop 1 (same origin): secrets attached, configured UA wins over caller UA.
    expect(seen[0]!.headers.authorization).toMatch(/^Basic /)
    expect(seen[0]!.headers.cookie).toBe('session=tok123')
    expect(seen[0]!.headers['x-api-key']).toBe('k-secret')
    expect(seen[0]!.headers['user-agent']).toBe('CustomAgent/1.0')

    // Hop 2 (cross origin): secrets stripped, configured UA preserved.
    expect(seen[1]!.headers.authorization).toBeUndefined()
    expect(seen[1]!.headers.cookie).toBeUndefined()
    expect(seen[1]!.headers['x-api-key']).toBeUndefined()
    expect(seen[1]!.headers['user-agent']).toBe('CustomAgent/1.0')
  })

  it('honors redirect=manual so riplh can observe real redirect chains', async () => {
    const baseFetch = vi.fn(async () => new Response(null, {
      status: 302,
      headers: { location: 'https://app.test/next' },
    })) as unknown as typeof globalThis.fetch

    const scoped = createScopedRiplhFetch({
      baseFetch,
      siteOrigin: 'https://app.test',
      extraHeaders: { 'X-Api-Key': 'k-secret' },
    })

    const res = await scoped('https://app.test/start', { redirect: 'manual' })
    expect(res.status).toBe(302)
    expect(res.headers.get('location')).toBe('https://app.test/next')
    expect(baseFetch).toHaveBeenCalledTimes(1)
  })
})

describe('createAuthenticatedCdpTransport', () => {
  function createMockTransport() {
    const sent: Array<{ method: string, params?: Record<string, unknown>, sessionId?: string, options?: { timeoutMs?: number, signal?: AbortSignal } }> = []
    const listeners = new Map<string, Array<(params: any) => void>>()

    const transport: CdpSessionTransport = {
      async send(method, params, sessionId, options) {
        sent.push({ method, params, sessionId, options })
        return {}
      },
      on(method, handler, sessionId) {
        const key = `${sessionId ?? ''}:${method}`
        const list = listeners.get(key) ?? []
        list.push(handler)
        listeners.set(key, list)
      },
      clearSession() {},
    }

    function emit(method: string, params: any, sessionId?: string) {
      const key = `${sessionId ?? ''}:${method}`
      for (const h of listeners.get(key) ?? [])
        h(params)
    }

    return { transport, sent, emit }
  }

  it('preserves document response pause support for a plain scan', () => {
    const { transport } = createMockTransport()
    const inner = { ...transport, supportsDocumentResponsePause: true }
    const cdp = createAuthenticatedCdpTransport(inner, { siteOrigin: 'https://app.test' })
    expect('supportsDocumentResponsePause' in cdp && cdp.supportsDocumentResponsePause).toBe(true)
  })

  it.each([
    {
      auth: { username: 'alice', password: 'example' },
    },
    {
      extraHeaders: { 'X-Site': 'app' },
    },
    { userAgent: 'CustomAgent/2.0' },
    {
      cookies: [
        { name: 'lang', value: 'en' },
      ],
    },
    {
      localStorage: { lang: 'en' },
    },
  ])('keeps document response pauses off for CDP overrides %j', (options) => {
    const { transport } = createMockTransport()
    const inner = { ...transport, supportsDocumentResponsePause: true }
    const cdp = createAuthenticatedCdpTransport(inner, { siteOrigin: 'https://app.test', ...options })
    expect('supportsDocumentResponsePause' in cdp && cdp.supportsDocumentResponsePause).toBe(false)
  })

  it('scopes headers, Basic Auth, cookies, storage, and UA strictly without calling Network.setExtraHTTPHeaders', async () => {
    const { transport, sent, emit } = createMockTransport()
    const wrapped = createAuthenticatedCdpTransport(transport, {
      siteOrigin: 'https://app.test',
      auth: { username: 'alice', password: 'secret' },
      cookies: [
        { name: 'sid', value: '1' },
        { name: 'other', value: '2', domain: 'evil.test' },
      ],
      extraHeaders: { 'X-Token': 'top-secret' },
      localStorage: { jwt: 'abc' },
      sessionStorage: { mode: 'admin' },
      userAgent: 'CustomAgent/2.0',
    })

    // 1. Fetch.enable adds siteOrigin pattern + handleAuthRequests
    await wrapped.send('Fetch.enable', {
      patterns: [
        { resourceType: 'Script', requestStage: 'Request' },
      ],
    }, 's1')
    const fetchEnable = sent.find(c => c.method === 'Fetch.enable')
    expect(fetchEnable?.params?.handleAuthRequests).toBe(true)
    expect(fetchEnable?.params?.patterns).toEqual([
      { resourceType: 'Script', requestStage: 'Request' },
      { urlPattern: 'https://app.test/*', requestStage: 'Request' },
    ])

    // 2. Emulation.setUserAgentOverride forces configured UA over riplh default
    await wrapped.send('Emulation.setUserAgentOverride', { userAgent: 'riplh-mobile' }, 's1')
    const uaCall = sent.find(c => c.method === 'Emulation.setUserAgentOverride')
    expect(uaCall?.params?.userAgent).toBe('CustomAgent/2.0')

    // 3. Fetch.requestPaused: Document continued directly with same-origin headers; NOT forwarded to subresource handler
    const subresourceHandler = vi.fn(async (ev: any) => {
      await wrapped.send('Fetch.continueRequest', { requestId: ev.requestId }, 's1')
    })
    wrapped.on('Fetch.requestPaused', subresourceHandler, 's1')

    emit('Fetch.requestPaused', {
      requestId: 'doc-1',
      resourceType: 'Document',
      request: {
        url: 'https://app.test/page',
        headers: { Accept: 'text/html' },
      },
    }, 's1')
    expect(subresourceHandler).not.toHaveBeenCalled()
    const docContinue = sent.find(c => c.method === 'Fetch.continueRequest' && c.params?.requestId === 'doc-1')
    expect(docContinue?.params?.headers).toEqual(expect.arrayContaining([
      { name: 'X-Token', value: 'top-secret' },
      {
        name: 'Authorization',
        value: expect.stringMatching(/^Basic /),
      },
    ]))

    // 4. Third-party Script subresource forwarded to riplh, continued WITHOUT secret headers
    emit('Fetch.requestPaused', {
      requestId: 'cdn-1',
      resourceType: 'Script',
      request: { url: 'https://cdn.other.test/app.js', headers: {} },
    }, 's1')
    await Promise.resolve()
    expect(subresourceHandler).toHaveBeenCalledTimes(1)
    const cdnContinue = sent.find(c => c.method === 'Fetch.continueRequest' && c.params?.requestId === 'cdn-1')
    expect(cdnContinue?.params?.headers).toBeUndefined()

    // 5. Fetch.authRequired: ProvideCredentials ONLY for siteOrigin, Default for third-party
    emit('Fetch.authRequired', {
      requestId: 'auth-same',
      authChallenge: { origin: 'https://app.test' },
    }, 's1')
    emit('Fetch.authRequired', {
      requestId: 'auth-other',
      authChallenge: { origin: 'https://cdn.other.test' },
    }, 's1')
    const sameAuth = sent.find(c => c.method === 'Fetch.continueWithAuth' && c.params?.requestId === 'auth-same')
    const otherAuth = sent.find(c => c.method === 'Fetch.continueWithAuth' && c.params?.requestId === 'auth-other')
    expect(sameAuth?.params?.authChallengeResponse).toEqual({
      response: 'ProvideCredentials',
      username: 'alice',
      password: 'secret',
    })
    expect(otherAuth?.params?.authChallengeResponse).toEqual({ response: 'Default' })

    // 6. Page.navigate injects origin-scoped cookies + origin-guarded storage script
    await wrapped.send('Page.navigate', { url: 'https://app.test/page' }, 's1')
    const setCookies = sent.find(c => c.method === 'Network.setCookies')
    expect(setCookies?.params?.cookies).toEqual([
      { name: 'sid', value: '1', url: 'https://app.test' },
    ])
    const storageCall = sent.find(c => c.method === 'Page.addScriptToEvaluateOnNewDocument')
    expect(String(storageCall?.params?.source)).toContain('window.location.origin === "https://app.test"')
    expect(String(storageCall?.params?.source)).toContain('localStorage.setItem("jwt"')

    // 7. NEVER calls page-wide Network.setExtraHTTPHeaders
    expect(sent.some(c => c.method === 'Network.setExtraHTTPHeaders')).toBe(false)
  })

  it('forwards CdpSendOptions (timeoutMs and signal) through send()', async () => {
    const { transport, sent } = createMockTransport()
    const wrapped = createAuthenticatedCdpTransport(transport, {
      siteOrigin: 'https://app.test',
      extraHeaders: { 'X-Token': 'abc' },
    })
    const controller = new AbortController()
    const sendOptions = { timeoutMs: 6000, signal: controller.signal }

    await wrapped.send('Page.navigate', { url: 'https://app.test/' }, 's1', sendOptions)
    await wrapped.send('Runtime.evaluate', { expression: '1+1' }, 's1', sendOptions)

    const nav = sent.find(c => c.method === 'Page.navigate')
    const evalCall = sent.find(c => c.method === 'Runtime.evaluate')
    expect(nav?.options).toEqual(sendOptions)
    expect(evalCall?.options).toEqual(sendOptions)
  })

  it('runs Layer 1 fetches concurrently while keeping Layer 2 browser execution serialized', async () => {
    let fetchInFlight = 0
    let maxFetchInFlight = 0
    let browserInFlight = 0
    let maxBrowserInFlight = 0

    const slowFetch: typeof globalThis.fetch = async (input) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      if (url.endsWith('/robots.txt') || url.endsWith('/llms.txt'))
        return new Response('', { status: 404 })
      fetchInFlight++
      maxFetchInFlight = Math.max(maxFetchInFlight, fetchInFlight)
      try {
        await new Promise(r => setTimeout(r, 25))
        return new Response(SAMPLE_HTML, {
          status: 200,
          headers: { 'content-type': 'text/html; charset=utf-8' },
        })
      }
      finally {
        fetchInFlight--
      }
    }

    const stubBrowser: BrowserLayerAdapter = {
      fingerprint: url => `fp-${url}`,
      async run(ctx) {
        browserInFlight++
        maxBrowserInFlight = Math.max(maxBrowserInFlight, browserInFlight)
        try {
          await new Promise(r => setTimeout(r, 15))
          return {
            ...ctx.audit({
              url: ctx.url,
              html: SAMPLE_HTML,
              statusCode: 200,
              headers: { 'content-type': 'text/html' },
              options: ctx.options,
            }),
            layer: 'browser',
          }
        }
        finally {
          browserInFlight--
        }
      },
      applyVerdict: output => output,
      close: vi.fn(async () => {}),
    }

    const auditor = createRiplhAuditor({
      layer: 'auto',
      site: 'https://example.test',
      fetch: slowFetch,
      browser: stubBrowser,
    })

    await Promise.all([
      auditor.audit('https://example.test/p1'),
      auditor.audit('https://example.test/p2'),
      auditor.audit('https://example.test/p3'),
    ])

    expect(maxFetchInFlight).toBeGreaterThan(1)
    expect(maxBrowserInFlight).toBe(1)
    await auditor.close?.()
  })

  it('throws UnlighthouseError(SCAN_CANCELLED) when aborted with a non-Error reason', async () => {
    const controller = new AbortController()
    controller.abort('site-timeout')

    const auditor = createRiplhAuditor({
      layer: 'static',
      site: 'https://example.test',
      fetch: mockHtmlFetch(),
    })

    await expect(
      auditor.audit('https://example.test/', undefined, { signal: controller.signal }),
    ).rejects.toMatchObject({
      code: 'SCAN_CANCELLED',
    })
    await auditor.close?.()
  })

  it('skips queued Layer 2 browser runs with SCAN_CANCELLED when aborted while waiting on the serial lane', async () => {
    const controller = new AbortController()
    const startedFirst = Promise.withResolvers<void>()
    const releaseFirst = Promise.withResolvers<void>()
    const executedUrls: string[] = []

    const stubBrowser: BrowserLayerAdapter = {
      fingerprint: url => `fp-${url}`,
      async run(ctx) {
        executedUrls.push(ctx.url)
        if (ctx.url.endsWith('/first')) {
          startedFirst.resolve()
          await releaseFirst.promise
        }
        return {
          ...ctx.audit({
            url: ctx.url,
            html: SAMPLE_HTML,
            statusCode: 200,
            headers: { 'content-type': 'text/html' },
            options: ctx.options,
          }),
          layer: 'browser',
        }
      },
      applyVerdict: output => output,
      close: vi.fn(async () => {}),
    }

    const auditor = createRiplhAuditor({
      layer: 'browser',
      site: 'https://example.test',
      fetch: mockHtmlFetch(),
      browser: stubBrowser,
    })

    const first = auditor.audit('https://example.test/first', undefined, { signal: controller.signal })
    await startedFirst.promise
    const second = auditor.audit('https://example.test/second', undefined, { signal: controller.signal })
    // Yield so `second` queues behind `first` on `perfLane`
    await new Promise(r => setTimeout(r, 10))
    controller.abort('site-timeout')
    releaseFirst.resolve()

    await expect(first).rejects.toMatchObject({ code: 'SCAN_CANCELLED' })
    await expect(second).rejects.toMatchObject({ code: 'SCAN_CANCELLED' })
    expect(executedUrls).toEqual(['https://example.test/first'])
    await auditor.close?.()
  })

  it('rejects queued perfLane tasks immediately on abort without waiting for the active run', async () => {
    const controller = new AbortController()
    const startedFirst = Promise.withResolvers<void>()
    const releaseFirst = Promise.withResolvers<void>()
    const executedUrls: string[] = []

    const stubBrowser: BrowserLayerAdapter = {
      fingerprint: url => `fp-${url}`,
      async run(ctx) {
        executedUrls.push(ctx.url)
        if (ctx.url.endsWith('/first')) {
          startedFirst.resolve()
          await releaseFirst.promise
        }
        return {
          ...ctx.audit({
            url: ctx.url,
            html: SAMPLE_HTML,
            statusCode: 200,
            headers: { 'content-type': 'text/html' },
            options: ctx.options,
          }),
          layer: 'browser',
        }
      },
      applyVerdict: output => output,
      close: vi.fn(async () => {}),
    }

    const auditor = createRiplhAuditor({
      layer: 'browser',
      site: 'https://example.test',
      fetch: mockHtmlFetch(),
      browser: stubBrowser,
    })

    const first = auditor.audit('https://example.test/first', undefined, { signal: controller.signal })
    await startedFirst.promise
    const second = auditor.audit('https://example.test/second', undefined, { signal: controller.signal })
    await new Promise(r => setTimeout(r, 10))
    // Abort BEFORE releasing the active Chrome task: queued task must reject immediately.
    controller.abort('site-timeout')

    const secondOutcome = await Promise.race([
      second.then(() => 'resolved', err => ({ rejected: err })),
      new Promise<string>(resolve => setTimeout(resolve, 300, 'blocked')),
    ])
    expect(secondOutcome).toMatchObject({
      rejected: { code: 'SCAN_CANCELLED' },
    })

    releaseFirst.resolve()
    await expect(first).rejects.toMatchObject({ code: 'SCAN_CANCELLED' })
    expect(executedUrls).toEqual(['https://example.test/first'])
    await auditor.close?.()
  })

  it('forwards domRatioThreshold 4.0 on createLazyBrowserLayer so sibling pages up to 4x DOM ratio reuse verdicts', async () => {
    const lazy = createLazyBrowserLayer({ siteOrigin: 'https://example.test' })
    expect(lazy.adapter.domRatioThreshold).toBe(4.0)
    await lazy.ensureHelpers()

    const smallHtml = `<!doctype html><html lang="en"><head><title>Small</title><script src="/app.js"></script></head><body><main><h1>Small</h1><p>One</p><p>Two</p><p>Three</p></main></body></html>`
    const biggerHtml = `<!doctype html><html lang="en"><head><title>Bigger</title><script src="/app.js"></script></head><body><main><h1>Bigger</h1>${'<p>Item</p>'.repeat(30)}</main></body></html>`

    let browserRuns = 0
    const browser: BrowserLayerAdapter = {
      ...lazy.adapter,
      async run(ctx) {
        browserRuns++
        const html = ctx.url.endsWith('/small')
          ? smallHtml
          : biggerHtml
        const out = ctx.audit({
          url: ctx.url,
          html,
          statusCode: 200,
          headers: { 'content-type': 'text/html' },
          options: ctx.options,
        })
        const manifest = ctx.extractSubresourceManifest({ url: ctx.url, html })
        const fp = ctx.staticJsFingerprint ?? lazy.adapter.fingerprint(ctx.url, html, manifest)
        const verdict = {
          jsFingerprint: fp,
          formFactor: 'mobile' as const,
          elementCount: out.stats.elementCount,
          consoleErrors: [],
          deprecations: [],
          thirdPartyCookies: [],
          inspectorIssues: [],
          geoOnStart: false,
          notifOnStart: false,
          cls: 0,
          tbtMs: 120,
          sourceUrl: ctx.url,
          profile: ctx.staticProfile ?? lazy.adapter.extractProfile?.(ctx.url, html, manifest),
        }
        await ctx.cache.setBundleVerdict?.(`mobile:${fp}`, verdict)
        await ctx.cache.addOriginVerdict?.(`mobile:${new URL(ctx.url).origin}`, verdict)
        return { ...out, layer: 'browser' }
      },
      close: vi.fn(async () => {}),
    }

    const fetchMock: typeof globalThis.fetch = async (input) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      if (url.endsWith('/robots.txt') || url.endsWith('/llms.txt'))
        return new Response('', { status: 404 })
      const html = url.endsWith('/small')
        ? smallHtml
        : biggerHtml
      return new Response(html, {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      })
    }

    const auditor = createRiplhAuditor({
      layer: 'auto',
      site: 'https://example.test',
      fetch: fetchMock,
      browser,
    })

    await auditor.audit('https://example.test/small')
    await auditor.audit('https://example.test/bigger')
    expect(browserRuns).toBe(1)
    await auditor.close?.()
  })

  it('does not serialize browser runs in perfLane when onlyCategories excludes performance', async () => {
    let inFlight = 0
    let maxInFlight = 0

    const stubBrowser: BrowserLayerAdapter = {
      fingerprint: url => `fp-${url}`,
      async run(ctx) {
        inFlight++
        maxInFlight = Math.max(maxInFlight, inFlight)
        try {
          await new Promise(r => setTimeout(r, 25))
          return {
            ...ctx.audit({
              url: ctx.url,
              html: SAMPLE_HTML,
              statusCode: 200,
              headers: { 'content-type': 'text/html' },
              options: ctx.options,
            }),
            layer: 'browser',
          }
        }
        finally {
          inFlight--
        }
      },
      applyVerdict: output => output,
      close: vi.fn(async () => {}),
    }

    const auditor = createRiplhAuditor({
      layer: 'browser',
      site: 'https://example.test',
      fetch: mockHtmlFetch(),
      browser: stubBrowser,
    })

    const nonPerfOpts = {
      lighthouseFlags: {
        onlyCategories: ['accessibility', 'seo'],
      },
    }
    const reports = await Promise.all([
      auditor.audit('https://example.test/a', undefined, nonPerfOpts),
      auditor.audit('https://example.test/b', undefined, nonPerfOpts),
    ])

    expect(maxInFlight).toBe(2)
    expect(reports.every(r => r.concurrency === undefined)).toBe(true)
    await auditor.close?.()
  })

  it('forwards signal into BrowserLayerAdapter.run(ctx) and extracts bundle profiles via createLazyBrowserLayer', async () => {
    const lazy = createLazyBrowserLayer({ siteOrigin: 'https://example.test' })
    await lazy.ensureHelpers()

    const html = `<!doctype html><html lang="en"><head><title>App</title><script src="/chunks/main.js"></script></head><body><main><h1>Hello</h1></main></body></html>`
    const profile = lazy.adapter.extractProfile?.('https://example.test/', html, {
      stylesheetUrls: [],
      scriptUrls: ['https://example.test/chunks/main.js'],
      imageUrls: [],
      preloadUrls: [],
    })
    expect(profile?.firstPartyScripts).toContain('https://example.test/chunks/main.js')
    const matched = profile
      ? lazy.adapter.matchVerdict?.(profile, [
          {
            jsFingerprint: 'fp-prev',
            sourceUrl: 'https://example.test/other',
            elementCount: 20,
            formFactor: 'mobile',
            deprecations: [],
            thirdPartyCookies: [],
            consoleErrors: [],
            inspectorIssues: [],
            geoOnStart: false,
            notifOnStart: false,
            tbtMs: 50,
            cls: 0,
            profile,
          },
        ], { elementCount: 40 })
      : undefined
    expect(matched?.sourceUrl).toBe('https://example.test/other')
    const score = profile && matched
      ? lazy.adapter.scoreVerdict?.(profile, matched, { elementCount: 40 })
      : undefined
    expect(score).toBeTypeOf('number')
    expect(score).toBeLessThan(0.35)

    let observedSignal: AbortSignal | undefined
    const controller = new AbortController()
    const stubBrowser: BrowserLayerAdapter = {
      fingerprint: () => 'fp-signal',
      async run(ctx) {
        observedSignal = ctx.signal
        return {
          ...ctx.audit({
            url: ctx.url,
            html: SAMPLE_HTML,
            statusCode: 200,
            headers: { 'content-type': 'text/html' },
            options: ctx.options,
          }),
          layer: 'browser',
        }
      },
      applyVerdict: output => output,
      close: vi.fn(async () => {}),
    }

    const auditor = createRiplhAuditor({
      layer: 'browser',
      site: 'https://example.test',
      fetch: mockHtmlFetch(),
      browser: stubBrowser,
    })

    await auditor.audit('https://example.test/', undefined, { signal: controller.signal })
    expect(observedSignal).toBe(controller.signal)
    await auditor.close?.()
  })
})
