import { manualSeeds } from '@unlighthouse/core/seeds'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { fuseSeedsDedup } from '../src/seeds'
import {
  discoverCloudflarePageLinks,
  discoverCloudflareScanUrls,
  readBoundedText,
} from '../src/workflows/discovery'

describe('cloudflare scan discovery', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('deduplicates canonicalized URLs across fuseSeedsDedup and discoverCloudflareScanUrls', async () => {
    const fused = fuseSeedsDedup([
      manualSeeds({
        urls: ['https://example.com', 'https://example.com/about/'],
      }),
      manualSeeds({
        urls: ['https://example.com/', 'https://example.com/about#team'],
      }),
    ])
    const out: string[] = []
    for await (const seed of fused.seeds())
      out.push(seed.url)
    expect(out).toEqual(['https://example.com/', 'https://example.com/about'])

    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      '<urlset><url><loc>https://example.com/</loc></url></urlset>',
      {
        headers: { 'content-type': 'application/xml' },
      },
    )))

    const initial = await discoverCloudflareScanUrls({
      site: 'https://example.com',
      mode: 'site',
      config: {},
    })
    expect(initial.urls).toEqual(['https://example.com/'])
    expect(initial.linkDiscovery).toBe(true)
  })

  it.each([
    { maxRoutes: 2, expected: 2 },
    { maxRoutes: 500, expected: 200 },
    { maxRoutes: false as const, expected: 200 },
  ])('queues $expected sitemap URLs with maxRoutes $maxRoutes', async ({ maxRoutes, expected }) => {
    const locs = Array.from({ length: 300 }, (_, index) => `<url><loc>https://example.com/${index}</loc></url>`)
    vi.stubGlobal('fetch', vi.fn(async () => new Response(
      `<urlset>${locs.join('')}</urlset>`,
      {
        headers: { 'content-type': 'application/xml' },
      },
    )))

    const { urls } = await discoverCloudflareScanUrls({
      site: 'https://example.com',
      mode: 'site',
      config: {
        scanner: { maxRoutes },
      },
    })

    expect(urls).toHaveLength(expected)
  })

  it('keeps only same-origin page links, passes an AbortSignal timeout, and disables automatic redirects', async () => {
    const fetchMock = vi.fn(async () => new Response(`
      <a href="/about#team">About</a>
      <a href="https://other.example/path">Elsewhere</a>
      <a href="/asset.js">Asset</a>
      <a href="mailto:hello@example.com">Mail</a>
    `, {
      headers: { 'content-type': 'text/html; charset=utf-8' },
    }))
    vi.stubGlobal('fetch', fetchMock)

    await expect(discoverCloudflarePageLinks({
      pageUrl: 'https://example.com/',
      site: 'https://example.com/',
      config: {},
    })).resolves.toEqual(['https://example.com/about'])
    expect(fetchMock).toHaveBeenCalledWith('https://example.com/', expect.objectContaining({
      redirect: 'manual',
      signal: expect.any(AbortSignal),
    }))
  })

  it('cancels response.body on non-200, redirect, or non-HTML link discovery responses', async () => {
    const cancelMock = vi.fn(async () => {})
    const makeStream = () => new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('body'))
      },
      cancel: cancelMock,
    })

    vi.stubGlobal('fetch', vi.fn()
      .mockResolvedValueOnce(new Response(makeStream(), {
        status: 302,
        headers: { location: 'https://other.example/' },
      }))
      .mockResolvedValueOnce(new Response(makeStream(), {
        status: 404,
        headers: { 'content-type': 'text/html' },
      }))
      .mockResolvedValueOnce(new Response(makeStream(), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      })))

    await expect(discoverCloudflarePageLinks({ pageUrl: 'https://example.com/a', site: 'https://example.com', config: {} })).resolves.toEqual([])
    await expect(discoverCloudflarePageLinks({ pageUrl: 'https://example.com/b', site: 'https://example.com', config: {} })).resolves.toEqual([])
    await expect(discoverCloudflarePageLinks({ pageUrl: 'https://example.com/c', site: 'https://example.com', config: {} })).resolves.toEqual([])
    expect(cancelMock).toHaveBeenCalledTimes(3)
  })

  it('rejects declared and streamed bodies above the byte cap and cancels declared-over-limit bodies', async () => {
    const cancelMock = vi.fn(async () => {})
    const declaredBody = new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new TextEncoder().encode('small'))
      },
      cancel: cancelMock,
    })
    await expect(readBoundedText(new Response(declaredBody, {
      headers: { 'content-length': '6' },
    }), 5)).rejects.toThrow('exceeds 5 bytes')
    expect(cancelMock).toHaveBeenCalledOnce()

    const streamed = new Response(new ReadableStream<Uint8Array>({
      start(controller) {
        controller.enqueue(new Uint8Array(6))
        controller.close()
      },
    }))
    await expect(readBoundedText(streamed, 5)).rejects.toThrow('exceeds 5 bytes')
  })
})
