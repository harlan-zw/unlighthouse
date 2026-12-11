import type { CdpSessionTransport } from 'riplh'
import type { ResolvedUserConfig } from '../src/types'
import { describe, expect, it } from 'vitest'
import { generateReportArtifacts } from '../src/puppeteer/tasks/lighthouse'
import {
  createAuthenticatedCdpTransport,
  createScopedRiplhFetch,
  pickMedianRiplhRun,
  toLighthouseResult,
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
  it('attaches auth, cookies, and extraHeaders only to same-origin requests and strips them on cross-origin redirects', async () => {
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
    await scoped('https://example.com/redir-same')
    await scoped('https://example.com/redir-cross')

    // Same-origin redirect keeps first-party credentials
    expect(seen[0].url).toBe('https://example.com/redir-same')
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
      // Mirrors riplh@0.2.0 partial configSettings omitting `throttling`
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

  it('injects origin-scoped cookies, headers, storage, and Basic Auth into Layer 2 CDP sessions', async () => {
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
    await authed.send('Fetch.enable', { patterns: [] }, 's1')
    expect(calls[0]).toEqual({ method: 'Fetch.enable', params: { patterns: [], handleAuthRequests: true }, sessionId: 's1' })

    await authed.send('Page.navigate', { url: 'https://example.com/private' }, 's1')
    const methods = calls.map(c => c.method)
    expect(methods).toContain('Network.setCookies')
    expect(methods).toContain('Network.setExtraHTTPHeaders')
    expect(methods).toContain('Page.addScriptToEvaluateOnNewDocument')
    expect(methods[methods.length - 1]).toBe('Page.navigate')

    // Same-origin auth challenge receives credentials; third-party challenge gets Default
    const authListeners = listeners.get('s1:Fetch.authRequired') || []
    for (const fn of authListeners) {
      fn({ requestId: 'r1', authChallenge: { origin: 'https://example.com' } })
      fn({ requestId: 'r2', authChallenge: { origin: 'https://other.test' } })
    }
    const authResponses = calls.filter(c => c.method === 'Fetch.continueWithAuth')
    expect(authResponses[0].params.authChallengeResponse).toEqual({ response: 'ProvideCredentials', username: 'admin', password: 'secret' })
    expect(authResponses[1].params.authChallengeResponse).toEqual({ response: 'Default' })
  })

  it('selects the median riplh sample by performance score', () => {
    const s1 = { categories: { performance: { score: 0.62 } } } as any
    const s2 = { categories: { performance: { score: 0.94 } } } as any
    const s3 = { categories: { performance: { score: 0.81 } } } as any
    expect(pickMedianRiplhRun([s1, s2, s3])).toBe(s3)
  })
})
