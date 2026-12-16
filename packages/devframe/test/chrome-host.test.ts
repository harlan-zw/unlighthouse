import type { PageAudit } from '../src/shared/protocol'
import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { beforeEach, describe, expect, it, vi } from 'vitest'

// The panel loads riplh's WebAssembly over fetch. Node loads the same file from disk.
vi.mock('riplh/wasm', async (importOriginal) => {
  const riplh = await importOriginal<typeof import('riplh/wasm')>()
  const root = dirname(dirname(createRequire(import.meta.url).resolve('riplh/wasm')))
  riplh.initSync({
    module: readFileSync(join(root, 'wasm/riplh_edge_bg.wasm')),
  })
  return {
    ...riplh,
    default: async () => {},
  }
})

const PAGE = '<!DOCTYPE html><html lang="en"><head><title>Pricing</title></head><body><main><h1>Pricing</h1><img src="/chart.png"></main></body></html>'

function capture(url: string, overrides: Record<string, unknown> = {}) {
  return async () => [
    {
      result: {
        url,
        html: PAGE,
        title: 'Pricing',
        pageLoad: true,
        response: {
          statusCode: 200,
          ttfbMs: 120,
          transferBytes: 4000,
          protocol: 'h2',
        },
        vitals: {
          ttfb: 180,
          fcp: 900,
          lcp: 1400,
          cls: 0.02,
        },
        stylesheets: [],
        ...overrides,
      },
    },
  ]
}

function fakeChrome(tab: { id?: number, url?: string }, executeScript: () => Promise<unknown>) {
  const listeners = () => ({
    addListener: vi.fn(),
    removeListener: vi.fn(),
  })
  const chrome = {
    tabs: {
      query: vi.fn(async () => [
        { active: true, ...tab },
      ]),
      onActivated: listeners(),
      onUpdated: listeners(),
    },
    windows: {
      getCurrent: vi.fn(async () => ({ id: 1, type: 'normal' })),
      onFocusChanged: listeners(),
    },
    scripting: {
      executeScript: vi.fn(executeScript),
    },
    permissions: {
      request: vi.fn(async () => true),
    },
  }
  vi.stubGlobal('chrome', chrome)
  return chrome
}

async function host() {
  const { createChromeHost } = await import('../extension/chrome-host')
  return createChromeHost()
}

function ok(audit: PageAudit): Extract<PageAudit, { _tag: 'Ok' }> {
  if (audit._tag !== 'Ok')
    throw new Error(`Expected an Ok audit, got ${JSON.stringify(audit)}`)
  return audit
}

beforeEach(() => {
  vi.unstubAllGlobals()
})

describe('chrome extension host', () => {
  it('audits the rendered DOM of the active tab in the browser', async () => {
    fakeChrome({ id: 7, url: 'https://example.com/pricing' }, async () => [
      {
        result: { url: 'https://example.com/pricing', html: PAGE },
      },
    ])
    const panel = await host()

    const audit = ok(await panel.audit({ page: 'https://example.com/pricing' }))

    expect(audit.layer).toBe('static')
    expect(audit.path).toBe('/pricing')
    expect(audit.findings.some(finding => finding.id === 'image-alt')).toBe(true)
    expect(Date.now() - Date.parse(audit.capturedAt)).toBeLessThan(60_000)
  })

  it('shows the page load\'s own measurements, scored by Web Vitals bands', async () => {
    fakeChrome({ id: 7, url: 'https://example.com/pricing' }, capture('https://example.com/pricing', {
      vitals: {
        ttfb: 180,
        fcp: 900,
        lcp: 3100,
        cls: 0.3,
      },
    }))
    const panel = await host()

    const audit = ok(await panel.audit({ page: 'https://example.com/pricing' }))

    expect(audit.capture).toBe('page-load')
    expect(audit.metrics.map(m => [m.id, m.value, m.score])).toEqual([
      ['lcp', 3100, 0.5],
      ['cls', 0.3, 0],
      ['fcp', 900, 1],
      ['ttfb', 180, 1],
    ])
  })

  it('shows no load measurements for a client-side route', async () => {
    fakeChrome({ id: 7, url: 'https://example.com/blog' }, capture('https://example.com/blog', { pageLoad: false, response: null, vitals: null }))
    const panel = await host()

    const audit = ok(await panel.audit({ page: 'https://example.com/blog' }))

    expect(audit.capture).toBe('client-route')
    expect(audit.metrics).toEqual([])
  })

  it('leaves out a performance score and audits that need a network trace', async () => {
    fakeChrome({ id: 7, url: 'https://example.com/' }, capture('https://example.com/'))
    const panel = await host()

    const audit = ok(await panel.audit({ page: 'https://example.com/' }))

    expect(audit.categories.find(c => c.id === 'performance')?.score ?? null).toBeNull()
    expect(audit.findings.map(f => f.id)).not.toContain('document-latency-insight')
    expect(audit.findings.map(f => f.id)).not.toContain('target-size')
  })

  it('compares with the page\'s audit from an earlier visit, not with late content in the same visit', async () => {
    const chrome = fakeChrome({ id: 7, url: 'https://example.com/' }, capture('https://example.com/'))
    const panel = await host()
    panel.followPage?.(() => {})
    await vi.waitFor(() => expect(chrome.windows.getCurrent).toHaveBeenCalled())

    const firstVisit = ok(await panel.audit({ page: 'https://example.com/' }))
    const lateContent = ok(await panel.audit({ page: 'https://example.com/' }))
    // Switching back to the tab starts a new visit.
    chrome.tabs.onActivated.addListener.mock.calls[0]![0]()
    await new Promise(resolve => setTimeout(resolve, 200))
    const secondVisit = ok(await panel.audit({ page: 'https://example.com/' }))

    expect(firstVisit.previousCapturedAt).toBeNull()
    expect(lateContent.previousCapturedAt).toBeNull()
    expect(secondVisit.previousCapturedAt).toBe(lateContent.capturedAt)
  })

  it('arms the late-content watch only on the first audit of a visit', async () => {
    const chrome = fakeChrome({ id: 7, url: 'https://example.com/' }, capture('https://example.com/'))
    const panel = await host()

    await panel.audit({ page: 'https://example.com/' })
    await panel.audit({ page: 'https://example.com/' })

    expect(chrome.scripting.executeScript.mock.calls.map(call => (call as any)[0].args)).toEqual([
      [true],
      [false],
    ])
  })

  it.each([
    'chrome://extensions/',
    'https://chromewebstore.google.com/detail/x',
  ])('does not try to read %s', async (url) => {
    const chrome = fakeChrome({ id: 7, url }, async () => [])
    const panel = await host()

    expect(await panel.audit({ page: url })).toEqual({ _tag: 'RestrictedPage', url })
    expect(chrome.scripting.executeScript).not.toHaveBeenCalled()
  })

  it('asks for access when Chrome refuses to read the tab', async () => {
    fakeChrome({ id: 7 }, async () => {
      throw new Error('Cannot access contents of the page. Extension manifest must request permission to access the respective host.')
    })
    const panel = await host()

    expect(await panel.audit({ page: 'tab:7' })).toEqual({ _tag: 'PermissionRequired', url: null })
  })

  it('requests access to every http and https site', async () => {
    const chrome = fakeChrome({ id: 7 }, async () => [])
    const panel = await host()

    expect(await panel.requestAccess?.()).toBe(true)
    expect(chrome.permissions.request).toHaveBeenCalledWith({
      origins: ['https://*/*', 'http://*/*'],
    })
  })
})
