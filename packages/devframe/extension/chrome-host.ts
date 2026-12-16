import type { AuditorReport } from '@unlighthouse/contracts/ports'
import type { PanelHost } from '../app/host'
import type { CategoryId, PageAudit, PageLocation } from '../src/shared/protocol'
import type { PageCapture } from './capture'
import initRiplh, { audit as auditPage } from 'riplh/wasm'
import wasmUrl from 'riplh/wasm/riplh_edge_bg.wasm?url'
import { errorMessage } from '../app/host'
import pkg from '../package.json' with { type: 'json' }
import { summarizeReport } from '../src/summary'
import { readPage } from './capture'
import { fitToDomSnapshot, vitalsToMetrics } from './dom-snapshot'

/** Host access for every site. Asked for at runtime, so the default install reads only the tab you open the panel on. */
const ALL_SITES = ['https://*/*', 'http://*/*']

/** Hosts no extension may read, besides non-http(s) schemes. */
const RESTRICTED_HOSTS = new Set(['chromewebstore.google.com', 'chrome.google.com'])

function isRestricted(url: URL): boolean {
  return !/^https?:$/.test(url.protocol) || RESTRICTED_HOSTS.has(url.hostname)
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
  /** Each page's last audit, and the last audit from an earlier visit, which the change compares against. */
  const latest = new Map<string, { capturedAt: string, scores: Partial<Record<CategoryId, number | null>>, visit: number }>()
  const baseline = new Map<string, { capturedAt: string, scores: Partial<Record<CategoryId, number | null>> }>()
  let windowId: number | null = null
  /** Counts navigations the panel follows. The first audit of each visit watches for late content. */
  let visit = 0
  let watchedVisit = -1
  let auditedTabId: number | undefined

  async function capture(tab: chrome.tabs.Tab, watchForContent: boolean): Promise<PageCapture | Exclude<PageAudit, { _tag: 'Ok' }>> {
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
        args: [watchForContent],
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
      const watchForContent = visit !== watchedVisit
      watchedVisit = visit
      auditedTabId = tab.id
      const page = await capture(tab, watchForContent)
      if ('_tag' in page)
        return page
      try {
        await ready
        const started = performance.now()
        // Snapshot mode audits the page as it is now, as Lighthouse does for a
        // page already open: no simulated load, so no invented timings.
        const output = auditPage({
          url: page.url,
          html: page.html,
          statusCode: page.response?.statusCode ?? undefined,
          ttfbMs: page.response?.ttfbMs ?? undefined,
          htmlTransferBytes: page.response?.transferBytes ?? undefined,
          httpProtocol: page.response?.protocol ?? undefined,
          stylesheets: page.stylesheets,
          options: { gatherMode: 'snapshot', formFactor: input.device ?? 'mobile' },
        })
        const report = fitToDomSnapshot(output.lhr as unknown as AuditorReport)
        // The WebAssembly build stamps a fixed time; the audit ran now.
        report.fetchTime = new Date().toISOString()
        const key = `${input.device ?? 'mobile'} ${page.url}`
        const last = latest.get(key)
        if (last && last.visit !== visit)
          baseline.set(key, last)
        const audit = summarizeReport({
          report,
          url: page.url,
          device: input.device ?? 'mobile',
          durationMs: performance.now() - started,
          previous: baseline.get(key) ?? null,
          layer: 'static',
        })
        // Only the page's own load has timings. A client-side route shows none rather than the first route's.
        audit.metrics = page.vitals
          ? vitalsToMetrics(page.vitals)
          : []
        audit.capture = page.pageLoad ? 'page-load' : 'client-route'
        latest.set(key, {
          capturedAt: audit.capturedAt,
          scores: Object.fromEntries(audit.categories.map(c => [c.id, c.score])),
          visit,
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
      let timer: ReturnType<typeof setTimeout> | undefined

      async function refresh(): Promise<void> {
        const tab = await activeTab(windowId)
        if (stopped || !tab)
          return
        visit++
        // Without host access Chrome hides the URL of tabs the user has not granted.
        const url = tab.url
          ? URL.parse(tab.url)
          : null
        const location: PageLocation = url
          ? {
              path: url.pathname + url.search,
              href: url.href,
              title: tab.title ?? '',
              visit,
            }
          : {
              path: '',
              href: `tab:${tab.id}`,
              title: '',
              visit,
            }
        onPage(location)
      }

      /** Chrome reports one navigation as several events; settle them into one audit. */
      function schedule(): void {
        clearTimeout(timer)
        timer = setTimeout(() => void refresh(), 150)
      }

      const onActivated = (): void => schedule()
      const onUpdated = (_id: number, change: { status?: string, url?: string }, tab: chrome.tabs.Tab): void => {
        if (!tab.active)
          return
        // A full load reports its URL while loading; wait for complete. A
        // client-side route changes the URL on a page that is already complete.
        if (change.status === 'complete' || (change.url && tab.status === 'complete'))
          schedule()
      }
      const onFocusChanged = (): void => {
        if (windowId === null)
          schedule()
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
        clearTimeout(timer)
        chrome.tabs.onActivated.removeListener(onActivated)
        chrome.tabs.onUpdated.removeListener(onUpdated)
        chrome.windows.onFocusChanged.removeListener(onFocusChanged)
      }
    },
    // The page script reports content that arrived after the capture.
    onSourceChange(onChange) {
      const listener = (message: unknown, sender: chrome.runtime.MessageSender): void => {
        if ((message as { type?: string } | null)?.type === 'unlighthouse:page-changed' && sender.tab?.id === auditedTabId)
          onChange()
      }
      chrome.runtime.onMessage.addListener(listener)
      return () => chrome.runtime.onMessage.removeListener(listener)
    },
    devices: false,
    typedPages: false,
    requestAccess: () => chrome.permissions.request({ origins: ALL_SITES }),
  }
}
