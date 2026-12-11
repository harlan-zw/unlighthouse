import type { Result } from 'lighthouse'
import type { CdpSessionTransport, SiteAssetCache } from 'riplh'
import type { ResolvedUserConfig, UnlighthouseContext, UnlighthouseRouteReport } from '../../types'
import type { Page } from '../../types/puppeteer'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { useUnlighthouse } from '../../unlighthouse'
import { ReportArtifacts } from '../../util'
import { resolvePageHeaders, resolveRequestHeaders, toBrowserCookies } from '../../util/requestHeaders'

const scanCaches = new WeakMap<UnlighthouseContext, Promise<SiteAssetCache>>()
const MAX_REDIRECT_HOPS = 10
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const RIPLH_SUBRESOURCE_TYPES = new Set(['Stylesheet', 'Script', 'Font', 'Image'])
const UNCACHEABLE_DIRECTIVE_RE = /\b(?:no-store|no-cache|private|max-age\s*=\s*0)\b/i

function isCacheableHttpResponse(headers?: Record<string, string>): boolean {
  if (!headers)
    return true
  const cc = headers['cache-control'] || headers['Cache-Control'] || ''
  if (cc && UNCACHEABLE_DIRECTIVE_RE.test(cc))
    return false
  const pragma = headers.pragma || headers.Pragma || ''
  if (pragma.toLowerCase().includes('no-cache'))
    return false
  return true
}

/**
 * Wrap a `SiteAssetCache` so raw HTTP responses marked `no-store`, `no-cache`, `private`,
 * or `max-age=0` are never replayed into later browser navigations.
 */
export function wrapCacheableSiteCache(base: SiteAssetCache): SiteAssetCache {
  return {
    ...base,
    async setHttpResponse(url, entry) {
      if (!isCacheableHttpResponse(entry.headers))
        return
      await base.setHttpResponse?.(url, entry)
    },
  }
}

/**
 * Return one shared `SiteAssetCache` per scan, storing the initialization promise
 * synchronously so concurrent first audits never allocate separate caches.
 */
export function getScanCache(ctx: UnlighthouseContext): Promise<SiteAssetCache> {
  const existing = scanCaches.get(ctx)
  if (existing)
    return existing
  const created = import('riplh').then(({ createMemoryCache }) => wrapCacheableSiteCache(createMemoryCache()))
  scanCaches.set(ctx, created)
  return created
}

function getOrigin(url: string): string {
  try {
    return new URL(url).origin
  }
  catch {
    return ''
  }
}

/**
 * Wrap `globalThis.fetch` so first-party requests carry Unlighthouse's configured
 * headers, auth, user-agent, and scoped cookies. Redirects are followed manually
 * so cross-origin redirect hops never inherit first-party auth, cookies, or custom headers.
 */
export function createScopedRiplhFetch(
  resolvedConfig: ResolvedUserConfig,
  baseFetch: typeof fetch = globalThis.fetch,
): typeof fetch {
  const siteOrigin = getOrigin(resolvedConfig.site)

  return async (input, init) => {
    const initialUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url
    const callerHeaders = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined))
    const callerRedirect = init?.redirect ?? (input instanceof Request ? input.redirect : 'follow')
    let method = (init?.method || (input instanceof Request ? input.method : 'GET')).toUpperCase()
    let body = init?.body
    let currentUrl = initialUrl

    for (let hop = 0; hop <= MAX_REDIRECT_HOPS; hop++) {
      const headers = new Headers(callerHeaders)
      const isSameOrigin = !!siteOrigin && getOrigin(currentUrl) === siteOrigin
      if (isSameOrigin) {
        const scoped = resolveRequestHeaders(resolvedConfig, { url: currentUrl, site: resolvedConfig.site })
        for (const [k, v] of Object.entries(scoped)) {
          if (!headers.has(k))
            headers.set(k, v)
        }
      }
      // Configured user-agent takes precedence over riplh's default User-Agent header.
      if (resolvedConfig.userAgent)
        headers.set('user-agent', resolvedConfig.userAgent)

      const res = await baseFetch(currentUrl, {
        ...init,
        method,
        body,
        headers,
        redirect: callerRedirect === 'error' ? 'error' : 'manual',
      })

      if (callerRedirect === 'manual' || !REDIRECT_STATUSES.has(res.status))
        return res

      const location = res.headers.get('location')
      if (!location)
        return res

      const nextUrl = new URL(location, currentUrl).href
      // Per Fetch spec, 303 (and 301/302 for POST) switch to GET without a body.
      if (res.status === 303 || ((res.status === 301 || res.status === 302) && method === 'POST')) {
        method = 'GET'
        body = undefined
      }
      if (getOrigin(nextUrl) !== getOrigin(currentUrl)) {
        callerHeaders.delete('authorization')
        callerHeaders.delete('cookie')
      }
      currentUrl = nextUrl
    }

    throw new TypeError(`Too many redirects while fetching ${initialUrl}`)
  }
}

