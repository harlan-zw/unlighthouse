// What the extension reads from a tab. `readPage` runs inside the page through
// chrome.scripting, so it must stay self-contained: no imports, no closures.

export interface PageVitals {
  /** Milliseconds from navigation start. */
  ttfb: number | null
  fcp: number | null
  lcp: number | null
  /** The largest session window of layout shifts, as Chrome reports CLS. */
  cls: number | null
}

export interface PageCapture {
  url: string
  html: string
  title: string
  /**
   * True when this page is the document's own load. False after client-side
   * navigation: the load timings then belong to an earlier route.
   */
  pageLoad: boolean
  /** The document response. Set only for a page load. */
  response: { statusCode: number | null, ttfbMs: number | null, transferBytes: number | null, protocol: string | null } | null
  vitals: PageVitals | null
  /** External stylesheets the page can read through the CSSOM. Cross-origin sheets without CORS stay out. */
  stylesheets: { href: string, content: string }[]
}

/**
 * Waits for the page to finish loading and for the DOM to settle, then reads
 * it. A client-side route often renders after a data fetch, so a quiet DOM is
 * a better signal than the URL change. Caps keep a page that never settles,
 * such as a carousel, from blocking the audit.
 */
export async function readPage(watchForContent = false): Promise<PageCapture> {
  const QUIET_MS = 400
  const MAX_SETTLE_MS = 3000
  const MAX_LOAD_MS = 10000
  const MAX_STYLESHEET_CHARS = 1_500_000

  if (document.readyState !== 'complete') {
    await new Promise<void>((resolve) => {
      const done = (): void => resolve()
      addEventListener('load', done, { once: true })
      setTimeout(done, MAX_LOAD_MS)
    })
  }

  await new Promise<void>((resolve) => {
    let quiet: ReturnType<typeof setTimeout>
    const finish = (): void => {
      observer.disconnect()
      clearTimeout(quiet)
      resolve()
    }
    const observer = new MutationObserver(() => {
      clearTimeout(quiet)
      quiet = setTimeout(finish, QUIET_MS)
    })
    observer.observe(document.documentElement, {
      childList: true,
      subtree: true,
      attributes: true,
      characterData: true,
    })
    quiet = setTimeout(finish, QUIET_MS)
    setTimeout(finish, MAX_SETTLE_MS)
  })

  function buffered(type: string): Promise<PerformanceEntry[]> {
    return new Promise((resolve) => {
      const entries: PerformanceEntry[] = []
      try {
        const observer = new PerformanceObserver(list => entries.push(...list.getEntries()))
        observer.observe({ type, buffered: true })
        setTimeout(() => {
          entries.push(...observer.takeRecords())
          observer.disconnect()
          resolve(entries)
        }, 50)
      }
      catch {
        resolve(entries)
      }
    })
  }

  const navigation = performance.getEntriesByType('navigation')[0] as (PerformanceNavigationTiming & { responseStatus?: number }) | undefined
  const documentUrl = navigation
    ? URL.parse(navigation.name)
    : null
  const pageLoad = !documentUrl || (documentUrl.pathname + documentUrl.search === location.pathname + location.search)

  let vitals: PageVitals | null = null
  let response: PageCapture['response'] = null
  if (pageLoad && navigation) {
    const [lcpEntries, shiftEntries] = await Promise.all([
      buffered('largest-contentful-paint'),
      buffered('layout-shift'),
    ])
    const fcp = performance.getEntriesByType('paint').find(entry => entry.name === 'first-contentful-paint')
    // CLS is the largest session window: shifts less than 1 s apart, at most 5 s long.
    let cls = 0
    let windowValue = 0
    let windowStart = 0
    let lastShift = 0
    for (const shift of shiftEntries as (PerformanceEntry & { value: number, hadRecentInput: boolean })[]) {
      if (shift.hadRecentInput)
        continue
      if (shift.startTime - lastShift > 1000 || shift.startTime - windowStart > 5000) {
        windowValue = 0
        windowStart = shift.startTime
      }
      windowValue += shift.value
      lastShift = shift.startTime
      cls = Math.max(cls, windowValue)
    }
    const lcp = lcpEntries.at(-1)
    vitals = {
      ttfb: navigation.responseStart > 0
        ? navigation.responseStart
        : null,
      fcp: fcp ? fcp.startTime : null,
      lcp: lcp ? lcp.startTime : null,
      cls: shiftEntries.length || lcp
        ? cls
        : null,
    }
    response = {
      statusCode: navigation.responseStatus || null,
      ttfbMs: navigation.responseStart > 0
        ? navigation.responseStart - navigation.requestStart
        : null,
      transferBytes: navigation.transferSize || null,
      protocol: navigation.nextHopProtocol || null,
    }
  }

  const stylesheets: PageCapture['stylesheets'] = []
  let chars = 0
  for (const sheet of Array.from(document.styleSheets)) {
    if (!sheet.href)
      continue
    try {
      const content = Array.from(sheet.cssRules, rule => rule.cssText).join('\n')
      if (chars + content.length > MAX_STYLESHEET_CHARS)
        break
      chars += content.length
      stylesheets.push({ href: sheet.href, content })
    }
    catch {
      // A cross-origin sheet without CORS hides its rules.
    }
  }

  // Content that arrives after the capture, such as a route's data fetch,
  // asks the panel to audit again. Only the first capture of a visit arms it,
  // and it stops after two reports or ten seconds, so a live page cannot loop.
  if (watchForContent) {
    const state = globalThis as typeof globalThis & { __unlighthouseWatch?: MutationObserver }
    state.__unlighthouseWatch?.disconnect()
    let changedElements = 0
    let reports = 0
    let quiet: ReturnType<typeof setTimeout> | undefined
    const watch = new MutationObserver((records) => {
      for (const record of records) {
        changedElements += [
          ...record.addedNodes,
          ...record.removedNodes,
        ].filter(node => node.nodeType === Node.ELEMENT_NODE).length
      }
      clearTimeout(quiet)
      quiet = setTimeout(() => {
        if (changedElements < 3)
          return
        changedElements = 0
        reports++
        void chrome.runtime.sendMessage({ type: 'unlighthouse:page-changed' }).catch(() => {
          // The panel closed, so nobody needs the report.
        })
        if (reports >= 2)
          watch.disconnect()
      }, 500)
    })
    watch.observe(document.documentElement, { childList: true, subtree: true })
    state.__unlighthouseWatch = watch
    setTimeout(() => watch.disconnect(), 10_000)
  }

  const doctype = document.doctype
    ? `<!DOCTYPE ${document.doctype.name}>`
    : ''
  return {
    url: location.href,
    html: doctype + document.documentElement.outerHTML,
    title: document.title,
    pageLoad,
    response,
    vitals,
    stylesheets,
  }
}
