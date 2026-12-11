import type { CdpSessionTransport, SiteAssetCache } from 'riplh'
import type { ResolvedUserConfig, UnlighthouseContext } from '../src/types'
import { describe, expect, it } from 'vitest'
import { generateReportArtifacts } from '../src/puppeteer/tasks/lighthouse'
import {
  createAuthenticatedCdpTransport,
  createScopedRiplhFetch,
  getScanCache,
  pickMedianRiplhRun,
  toLighthouseResult,
  wrapCacheableSiteCache,
} from '../src/puppeteer/tasks/riplh'
import { requiresChrome, resolveUserConfig } from '../src/resolveConfig'

const baseConfig = {
  site: 'https://example.com',
  auth: { username: 'admin', password: 'secret' },
  cookies: [{ name: 'sid', value: 'abc123' }],
  extraHeaders: { 'X-API-Key': 'top-secret' },
  localStorage: { token: 'ls-tok' },
  sessionStorage: { session: 'ss-tok' },
  userAgent: 'UnlighthouseTest/1.0',
  lighthouseOptions: {
    formFactor: 'mobile',
    throttlingMethod: 'simulate',
    screenEmulation: { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
    emulatedUserAgent: 'MobileUA',
  },
} as unknown as ResolvedUserConfig

describe('riplh engine helpers', () => {
  it('attaches auth, cookies, and extraHeaders only to same-origin requests, overrides UA, and strips secrets on cross-origin redirects', async () => {
    const seen: Array<{ url: string, headers: Headers }> = []
    const stubFetch: typeof fetch = async (input, init) => {
      const url = String(input)
      seen.push({ url, headers: new Headers(init?.headers) })
      if (url === 'https://example.com/redir-same')
        return new Response(null, { status: 302, headers: { location: '/final-same' } })
      if (url === 'https://example.com/redir-cross')
        return new Response(null, { status: 302, headers: { location: 'https://cdn.other.test/asset.js' } })
      return new Response('ok', { status: 200 })
    }

    const scoped = createScopedRiplhFetch(baseConfig, stubFetch)
    await scoped('https://example.com/redir-same', { headers: { 'user-agent': 'riplh-default-ua' } })
    await scoped('https://example.com/redir-cross')

    // Same-origin redirect keeps first-party credentials and configured UA wins over caller default UA
    expect(seen[0].url).toBe('https://example.com/redir-same')
    expect(seen[0].headers.get('user-agent')).toBe('UnlighthouseTest/1.0')
    expect(seen[1].url).toBe('https://example.com/final-same')
    expect(seen[1].headers.get('authorization')).toMatch(/^Basic /)
    expect(seen[1].headers.get('cookie')).toBe('sid=abc123')
    expect(seen[1].headers.get('x-api-key')).toBe('top-secret')

    // Cross-origin redirect strips Authorization, Cookie, and custom extraHeaders
    expect(seen[2].url).toBe('https://example.com/redir-cross')
    expect(seen[2].headers.get('x-api-key')).toBe('top-secret')
    expect(seen[3].url).toBe('https://cdn.other.test/asset.js')
    expect(seen[3].headers.get('authorization')).toBeNull()
    expect(seen[3].headers.get('cookie')).toBeNull()
    expect(seen[3].headers.get('x-api-key')).toBeNull()
    expect(seen[3].headers.get('user-agent')).toBe('UnlighthouseTest/1.0')
  })

  it('normalizes partial riplh configSettings with complete throttling so Lighthouse HTML reports render safely', () => {
    const rawLhr = {
      lighthouseVersion: '13.7.0',
      requestedUrl: 'https://example.com/',
      finalDisplayedUrl: 'https://example.com/',
      fetchTime: '2026-12-11T00:00:00.000Z',
      configSettings: {
        formFactor: 'mobile',
        throttlingMethod: 'simulate',
      },
      audits: {
        'document-title': {
          id: 'document-title',
          title: 'Document has a `<title>` element',
          description: 'Title',
          score: 1,
          scoreDisplayMode: 'binary',
        },
        'first-contentful-paint': {
          id: 'first-contentful-paint',
          title: 'First Contentful Paint',
          description: 'FCP',
          score: 0.98,
          scoreDisplayMode: 'numeric',
          numericValue: 1200,
          numericUnit: 'millisecond',
          displayValue: '1.2 s',
        },
      },
      categories: {
        performance: {
          id: 'performance',
          title: 'Performance',
          score: 0.98,
          auditRefs: [{ id: 'first-contentful-paint', weight: 10 }],
        },
        seo: {
          id: 'seo',
          title: 'SEO',
          score: 1,
          auditRefs: [{ id: 'document-title', weight: 1 }],
        },
      },
    }

    const result = toLighthouseResult(rawLhr, 'https://example.com/', baseConfig)
    expect(result.configSettings.channel).toBe('riplh')
    expect(result.configSettings.throttling.cpuSlowdownMultiplier).toBe(4)
    expect(result.configSettings.throttling.rttMs).toBe(150)

    const { html, json } = generateReportArtifacts(result)
    expect(html).toContain('<!doctype html>')
    const parsed = JSON.parse(json)
    expect(parsed.configSettings.throttling.cpuSlowdownMultiplier).toBe(4)
    expect(parsed.categories.seo.score).toBe(1)
  })

  it('bypasses Chrome startup in resolveUserConfig for static riplh scans', async () => {
    expect(requiresChrome({ scanner: { engine: 'riplh', riplhLayer: 'static', skipJavascript: true } })).toBe(false)
    expect(requiresChrome({ scanner: { engine: 'riplh', riplhLayer: 'auto', skipJavascript: true } })).toBe(true)
    expect(requiresChrome({ scanner: { engine: 'riplh', riplhLayer: 'static', skipJavascript: false } })).toBe(true)
    expect(requiresChrome({ scanner: { engine: 'lighthouse', skipJavascript: true } })).toBe(true)

    const resolved = await resolveUserConfig({
      site: 'https://example.com',
      scanner: { engine: 'riplh', riplhLayer: 'static', skipJavascript: true },
      chrome: { useSystem: false, useDownloadFallback: false },
    })
    expect(resolved.scanner.engine).toBe('riplh')
    expect(resolved.scanner.riplhLayer).toBe('static')
  })

  it('scopes extraHeaders, Document Basic Auth, cookies, and storage to the scanned origin in CDP sessions', async () => {
    const calls: Array<{ method: string, params: Record<string, any>, sessionId?: string }> = []
    const listeners = new Map<string, Array<(p: any) => void>>()
    const baseTransport: CdpSessionTransport = {
      async send(method, params = {}, sessionId) {
        calls.push({ method, params, sessionId })
        return {}
      },
      on(method, handler, sessionId) {
        const key = `${sessionId}:${method}`
        listeners.set(key, [...(listeners.get(key) || []), handler])
      },
      clearSession(sessionId) {
        for (const k of [...listeners.keys()]) {
          if (k.startsWith(`${sessionId}:`))
            listeners.delete(k)
        }
      },
    }

    const authed = createAuthenticatedCdpTransport(baseTransport, baseConfig)
    const riplhPausedUrls: string[] = []
    authed.on('Fetch.requestPaused', (ev) => {
      riplhPausedUrls.push(ev.request.url)
      void authed.send('Fetch.continueRequest', { requestId: ev.requestId }, 's1')
    }, 's1')

    await authed.send('Fetch.enable', { patterns: [{ resourceType: 'Script', requestStage: 'Request' }] }, 's1')
    expect(calls[0].method).toBe('Fetch.enable')
    expect(calls[0].params.handleAuthRequests).toBe(true)
    expect(calls[0].params.patterns).toContainEqual({ urlPattern: 'https://example.com/*', requestStage: 'Request' })

    // Never uses page-wide Network.setExtraHTTPHeaders (which would leak secrets to third-party origins)
    await authed.send('Page.navigate', { url: 'https://example.com/private' }, 's1')
    const methods = calls.map(c => c.method)
    expect(methods).not.toContain('Network.setExtraHTTPHeaders')
    expect(methods).toContain('Network.setCookies')
    expect(methods).toContain('Page.addScriptToEvaluateOnNewDocument')

    // Main Document paused request gets X-API-Key directly (not forwarded to riplh subresource handler)
    const pausedListeners = listeners.get('s1:Fetch.requestPaused') || []
    for (const fn of pausedListeners) {
      fn({ requestId: 'doc-1', resourceType: 'Document', request: { url: 'https://example.com/private', headers: {} } })
      fn({ requestId: 'js-1', resourceType: 'Script', request: { url: 'https://example.com/app.js', headers: {} } })
      fn({ requestId: 'js-3p', resourceType: 'Script', request: { url: 'https://cdn.thirdparty.test/tag.js', headers: {} } })
    }
    expect(riplhPausedUrls).toEqual(['https://example.com/app.js', 'https://cdn.thirdparty.test/tag.js'])

    const continues = calls.filter(c => c.method === 'Fetch.continueRequest')
    const docContinue = continues.find(c => c.params.requestId === 'doc-1')
    const firstPartyScriptContinue = continues.find(c => c.params.requestId === 'js-1')
    const thirdPartyScriptContinue = continues.find(c => c.params.requestId === 'js-3p')
    expect(docContinue?.params.headers).toContainEqual({ name: 'X-API-Key', value: 'top-secret' })
    expect(firstPartyScriptContinue?.params.headers).toContainEqual({ name: 'X-API-Key', value: 'top-secret' })
    expect(thirdPartyScriptContinue?.params.headers).toBeUndefined()

    // Same-origin Document Basic Auth challenge receives credentials; third-party challenge gets Default
    const authListeners = listeners.get('s1:Fetch.authRequired') || []
    for (const fn of authListeners) {
      fn({ requestId: 'doc-1', authChallenge: { origin: 'https://example.com' } })
      fn({ requestId: 'third-1', authChallenge: { origin: 'https://other.test' } })
    }
    const authResponses = calls.filter(c => c.method === 'Fetch.continueWithAuth')
    expect(authResponses[0].params.authChallengeResponse).toEqual({ response: 'ProvideCredentials', username: 'admin', password: 'secret' })
    expect(authResponses[1].params.authChallengeResponse).toEqual({ response: 'Default' })
  })

  it('shares a single scan cache across concurrent first callers and refuses caching no-store HTTP responses', async () => {
    const ctx = {} as UnlighthouseContext
    const [c1, c2] = await Promise.all([getScanCache(ctx), getScanCache(ctx)])
    expect(c1).toBe(c2)

    const stored = new Map<string, any>()
    const wrapped = wrapCacheableSiteCache({
      getAsset: () => undefined,
      setAsset: () => {},
      getSiteFile: () => undefined,
      setSiteFile: () => {},
      getHttpResponse: url => stored.get(url),
      setHttpResponse: (url, entry) => { stored.set(url, entry) },
    } as SiteAssetCache)

    await wrapped.setHttpResponse?.('https://example.com/secret.js', { status: 200, headers: { 'cache-control': 'private, no-store' } } as any)
    await wrapped.setHttpResponse?.('https://example.com/public.js', { status: 200, headers: { 'cache-control': 'public, max-age=3600' } } as any)
    expect(stored.has('https://example.com/secret.js')).toBe(false)
    expect(stored.has('https://example.com/public.js')).toBe(true)
  })

  it('selects the median riplh sample by performance score', () => {
    const s1 = { categories: { performance: { score: 0.62 } } } as any
    const s2 = { categories: { performance: { score: 0.94 } } } as any
    const s3 = { categories: { performance: { score: 0.81 } } } as any
    expect(pickMedianRiplhRun([s1, s2, s3])).toBe(s3)
  })
})
