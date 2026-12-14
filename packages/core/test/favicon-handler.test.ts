import type { Logger } from '@unlighthouse/contracts'
import type { CreateFaviconHandlerOptions } from '../src/api/favicon'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { createHttpRouter } from '@unlighthouse/core/api/http'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { createApp, H3, toWebHandler } from 'h3'
import { describe, expect, it, vi } from 'vitest'
import { testHandlerCtx } from '../../../test/helpers/contracts'
import { createFaviconHandler, normalizeFaviconDomain } from '../src/api/favicon'

const EXPECTED_BLANK_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='),
  c => c.charCodeAt(0),
)

const EXPECTED_CACHE_CONTROL = 'public, max-age=604800, s-maxage=2592000, immutable'

function mountFavicon(opts?: CreateFaviconHandlerOptions): (req: Request) => Promise<Response> {
  const router = new H3()
  router.get('/favicon', createFaviconHandler(opts))
  const app = createApp()
  app.use(router)
  return toWebHandler(app)
}

function makeLogger(): Logger {
  const logger: Logger = {
    debug: vi.fn(),
    info: vi.fn(),
    warn: vi.fn(),
    error: vi.fn(),
    log: vi.fn(),
    success: vi.fn(),
    trace: vi.fn(),
    withTag: () => logger,
  }
  return logger
}

describe('normalizeFaviconDomain', () => {
  it('strips sc-domain:, protocol, path, and trailing :port while trimming and lowercasing', () => {
    expect(normalizeFaviconDomain('  https://Example.COM:8443/some/path?x=1  ')).toBe('example.com')
    expect(normalizeFaviconDomain('sc-domain:Sub.Example.COM')).toBe('sub.example.com')
    expect(normalizeFaviconDomain('http://127.0.0.1:4199/')).toBe('127.0.0.1')
    expect(normalizeFaviconDomain('example.com:8443')).toBe('example.com')
    expect(normalizeFaviconDomain(undefined)).toBe('')
  })
})

describe('createFaviconHandler', () => {
  it('proxies valid public domains with cache and content-type headers', async () => {
    const iconBytes = new Uint8Array([137, 80, 78, 71, 1, 2, 3])
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(iconBytes, {
        status: 200,
        headers: { 'content-type': 'image/x-icon' },
      }),
    )
    const handle = mountFavicon({ fetchFn })

    const res = await handle(new Request('http://test.local/favicon?domain=example.com:8443&fallback=blank'))

    expect(res.status).toBe(200)
    expect(fetchFn).toHaveBeenCalledTimes(1)
    expect(fetchFn).toHaveBeenCalledWith(
      'https://www.google.com/s2/favicons?domain=example.com&sz=128',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    )
    expect(res.headers.get('content-type')).toBe('image/x-icon')
    expect(res.headers.get('cache-control')).toBe(EXPECTED_CACHE_CONTROL)
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(iconBytes)
  })

  it('strips sc-domain: prefix before proxying upstream', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(
      new Response(new Uint8Array([1, 2, 3]), {
        status: 200,
        headers: { 'content-type': 'image/png' },
      }),
    )
    const handle = mountFavicon({ fetchFn })

    const res = await handle(new Request('http://test.local/favicon?domain=sc-domain:docs.nuxt.com'))

    expect(res.status).toBe(200)
    expect(fetchFn).toHaveBeenCalledWith(
      'https://www.google.com/s2/favicons?domain=docs.nuxt.com&sz=128',
      expect.objectContaining({
        signal: expect.any(AbortSignal),
      }),
    )
  })

  it('returns 200 blank PNG for loopback and IP literals when fallback=blank without calling upstream', async () => {
    const fetchFn = vi.fn<typeof fetch>()
    const handle = mountFavicon({ fetchFn })

    for (const domain of [
      '127.0.0.1:4199',
      'localhost',
      '::1',
      '10.0.0.5',
      'intranet',
    ]) {
      const res = await handle(new Request(`http://test.local/favicon?domain=${encodeURIComponent(domain)}&fallback=blank`))
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/png')
      expect(res.headers.get('cache-control')).toBe(EXPECTED_CACHE_CONTROL)
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(EXPECTED_BLANK_PNG)
    }

    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('returns 400 for missing or non-public domains without fallback=blank', async () => {
    const fetchFn = vi.fn<typeof fetch>()
    const handle = mountFavicon({ fetchFn })

    for (const url of [
      'http://test.local/favicon',
      'http://test.local/favicon?domain=localhost',
      'http://test.local/favicon?domain=127.0.0.1:4199',
      'http://test.local/favicon?domain=not-a-public-host',
    ]) {
      const res = await handle(new Request(url))
      expect(res.status).toBe(400)
    }

    expect(fetchFn).not.toHaveBeenCalled()
  })

  it('returns blank PNG when upstream fails or throws and fallback=blank is set', async () => {
    const logger = makeLogger()
    const failingStatusFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 404 }))
    const handleStatus = mountFavicon({ fetchFn: failingStatusFetch, logger })

    const statusRes = await handleStatus(new Request('http://test.local/favicon?domain=example.com&fallback=blank'))
    expect(statusRes.status).toBe(200)
    expect(statusRes.headers.get('content-type')).toBe('image/png')
    expect(statusRes.headers.get('cache-control')).toBe(EXPECTED_CACHE_CONTROL)
    expect(new Uint8Array(await statusRes.arrayBuffer())).toEqual(EXPECTED_BLANK_PNG)

    const throwingFetch = vi.fn<typeof fetch>().mockRejectedValue(new Error('network timeout'))
    const handleThrow = mountFavicon({ fetchFn: throwingFetch, logger })

    const throwRes = await handleThrow(new Request('http://test.local/favicon?domain=example.com&fallback=blank'))
    expect(throwRes.status).toBe(200)
    expect(new Uint8Array(await throwRes.arrayBuffer())).toEqual(EXPECTED_BLANK_PNG)
    expect(logger.warn).toHaveBeenCalled()
  })

  it('returns 404 when upstream fails without fallback=blank', async () => {
    const fetchFn = vi.fn<typeof fetch>().mockResolvedValue(new Response(null, { status: 502 }))
    const handle = mountFavicon({ fetchFn })

    const res = await handle(new Request('http://test.local/favicon?domain=example.com'))
    expect(res.status).toBe(404)
  })

  it('mounts GET /favicon on createHttpRouter', async () => {
    const router = createHttpRouter({
      handlers: createHandlers(),
      ctx: testHandlerCtx(memoryStorage()),
    })
    const app = createApp()
    app.use(router)
    const handle = toWebHandler(app)

    const res = await handle(new Request('http://test.local/favicon?domain=localhost&fallback=blank'))
    expect(res.status).toBe(200)
    expect(res.headers.get('content-type')).toBe('image/png')
    expect(new Uint8Array(await res.arrayBuffer())).toEqual(EXPECTED_BLANK_PNG)
  })
})
