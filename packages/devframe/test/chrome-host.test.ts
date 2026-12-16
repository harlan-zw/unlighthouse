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

  it('compares a repeat audit of the page with the previous one', async () => {
    fakeChrome({ id: 7, url: 'https://example.com/' }, async () => [
      {
        result: { url: 'https://example.com/', html: PAGE },
      },
    ])
    const panel = await host()

    const first = ok(await panel.audit({ page: 'https://example.com/' }))
    const second = ok(await panel.audit({ page: 'https://example.com/' }))

    expect(first.previousCapturedAt).toBeNull()
    expect(second.previousCapturedAt).toBe(first.capturedAt)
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