function mergeCdpRequestHeaders(
  original: Record<string, string> | undefined,
  extra: Record<string, string>,
): Array<{ name: string, value: string }> {
  const merged = new Map<string, { name: string, value: string }>()
  for (const [name, value] of Object.entries(original || {}))
    merged.set(name.toLowerCase(), { name, value: String(value) })
  for (const [name, value] of Object.entries(extra)) {
    if (!merged.has(name.toLowerCase()))
      merged.set(name.toLowerCase(), { name, value })
  }
  return [...merged.values()]
}

/**
 * Wrap a CDP transport so every incognito browser context created by `riplh` receives
 * Unlighthouse's configured cookies, origin-scoped extra headers, origin-scoped HTTP Basic Auth
 * (including main Document challenges), and origin-scoped storage without leaking secrets to third parties.
 */
export function createAuthenticatedCdpTransport(
  transport: CdpSessionTransport,
  resolvedConfig: ResolvedUserConfig,
): CdpSessionTransport {
  const siteOrigin = getOrigin(resolvedConfig.site)
  const cookies = toBrowserCookies(resolvedConfig.cookies, resolvedConfig.site)
  const extraHeaders = resolvePageHeaders(resolvedConfig)
  const hasExtraHeaders = Object.keys(extraHeaders).length > 0
  const localStorageEntries = resolvedConfig.localStorage && Object.keys(resolvedConfig.localStorage).length > 0
    ? resolvedConfig.localStorage
    : null
  const sessionStorageEntries = resolvedConfig.sessionStorage && Object.keys(resolvedConfig.sessionStorage).length > 0
    ? resolvedConfig.sessionStorage
    : null
  const auth = resolvedConfig.auth || null
  const authWiredSessions = new Set<string>()
  const preppedSessions = new Set<string>()
  const pausedBySession = new Map<string, Map<string, { url: string, headers: Record<string, string> }>>()

  const buildStorageInitScript = (): string | null => {
    if (!siteOrigin || (!localStorageEntries && !sessionStorageEntries))
      return null
    const parts = [`if (location.origin === ${JSON.stringify(siteOrigin)}) {`]
    if (localStorageEntries) {
      parts.push(`try { const d = ${JSON.stringify(localStorageEntries)}; for (const [k, v] of Object.entries(d)) localStorage.setItem(k, String(v)); } catch {}`)
    }
    if (sessionStorageEntries) {
      parts.push(`try { const d = ${JSON.stringify(sessionStorageEntries)}; for (const [k, v] of Object.entries(d)) sessionStorage.setItem(k, String(v)); } catch {}`)
    }
    parts.push('}')
    return `(() => { ${parts.join(' ')} })();`
  }

  const storageScript = buildStorageInitScript()

  const wireAuthHandler = (sessionId: string) => {
    if (!auth || authWiredSessions.has(sessionId))
      return
    authWiredSessions.add(sessionId)
    transport.on('Fetch.authRequired', (ev) => {
      const challengeOrigin = getOrigin(String(ev?.authChallenge?.origin ?? ev?.request?.url ?? ''))
      const authChallengeResponse = !!siteOrigin && challengeOrigin === siteOrigin
        ? { response: 'ProvideCredentials', username: auth.username, password: auth.password }
        : { response: 'Default' }
      void transport.send('Fetch.continueWithAuth', {
        requestId: ev.requestId,
        authChallengeResponse,
      }, sessionId).catch(() => {})
    }, sessionId)
  }

  return {
    async send(method, params = {}, sessionId) {
      if (sessionId && method === 'Fetch.enable' && (auth || hasExtraHeaders)) {
        const patterns = Array.isArray(params.patterns) ? [...params.patterns] : []
        // Intercept all same-origin requests (including Document, XHR, Fetch) so Basic Auth
        // challenges and extraHeaders apply ONLY to the scanned origin, never third-party hosts.
        if (siteOrigin)
          patterns.push({ urlPattern: `${siteOrigin}/*`, requestStage: 'Request' })
        if (auth)
          wireAuthHandler(sessionId)
        return transport.send(method, {
          ...params,
          patterns,
          ...(auth ? { handleAuthRequests: true } : {}),
        }, sessionId)
      }
      if (sessionId && method === 'Fetch.continueRequest' && hasExtraHeaders && siteOrigin) {
        const reqId = String(params.requestId ?? '')
        const paused = pausedBySession.get(sessionId)?.get(reqId)
        pausedBySession.get(sessionId)?.delete(reqId)
        if (paused && getOrigin(paused.url) === siteOrigin && !params.headers) {
          return transport.send(method, {
            ...params,
            headers: mergeCdpRequestHeaders(paused.headers, extraHeaders),
          }, sessionId)
        }
      }
      if (sessionId && method === 'Fetch.fulfillRequest') {
        pausedBySession.get(sessionId)?.delete(String(params.requestId ?? ''))
      }
      if (sessionId && method === 'Page.navigate' && !preppedSessions.has(sessionId)) {
        preppedSessions.add(sessionId)
        const prep: Array<Promise<unknown>> = []
        if (cookies.length)
          prep.push(transport.send('Network.setCookies', { cookies }, sessionId).catch(() => {}))
        if (storageScript)
          prep.push(transport.send('Page.addScriptToEvaluateOnNewDocument', { source: storageScript }, sessionId).catch(() => {}))
        if (prep.length)
          await Promise.all(prep)
      }
      return transport.send(method, params, sessionId)
    },
    on(method, handler, sessionId) {
      if (sessionId && method === 'Fetch.requestPaused' && (auth || hasExtraHeaders)) {
        transport.on(method, (ev) => {
          const reqUrl = String(ev?.request?.url ?? '')
          const reqType = String(ev?.resourceType ?? '')
          const reqId = String(ev?.requestId ?? '')
          const reqHeaders = (ev?.request?.headers || {}) as Record<string, string>
          const isSameOrigin = !!siteOrigin && getOrigin(reqUrl) === siteOrigin

          // Non-subresource requests (Document, XHR, Fetch, etc.) were only paused by our same-origin pattern:
          // continue them directly with origin-scoped headers instead of forwarding to riplh's subresource cache.
          if (!RIPLH_SUBRESOURCE_TYPES.has(reqType)) {
            const headers = isSameOrigin && hasExtraHeaders
              ? mergeCdpRequestHeaders(reqHeaders, extraHeaders)
              : undefined
            void transport.send('Fetch.continueRequest', {
              requestId: reqId,
              ...(headers ? { headers } : {}),
            }, sessionId).catch(() => {})
            return
          }

          if (isSameOrigin && hasExtraHeaders) {
            let map = pausedBySession.get(sessionId)
            if (!map) {
              map = new Map()
              pausedBySession.set(sessionId, map)
            }
            map.set(reqId, { url: reqUrl, headers: reqHeaders })
          }
          handler(ev)
        }, sessionId)
        return
      }
      transport.on(method, handler, sessionId)
    },
    clearSession(sessionId) {
      authWiredSessions.delete(sessionId)
      preppedSessions.delete(sessionId)
      pausedBySession.delete(sessionId)
      transport.clearSession(sessionId)
    },
    async close() {
      await transport.close?.()
    },
  }
}

