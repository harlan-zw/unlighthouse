import type { Auditor, AuditorReport } from '@unlighthouse/contracts/ports'
import type { AuditorContext, PageAudit } from '../src/index'
import { initDevframe } from 'devframe/initiate'
import { createRpcClient } from 'devframe/rpc/client'
import { createWsRpcChannel } from 'devframe/rpc/transports/ws-client'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { WebSocket } from 'ws'
import { createUnlighthouseDevframe } from '../src/index'
import { readDescription } from '../src/summary'

vi.stubGlobal('WebSocket', WebSocket)

function node(selector: string) {
  return {
    node: { selector, snippet: `<${selector}>` },
  }
}

/** A Lighthouse-shaped report. `scores` overrides category scores. */
function report(url: string, scores: Partial<Record<string, number>> = {}): AuditorReport {
  return {
    lighthouseVersion: '13.7.0',
    requestedUrl: url,
    finalUrl: url,
    fetchTime: '2026-12-16T00:00:00.000Z',
    categories: {
      performance: {
        score: scores.performance ?? 0.72,
        auditRefs: [
          { id: 'largest-contentful-paint', weight: 25, group: 'metrics' },
          { id: 'unminified-javascript', weight: 0, group: 'diagnostics' },
          { id: 'lcp-lazy-loaded', weight: 0, group: 'diagnostics' },
        ],
      },
      accessibility: {
        score: scores.accessibility ?? 0.81,
        auditRefs: [
          { id: 'image-alt', weight: 10 },
          { id: 'color-contrast', weight: 7 },
          { id: 'heading-order', weight: 3 },
          { id: 'aria-allowed-role', weight: 0 },
        ],
      },
      seo: {
        score: 1,
        auditRefs: [
          { id: 'document-title', weight: 1 },
        ],
      },
    },
    audits: {
      'largest-contentful-paint': {
        id: 'largest-contentful-paint',
        title: 'Largest Contentful Paint',
        score: 0.4,
        scoreDisplayMode: 'numeric',
        numericValue: 4900,
        displayValue: '4.9 s',
      },
      'cumulative-layout-shift': {
        id: 'cumulative-layout-shift',
        title: 'CLS',
        score: 1,
        scoreDisplayMode: 'numeric',
        numericValue: 0.002,
      },
      'unminified-javascript': {
        id: 'unminified-javascript',
        title: 'Minify JavaScript',
        score: 0,
        scoreDisplayMode: 'metricSavings',
        displayValue: 'Est savings of 373 KiB',
      },
      'lcp-lazy-loaded': {
        id: 'lcp-lazy-loaded',
        title: 'LCP image is lazy-loaded',
        score: 0,
        scoreDisplayMode: 'metricSavings',
        metricSavings: { LCP: 640, CLS: 0 },
      },
      'image-alt': {
        id: 'image-alt',
        title: 'Image elements have `[alt]` attributes',
        description: 'Informative elements should aim for short text. [Learn more about the `alt` attribute](https://dequeuniversity.com/rules/axe/4.10/image-alt).',
        score: 0,
        scoreDisplayMode: 'binary',
        details: {
          type: 'table',
          items: [
            'img.a',
            'img.b',
            'img.c',
            'img.d',
            'img.e',
            'img.f',
            'img.g',
          ].map(node),
        },
      },
      'color-contrast': {
        id: 'color-contrast',
        title: 'Contrast',
        score: 0,
        scoreDisplayMode: 'binary',
        details: {
          type: 'table',
          items: [
            node('p.faint'),
          ],
        },
      },
      'heading-order': {
        id: 'heading-order',
        title: 'Heading order',
        score: 1,
        scoreDisplayMode: 'binary',
      },
      'aria-allowed-role': {
        id: 'aria-allowed-role',
        title: 'ARIA role',
        score: null,
        scoreDisplayMode: 'notApplicable',
      },
      'document-title': {
        id: 'document-title',
        title: 'Title',
        score: 1,
        scoreDisplayMode: 'binary',
      },
    },
  }
}

function fakeAuditor(audit: (url: string) => Promise<AuditorReport> = async url => report(url)) {
  const calls: { url: string, device?: string }[] = []
  const auditor: Auditor = {
    capabilities: {
      reliablePerfScores: true,
      reliableFieldData: false,
      supportsThrottling: true,
      categories: [],
    },
    audit: vi.fn(async (url, _page, opts) => {
      calls.push({ url, device: opts?.device })
      return audit(url)
    }),
    close: vi.fn(),
  }
  return { auditor, calls }
}

let instance: ReturnType<typeof initDevframe> | undefined

afterEach(async () => {
  await instance?.close()
  instance = undefined
  vi.useRealTimers()
})

