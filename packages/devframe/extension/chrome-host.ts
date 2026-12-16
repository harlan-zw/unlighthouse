import type { AuditorReport } from '@unlighthouse/contracts/ports'
import type { PanelHost } from '../app/host'
import type { CategoryId, PageAudit, PageLocation } from '../src/shared/protocol'
import initRiplh, { auditHtml } from 'riplh/wasm'
import wasmUrl from 'riplh/wasm/riplh_edge_bg.wasm?url'
import { errorMessage } from '../app/host'
import pkg from '../package.json' with { type: 'json' }
import { summarizeReport } from '../src/summary'

/** Host access for every site. Asked for at runtime, so the default install reads only the tab you open the panel on. */
const ALL_SITES = ['https://*/*', 'http://*/*']

/** Hosts no extension may read, besides non-http(s) schemes. */
const RESTRICTED_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com'])

interface Capture {
  url: string
  html: string
}

function isRestricted(url: URL): boolean {
  return !/^https?:$/.test(url.protocol) || RESTRICTED_HOSTS.has(url.hostname)
}

/** Reads the rendered DOM, so the audit sees what scripts built, not only the server's HTML. */
function readPage(): Capture {
  const doctype = document.doctype
    ? `<!DOCTYPE ${document.doctype.name}>`
    : ''
  return { url: location.href, html: doctype + document.documentElement.outerHTML }
}

/** The active tab of the panel's window. A panel opened as its own popup follows the most recently used normal window instead. */
async function activeTab(windowId: number | null): Promise<chrome.tabs.Tab | undefined> {
  const tabs = await chrome.tabs.query(windowId === null
    ? { active: true, windowType: 'normal' }
    : { active: true, windowId })
  return tabs.reduce<chrome.tabs.Tab | undefined>((latest, next) =>
    !latest || (next.lastAccessed ?? 0) > (latest.lastAccessed ?? 0)
      ? next
      : latest, undefined)
}

/**
 * The panel in the Chrome side panel. It reads the active tab's rendered DOM
 * and audits it in the panel with riplh's WebAssembly build: no server, no API
 * key, and no data leaves the browser.
 */
export function createChromeHost(): PanelHost {
  const ready = initRiplh({ module_or_path: wasmUrl })
  const previous = new Map<string, { capturedAt: string, scores: Partial<Record<CategoryId, number | null>> }>()
  let windowId: number | null = null

  async function capture(tab: chrome.tabs.Tab): Promise<Capture | Exclude<PageAudit, { _tag: 'Ok' }>> {
    const url = tab.url
      ? URL.parse(tab.url)
      : null
    if (url && isRestricted(url))
      return { _tag: 'RestrictedPage', url: url.href }
    if (tab.id === undefined)
      return { _tag: 'PermissionRequired', url: null }
    try {
      const [result] = await chrome.scripting.executeScript({
        target: { tabId: tab.id },
        func: readPage,
      })
      return result?.result ?? { _tag: 'PermissionRequired', url: url?.href ?? null }
    }
    catch (error) {
      const message = errorMessage(error)
      if (/cannot be scripted|chrome:\/\/|extensions gallery/i.test(message))
        return { _tag: 'RestrictedPage', url: url?.href ?? null }
      if (/permission|cannot access/i.test(message))
        return { _tag: 'PermissionRequired', url: url?.href ?? null }
      return { _tag: 'Failed', url: url?.href ?? '', message }
    }
  }

  return {
    context: async () => ({
      _tag: 'Ok',
      context: {
        origin: null,
        devServer: false,
        layer: 'static',
        version: pkg.version,
      },
    }),
    async audit(input) {
      const tab = await activeTab(windowId)
      if (!tab)
        return { _tag: 'PermissionRequired', url: null }
      const page = await capture(tab)
      if ('_tag' in page)
        return page
      try {
        await ready
        const started = performance.now()
        const report = auditHtml(page.url, page.html).lhr as unknown as AuditorReport
        // The WebAssembly build stamps a fixed time; the audit ran now.
        report.fetchTime = new Date().toISOString()
        const key = `${input.device ?? 'mobile'} ${page.url}`
        const audit = summarizeReport({
          report,
          url: page.url,
          device: input.device ?? 'mobile',
          durationMs: performance.now() - started,
          previous: previous.get(key) ?? null,
          layer: 'static',
        })
        previous.set(key, {
          capturedAt: audit.capturedAt,
          scores: Object.fromEntries(audit.categories.map(c => [c.id, c.score])),
        })
        return audit
      }
      catch (error) {
        return {
          _tag: 'Failed',
          url: page.url,
          message: errorMessage(error),
        }
      }
    },
    followPage(onPage) {
      let stopped = false

      async function refresh(): Promise<void> {
        const tab = await activeTab(windowId)
        if (stopped || !tab)
          return
        // Without host access Chrome hides the URL of tabs the user has not granted.
        const url = tab.url
          ? URL.parse(tab.url)
          : null
        const location: PageLocation = url
          ? { path: url.pathname + url.search, href: url.href, title: tab.title ?? '' }
          : { path: '', href: `tab:${tab.id}`, title: '' }
        onPage(location)
      }

      const onActivated = (): void => void refresh()
      const onUpdated = (_id: number, change: { status?: string, url?: string }, tab: chrome.tabs.Tab): void => {
        if (tab.active && (change.status === 'complete' || change.url))
          void refresh()
      }
      const onFocusChanged = (): void => {
        if (windowId === null)
          void refresh()
      }

      chrome.tabs.onActivated.addListener(onActivated)
      chrome.tabs.onUpdated.addListener(onUpdated)
      chrome.windows.onFocusChanged.addListener(onFocusChanged)
      void chrome.windows.getCurrent().then((current) => {
        windowId = current.type === 'normal'
          ? current.id ?? null
          : null
        return refresh()
      })

      return () => {
        stopped = true
        chrome.tabs.onActivated.removeListener(onActivated)
        chrome.tabs.onUpdated.removeListener(onUpdated)
        chrome.windows.onFocusChanged.removeListener(onFocusChanged)
      }
    },
    onSourceChange: null,
    devices: false,
    typedPages: false,
    requestAccess: () => chrome.permissions.request({ origins: ALL_SITES }),
  }
}