/**
 * Convert a `riplh` LHR payload into a complete Lighthouse `Result` object whose
 * `configSettings.throttling` and `environment` match Lighthouse 13's HTML report renderer.
 */
export function toLighthouseResult(
  lhr: Record<string, any>,
  requestedUrl: string,
  resolvedConfig: ResolvedUserConfig,
): Result {
  const isDesktop = resolvedConfig.lighthouseOptions.formFactor === 'desktop'
  const formFactor = isDesktop ? 'desktop' : 'mobile'
  const finalUrl = lhr.finalDisplayedUrl || lhr.finalUrl || requestedUrl
  const userAgent = lhr.userAgent || resolvedConfig.lighthouseOptions.emulatedUserAgent || ''

  // Match the exact simulated network/CPU profile riplh applies so Lighthouse HTML viewer renders without throwing.
  const defaultThrottling = isDesktop
    ? {
        rttMs: 40,
        throughputKbps: 10_240,
        cpuSlowdownMultiplier: 1,
        requestLatencyMs: 0,
        downloadThroughputKbps: 10_240,
        uploadThroughputKbps: 10_240,
      }
    : {
        rttMs: 150,
        throughputKbps: 1638.4,
        cpuSlowdownMultiplier: 4,
        requestLatencyMs: 562.5,
        downloadThroughputKbps: 1474.56,
        uploadThroughputKbps: 675,
      }

  const defaultScreenEmulation = isDesktop
    ? { mobile: false, width: 1350, height: 940, deviceScaleFactor: 1, disabled: false }
    : { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false }

  const rawSettings = (lhr.configSettings && typeof lhr.configSettings === 'object') ? lhr.configSettings : {}
  const rawEnv = (lhr.environment && typeof lhr.environment === 'object') ? lhr.environment : {}

  return {
    lighthouseVersion: lhr.lighthouseVersion || '13.7.0',
    requestedUrl: lhr.requestedUrl || requestedUrl,
    mainDocumentUrl: lhr.mainDocumentUrl || finalUrl,
    finalDisplayedUrl: finalUrl,
    finalUrl,
    fetchTime: lhr.fetchTime || new Date().toISOString(),
    gatherMode: lhr.gatherMode || 'navigation',
    runWarnings: Array.isArray(lhr.runWarnings) ? lhr.runWarnings : [],
    userAgent,
    environment: {
      networkUserAgent: userAgent,
      hostUserAgent: userAgent,
      benchmarkIndex: 1000,
      credits: {},
      ...rawEnv,
    },
    configSettings: {
      ...rawSettings,
      formFactor,
      throttlingMethod: rawSettings.throttlingMethod || 'simulate',
      throttling: {
        ...defaultThrottling,
        ...(rawSettings.throttling && typeof rawSettings.throttling === 'object' ? rawSettings.throttling : {}),
      },
      screenEmulation: {
        ...defaultScreenEmulation,
        ...(rawSettings.screenEmulation && typeof rawSettings.screenEmulation === 'object' ? rawSettings.screenEmulation : {}),
      },
      emulatedUserAgent: rawSettings.emulatedUserAgent || userAgent,
      channel: 'riplh',
    },
    audits: lhr.audits || {},
    categories: lhr.categories || {},
    categoryGroups: lhr.categoryGroups || {},
    timing: lhr.timing || { total: 0 },
    i18n: lhr.i18n || { rendererFormattedStrings: {} },
    stackPacks: lhr.stackPacks || [],
    entities: lhr.entities || [],
  } as unknown as Result
}