/** Boot the devframe's real node side and call it over a WebSocket, as the panel does. */
async function boot(options: Parameters<typeof createUnlighthouseDevframe>[0], devServerUrls?: string[]) {
  const devframe = createUnlighthouseDevframe(options, devServerUrls
    ? {
        urls: () => devServerUrls,
      }
    : undefined)
  instance = initDevframe(devframe, {
    base: '/__unlighthouse/',
    distDir: false,
    host: '127.0.0.1',
    ws: { sidecar: true },
    auth: false,
  })
  await instance.ready
  const meta = instance.connectionMeta().websocket as { port: number, path: string }
  const rpc = createRpcClient<any, any>({}, {
    channel: createWsRpcChannel({ url: `ws://127.0.0.1:${meta.port}/${meta.path}` }),
  })
  return {
    context: () => rpc.$call('unlighthouse:get-context') as Promise<AuditorContext>,
    audit: (input: { page: string, device?: 'mobile' | 'desktop', reuse?: boolean }) => rpc.$call('unlighthouse:audit-page', input) as Promise<PageAudit>,
  }
}

function ok(audit: PageAudit): Extract<PageAudit, { _tag: 'Ok' }> {
  if (audit._tag !== 'Ok')
    throw new Error(`Expected an Ok audit, got ${JSON.stringify(audit)}`)
  return audit
}

describe('page audit', () => {
  it('reads category scores, lab metrics, and failing audits ranked by weight', async () => {
    const devframe = await boot({ auditor: fakeAuditor().auditor }, ['http://localhost:5173/'])

    const audit = ok(await devframe.audit({ page: '/pricing' }))

    expect(audit.url).toBe('http://localhost:5173/pricing')
    expect(audit.categories.map(c => [c.id, c.score])).toEqual([
      ['performance', 0.72],
      ['accessibility', 0.81],
      ['seo', 1],
    ])
    expect(audit.metrics.find(m => m.id === 'lcp')).toMatchObject({ value: 4900, score: 0.4 })
    expect(audit.findings.map(f => f.id)).toEqual([
      'lcp-lazy-loaded',
      'unminified-javascript',
      'image-alt',
      'color-contrast',
    ])
  })

  it('keeps five affected elements, the total, and the docs link', async () => {
    const devframe = await boot({ auditor: fakeAuditor().auditor }, ['http://localhost:5173/'])

    const finding = ok(await devframe.audit({ page: '/' })).findings.find(f => f.id === 'image-alt')!

    expect(finding.items).toHaveLength(5)
    expect(finding.items[0]).toEqual({ selector: 'img.a', snippet: '<img.a>' })
    expect(finding.itemCount).toBe(7)
    expect(finding.description).toBe('Informative elements should aim for short text.')
    expect(finding.docsUrl).toBe('https://dequeuniversity.com/rules/axe/4.10/image-alt')
  })

  it('compares each audit with the previous audit of the same page and device', async () => {
    let accessibility = 0.81
    const devframe = await boot({ auditor: fakeAuditor(async url => report(url, { accessibility })).auditor }, ['http://localhost:5173/'])

    const first = ok(await devframe.audit({ page: '/' }))
    accessibility = 0.9
    const second = ok(await devframe.audit({ page: '/' }))
    const desktop = ok(await devframe.audit({ page: '/', device: 'desktop' }))

    expect(first.categories.find(c => c.id === 'accessibility')?.previousScore).toBeNull()
    expect(second.categories.find(c => c.id === 'accessibility')).toMatchObject({ score: 0.9, previousScore: 0.81 })
    expect(desktop.previousCapturedAt).toBeNull()
  })

  it('joins concurrent audits of the same page into one run', async () => {
    const { auditor, calls } = fakeAuditor()
    const devframe = await boot({ auditor }, ['http://localhost:5173/'])

    await Promise.all([
      devframe.audit({ page: '/' }),
      devframe.audit({ page: 'http://localhost:5173/' }),
    ])

    expect(calls).toEqual([
      { url: 'http://localhost:5173/', device: 'mobile' },
    ])
  })

  it('marks the audits every dev server fails, only on a dev server', async () => {
    const devServer = await boot({ auditor: fakeAuditor().auditor }, ['http://localhost:5173/'])
    const onDevServer = ok(await devServer.audit({ page: '/' }))
    await instance?.close()
    const standalone = await boot({ auditor: fakeAuditor().auditor, site: 'https://example.com' })
    const onSite = ok(await standalone.audit({ page: '/' }))

    expect(onDevServer.findings.filter(f => f.devServerOnly).map(f => f.id)).toEqual(['unminified-javascript'])
    expect(onSite.findings.some(f => f.devServerOnly)).toBe(false)
  })

  it('reports a refused connection as an unreachable dev server', async () => {
    const refused = Object.assign(new TypeError('fetch failed'), {
      cause: { code: 'ECONNREFUSED' },
    })
    const devframe = await boot({ auditor: fakeAuditor(async () => { throw refused }).auditor }, ['http://localhost:5173/'])

    expect(await devframe.audit({ page: '/' })).toEqual({ _tag: 'Unreachable', url: 'http://localhost:5173/', message: 'connection refused' })
  })

  it.each([
    ['spawn /opt/chrome ENOENT', '/opt/chrome'],
    ['No Chrome or chrome-headless-shell executable found. Set RIPLH_CHROME_PATH or pass executablePath.', null],
  ])('reports a missing Chrome from %j', async (message, executablePath) => {
    const devframe = await boot({ auditor: fakeAuditor(async () => {
      throw new Error(message)
    }).auditor }, ['http://localhost:5173/'])

    expect(await devframe.audit({ page: '/' })).toEqual({ _tag: 'ChromeMissing', url: 'http://localhost:5173/', executablePath })
  })

  it('reuses the last audit until a source file changes', async () => {
    const { auditor, calls } = fakeAuditor()
    const changes: (() => void)[] = []
    const devframe = createUnlighthouseDevframe({ auditor }, {
      urls: () => ['http://localhost:5173/'],
      onChange: fn => changes.push(fn),
    })
    instance = initDevframe(devframe, {
      base: '/__unlighthouse/',
      distDir: false,
      host: '127.0.0.1',
      ws: { sidecar: true },
      auth: false,
    })
    await instance.ready
    const meta = instance.connectionMeta().websocket as { port: number, path: string }
    const rpc = createRpcClient<any, any>({}, {
      channel: createWsRpcChannel({ url: `ws://127.0.0.1:${meta.port}/${meta.path}` }),
    })
    const audit = (reuse: boolean) => rpc.$call('unlighthouse:audit-page', { page: '/', reuse }) as Promise<PageAudit>

    const first = ok(await audit(true))
    expect(ok(await audit(true))).toEqual(first)
    changes.forEach(fn => fn())
    await audit(true)
    await audit(false)

    expect(calls).toHaveLength(3)
  })

  it('runs every audit fresh when the host reports no source changes', async () => {
    const { auditor, calls } = fakeAuditor()
    const devframe = await boot({ auditor }, ['http://localhost:5173/'])

    await devframe.audit({ page: '/', reuse: true })
    await devframe.audit({ page: '/', reuse: true })

    expect(calls).toHaveLength(2)
  })

  it('closes the auditor after it sits idle', async () => {
    const { auditor } = fakeAuditor()
    const devframe = await boot({ auditor, idleCloseMs: 20 }, ['http://localhost:5173/'])

    await devframe.audit({ page: '/' })
    await vi.waitFor(() => expect(auditor.close).toHaveBeenCalledOnce())
  })
})

