import { afterEach, describe, expect, it, vi } from 'vitest'
import { createScanPreviewIo, resolveScanPreview } from '../src/scan/preview'

const site = 'https://example.com/'
const urls = (values: string[], cloudflareTrapLinks = 0) => ({ _tag: 'Urls' as const, urls: values, cloudflareTrapLinks })

describe('resolveScanPreview', () => {
  it('returns one page without performing discovery', async () => {
    const inspectSitemap = vi.fn()
    const inspectHomepage = vi.fn()

    await expect(resolveScanPreview({ site, mode: 'page' }, { inspectSitemap, inspectHomepage })).resolves.toMatchObject({
      status: 'ready',
      urlCount: 1,
      source: 'single-page',
    })
    expect(inspectSitemap).not.toHaveBeenCalled()
    expect(inspectHomepage).not.toHaveBeenCalled()
  })

  it('prefers the sitemap count', async () => {
    const inspectHomepage = vi.fn()
    const result = await resolveScanPreview({ site, mode: 'site' }, {
      inspectSitemap: async () => urls([site, `${site}about`, `${site}contact`]),
      inspectHomepage,
    })

    expect(result).toMatchObject({
      status: 'ready',
      urlCount: 3,
      source: 'sitemap',
      confidence: 'high',
    })
    expect(inspectHomepage).not.toHaveBeenCalled()
  })

  it('falls back to homepage links and marks the count approximate', async () => {
    const result = await resolveScanPreview({ site, mode: 'site' }, {
      inspectSitemap: async () => urls([]),
      inspectHomepage: async () => urls([site, `${site}about`, `${site}pricing`]),
    })

    expect(result).toMatchObject({
      status: 'ready',
      urlCount: 3,
      source: 'homepage',
      confidence: 'low',
    })
  })

  it('surfaces rate limits without performing another probe', async () => {
    const inspectHomepage = vi.fn()
    const result = await resolveScanPreview({ site, mode: 'site' }, {
      inspectSitemap: async () => ({ _tag: 'Blocked', reason: 'rate-limited', retryAfterSeconds: 60 }),
      inspectHomepage,
    })

    expect(result).toMatchObject({ status: 'blocked', reason: 'rate-limited', retryAfterSeconds: 60 })
    expect(inspectHomepage).not.toHaveBeenCalled()
  })

  it('reports Cloudflare trap links filtered from a homepage estimate', async () => {
    const result = await resolveScanPreview({ site, mode: 'site' }, {
      inspectSitemap: async () => urls([]),
      inspectHomepage: async () => urls([site, `${site}about`], 3),
    })

    expect(result).toMatchObject({
      status: 'ready',
      urlCount: 2,
      warnings: ['cloudflare-trap-links'],
    })
  })

  it('returns an advisory unavailable result when both checks fail', async () => {
    const result = await resolveScanPreview({ site, mode: 'site' }, {
      inspectSitemap: async () => Promise.reject(new Error('sitemap blocked')),
      inspectHomepage: async () => Promise.reject(new Error('homepage blocked')),
    })

    expect(result).toEqual({
      status: 'unavailable',
      site,
      mode: 'site',
      reason: 'discovery-unavailable',
    })
  })
})

describe('createScanPreviewIo — same-origin redirect boundary', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('refuses to follow cross-origin redirects on robots.txt and homepage probes', async () => {
    const requestedUrls: string[] = []
    const fetchMock = vi.fn(async (input: string | URL | Request, init?: RequestInit): Promise<Response> => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      requestedUrls.push(url)
      if (url === 'https://example.com/' || url === 'https://example.com/robots.txt') {
        const location = 'http://169.254.169.254/latest/meta-data'
        if (init?.redirect !== 'manual')
          return fetchMock(location, init)
        return new Response(null, {
          status: 302,
          headers: { location },
        })
      }
      if (url === 'https://example.com/same-origin-start') {
        const location = 'https://example.com/same-origin-final'
        if (init?.redirect !== 'manual')
          return fetchMock(location, init)
        return new Response(null, {
          status: 302,
          headers: { location },
        })
      }
      if (url === 'https://example.com/same-origin-final') {
        return new Response('<html><body><a href="/about">about</a></body></html>', {
          status: 200,
          headers: { 'content-type': 'text/html' },
        })
      }
      return new Response('<html><body><a href="/leaked">leaked</a></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    })
    vi.stubGlobal('fetch', fetchMock)

    const io = createScanPreviewIo({})
    await expect(io.inspectHomepage('https://example.com/')).rejects.toThrow()
    expect(requestedUrls.some(u => u.includes('169.254.169.254'))).toBe(false)

    requestedUrls.length = 0
    await io.inspectSitemap('https://example.com/')
    expect(requestedUrls.some(u => u.includes('169.254.169.254'))).toBe(false)

    // Same-origin redirect still works cleanly.
    const sameOrigin = await io.inspectHomepage('https://example.com/same-origin-start')
    expect(sameOrigin._tag).toBe('Urls')
  })
})