/**
 * Pick the median `riplh` sample by performance score (falling back to LCP)
 * because Lighthouse's `computeMedianRun` expects `interactive` and `speed-index` audits that `riplh` omits.
 */
export function pickMedianRiplhRun(samples: Result[]): Result {
  if (samples.length <= 1)
    return samples[0]
  const sorted = [...samples].sort((a, b) => {
    const perfA = a.categories?.performance?.score ?? -1
    const perfB = b.categories?.performance?.score ?? -1
    if (perfA !== perfB)
      return perfA - perfB
    const lcpA = a.audits?.['largest-contentful-paint']?.numericValue ?? 0
    const lcpB = b.audits?.['largest-contentful-paint']?.numericValue ?? 0
    return lcpA - lcpB
  })
  return sorted[Math.floor(sorted.length / 2)]
}

export async function runRiplhAudit(
  routeReport: UnlighthouseRouteReport,
  page: Page | undefined,
  targetUrl: string,
  generateReportArtifacts: (report: Result) => { html: string, json: string },
  options: { bypassVerdictCache?: boolean } = {},
): Promise<Result> {
  const ctx = useUnlighthouse()
  const { resolvedConfig } = ctx
  const configuredLayer = resolvedConfig.scanner.riplhLayer || 'auto'
  const effectiveLayer = options.bypassVerdictCache && configuredLayer === 'auto'
    ? 'browser'
    : configuredLayer
  const formFactor = resolvedConfig.lighthouseOptions.formFactor === 'desktop' ? 'desktop' : 'mobile'
  const onlyCategories = resolvedConfig.lighthouseOptions.onlyCategories?.length
    ? resolvedConfig.lighthouseOptions.onlyCategories
    : undefined

  const { createAuditor } = await import('riplh')
  const cache = await getScanCache(ctx)
  const scopedFetch = createScopedRiplhFetch(resolvedConfig)

  let browserAdapter: any
  if (effectiveLayer !== 'static' && page) {
    const { createBrowserLayer, createWebSocketCdpTransport } = await import('riplh/browser')
    const wsUrl = page.browser().wsEndpoint()
    // Reuse Puppeteer's already-running Chrome via CDP; leave browser lifecycle to puppeteer-cluster,
    // and inject origin-scoped auth, cookies, extraHeaders, and storage into each incognito context.
    browserAdapter = createBrowserLayer({
      connect: async () => createAuthenticatedCdpTransport(
        createWebSocketCdpTransport(new WebSocket(wsUrl)),
        resolvedConfig,
      ),
      close: async () => {},
    })
  }

  const auditor = createAuditor({
    cache,
    fetch: scopedFetch,
    browser: browserAdapter,
    layer: effectiveLayer,
    options: {
      formFactor,
      onlyCategories,
    },
  })

  try {
    const out = await auditor.auditUrl(targetUrl, { layer: effectiveLayer })
    const report = toLighthouseResult(out.lhr as unknown as Record<string, any>, targetUrl, resolvedConfig)
    const { html, json } = generateReportArtifacts(report)
    await writeFile(join(routeReport.artifactPath, ReportArtifacts.reportJson), json)
    await writeFile(join(routeReport.artifactPath, ReportArtifacts.reportHtml), html)
    return report
  }
  finally {
    await auditor.close()
  }
}