describe('target policy', () => {
  it.each([
    ['about', 'http://localhost:5173/about'],
    ['//about', 'http://localhost:5173/about'],
    ['/about?tab=1#top', 'http://localhost:5173/about?tab=1'],
    ['localhost:3000/docs', 'http://localhost:3000/docs'],
    ['http://127.0.0.1:4000/', 'http://127.0.0.1:4000/'],
    ['http://app.localhost/', 'http://app.localhost/'],
  ])('audits %s as %s', async (page, url) => {
    const devframe = await boot({ auditor: fakeAuditor().auditor }, ['http://localhost:5173/'])

    expect(ok(await devframe.audit({ page })).url).toBe(url)
  })

  it('refuses an origin that is not the dev server or the site option', async () => {
    const { auditor, calls } = fakeAuditor()
    const devframe = await boot({ auditor, site: 'example.com' }, ['http://localhost:5173/'])

    expect(await devframe.audit({ page: 'https://evil.test/' })).toMatchObject({ _tag: 'OriginNotAllowed', origin: 'https://evil.test' })
    expect(ok(await devframe.audit({ page: 'https://example.com/blog' })).url).toBe('https://example.com/blog')
    expect(calls.map(call => call.url)).toEqual(['https://example.com/blog'])
  })

  it('asks for a full URL before it knows the dev server address', async () => {
    const devframe = await boot({ auditor: fakeAuditor().auditor }, [])

    expect(await devframe.audit({ page: '/about' })).toEqual({ _tag: 'OriginUnknown', page: '/about' })
    expect(await devframe.context()).toMatchObject({ origin: null, devServer: true, layer: 'auto' })
  })

  it.each(['   ', 'javascript:alert(1)', 'file:///etc/passwd'])('rejects %j', async (page) => {
    const devframe = await boot({ auditor: fakeAuditor().auditor }, ['http://localhost:5173/'])

    expect((await devframe.audit({ page }))._tag).toBe('InvalidPage')
  })
})

describe('audit descriptions', () => {
  it('keeps link labels, drops "Learn more", and returns the last link', () => {
    expect(readDescription('Use [semantic HTML](https://a.test/html) for buttons. [Learn more](https://a.test/docs).')).toEqual({
      description: 'Use semantic HTML for buttons.',
      docsUrl: 'https://a.test/docs',
    })
  })

  it('leaves brackets that are not links alone', () => {
    expect(readDescription('Set `[alt]` on images and [x](not a url).').description).toBe('Set `[alt]` on images and [x](not a url).')
  })

  it('reads crafted brackets in linear time', () => {
    const crafted = `[${'[\\'.repeat(50_000)}${'[!](http:'.repeat(50_000)}`
    const started = performance.now()
    readDescription(crafted)
    expect(performance.now() - started).toBeLessThan(500)
  })
})
