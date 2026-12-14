/**
 * Two-layer riplh auditor for Unlighthouse v1.
 *
 * Layer 1 (Rust + native N-API, zero Chrome) audits HTML, CSS, JS AST, images,
 * a11y (axe-core), SEO, Best Practices, and Agentic Browsing in milliseconds.
 * Layer 2 (optional lightweight CDP gap-filler via `riplh/browser`) lazily
 * launches a single shared Chrome / chrome-headless-shell process ONLY when
 * runtime signals (hydration, CLS, TBT, console errors, deprecations) are
 * needed, and deduplicates across sibling routes sharing the same JS bundle
 * fingerprint.
 */
import type { IndexedDbSeedSpec, Logger } from '@unlighthouse/contracts'
import type { AuditOpts, Auditor, AuditorCapabilities, AuditorReport, Page } from '@unlighthouse/contracts/ports'
import type {
  AuditLayer,
  BrowserLayerAdapter,
  BrowserProvenance,
  CachedHttpResponse,
  CdpSendOptions,
  CdpSessionTransport,
  EscalationSignals,
  FetchedResource,
  AuditOptions as RiplhAuditOptions,
  AuditUrlOptions as RiplhAuditUrlOptions,
  LighthouseResult as RiplhLighthouseResult,
  SiteAssetCache,
} from 'riplh'
import type { PrefetchedHtmlDocument } from '../crawlers/html'
import { Buffer } from 'node:buffer'
import { UnlighthouseError } from '@unlighthouse/contracts/errors'
import { createMemoryCache, createAuditor as createRiplhCoreAuditor } from 'riplh'
import { buildRiplhLhrAttachment } from '../report/extract'
import { normaliseUrl } from '../util/i18n'
import { createSerialLane } from './audit-pool'
import { LIGHTHOUSE_DEFAULT_CATEGORIES } from './categories'
import { attachExtractedRouteData } from './lighthouse-report'
import { buildIndexedDbInjectionScript, buildStorageInjectionScript } from './storage-injection'

export type { PrefetchedHtmlDocument }
export type RiplhLayer = AuditLayer

export interface HtmlPrefetchCacheOptions {
  maxEntries?: number
  ttlMs?: number
}

export interface HtmlPrefetchCache {
  set: (doc: PrefetchedHtmlDocument) => void
  consume: (url: string) => PrefetchedHtmlDocument | undefined
  size: () => number
  clear: () => void
}

interface PrefetchEntry {
  doc: PrefetchedHtmlDocument
  expiresAt: number
  keys: string[]
}

/**
 * Single-use in-memory HTML prefetch store keyed by normalized URL.
 * Entries expire after `ttlMs` and are deleted on first `consume()` read.
 */
export function createHtmlPrefetchCache(opts: HtmlPrefetchCacheOptions = {}): HtmlPrefetchCache {
  const maxEntries = Math.max(1, Math.floor(opts.maxEntries ?? 64))
  const ttlMs = Math.max(1, Math.floor(opts.ttlMs ?? 30_000))
  const entries = new Map<string, PrefetchEntry>()
  const uniqueEntries = new Set<PrefetchEntry>()

  const removeEntry = (entry: PrefetchEntry) => {
    uniqueEntries.delete(entry)
    for (const k of entry.keys) {
      if (entries.get(k) === entry)
        entries.delete(k)
    }
  }

  const pruneExpired = (now: number) => {
    for (const entry of uniqueEntries) {
      if (entry.expiresAt <= now)
        removeEntry(entry)
    }
  }

  return {
    set(doc: PrefetchedHtmlDocument) {
      const now = Date.now()
      pruneExpired(now)
      const finalKey = normaliseUrl(doc.finalUrl) ?? doc.finalUrl
      const urlKey = normaliseUrl(doc.url) ?? doc.url
      const keys = finalKey === urlKey
        ? [finalKey]
        : [finalKey, urlKey]
      for (const k of keys) {
        const existing = entries.get(k)
        if (existing)
          removeEntry(existing)
      }
      while (uniqueEntries.size >= maxEntries) {
        const oldest = uniqueEntries.values().next().value
        if (!oldest)
          break
        removeEntry(oldest)
      }
      const entry: PrefetchEntry = { doc, expiresAt: now + ttlMs, keys }
      uniqueEntries.add(entry)
      for (const k of keys)
        entries.set(k, entry)
    },
    consume(url: string) {
      const key = normaliseUrl(url) ?? url
      const entry = entries.get(key)
      if (!entry)
        return undefined
      removeEntry(entry)
      if (entry.expiresAt <= Date.now())
        return undefined
      return entry.doc
    },
    size: () => uniqueEntries.size,
    clear() {
      entries.clear()
      uniqueEntries.clear()
    },
  }
}

export interface RiplhAuditor extends Auditor {
  /** Pre-seed a site-level file (e.g. `/robots.txt`) in the shared cache so riplh skips refetching it. */
  seedSiteFile: (origin: string, path: string, resource: FetchedResource) => Promise<void> | void
}

export interface RiplhCookieInput {
  name: string
  value: string
  domain?: string
  path?: string
  url?: string
  secure?: boolean | string
  httpOnly?: boolean | string
  sameSite?: string
  [key: string]: unknown
}

export interface RiplhAuditorOptions {
  /** Target execution layer: `auto` (default), `static` (zero Chrome), `escalate`, or `browser`. */
  layer?: RiplhLayer
  /** Primary site URL used to scope credentials, cookies, headers, and storage to one origin. */
  site?: string
  /** Optional HTTP Basic Auth credentials (scoped strictly to `site` origin). */
  auth?: { username: string, password: string } | false
  /** Optional cookies (scoped strictly to `site` origin). */
  cookies?: RiplhCookieInput[] | false
  /** Optional extra HTTP headers (scoped strictly to `site` origin, except `User-Agent`). */
  extraHeaders?: Record<string, string> | false
  /** Optional `localStorage` entries injected only on `site` origin in Layer 2. */
  localStorage?: Record<string, unknown>
  /** Optional `sessionStorage` entries injected only on `site` origin in Layer 2. */
  sessionStorage?: Record<string, unknown>
  /** Optional IndexedDB seed injected only on `site` origin in Layer 2. */
  indexedDb?: Record<string, IndexedDbSeedSpec>
  /** Top-level User-Agent override (takes precedence over riplh defaults in both Layer 1 and Layer 2). */
  userAgent?: string
  /** Explicit Chrome / chrome-headless-shell binary path for Layer 2. */
  executablePath?: string
  /** Lazy host Chrome resolver (honours `chrome.useSystem` and download fallback) used when Layer 2 launches. */
  resolveExecutablePath?: () => Promise<string | undefined>
  /** Connect Layer 2 to an existing Chrome DevTools WebSocket endpoint instead of launching one. */
  browserWSEndpoint?: string
  /** Extra CLI flags passed to `launchBrowser` in Layer 2. */
  chromeFlags?: string[]
  /** Default Lighthouse flags (e.g. `onlyCategories`, `throttling`, `throttlingMethod`, `emulatedUserAgent`). */
  defaults?: {
    lighthouseFlags?: Record<string, unknown>
  }
  /**
   * D-042: serialize browser-backed performance audits by default so CPU contention
   * does not distort Layer 2 TBT/LCP measurements.
   */
  perfConcurrency?: 'serial' | 'parallel'
  /** Optional request timeout in ms (default: 15000). */
  timeoutMs?: number
  /** Maximum bundle diff score (0..1) allowed to reuse a cached Layer 2 verdict (default: 0.35). */
  scriptDiffThreshold?: number
  /**
   * Set a fixed Chrome visit budget per origin and device in auto mode.
   * The default starts at four and can grow to eight when scores vary.
   * Pages that require Chrome can exceed this budget.
   */
  maxBrowserRunsPerOrigin?: number
  /** Optional single-use HTML prefetch cache populated by the crawler to avoid duplicate document fetches. */
  prefetchCache?: HtmlPrefetchCache
  /** Tagged logger; absent = silent. */
  logger?: Logger
  /** Custom fetch override (primarily for tests). */
  fetch?: typeof globalThis.fetch
  /** Custom Layer 2 browser adapter override (primarily for tests or edge bindings). */
  browser?: BrowserLayerAdapter
}

const MAX_REDIRECTS = 10
const REDIRECT_STATUSES = new Set([301, 302, 303, 307, 308])
const UNCACHEABLE_CC_RE = /\b(?:no-store|no-cache|private)\b/i
const ZERO_MAX_AGE_RE = /\bmax-age=0\b/i
const ALLOWED_VARY_TOKENS = new Set(['accept-encoding', 'origin'])
const RIPLH_FETCH_SUBRESOURCES = new Set([
  'Stylesheet',
  'Script',
  'Font',
  'Image',
])

const MOBILE_THROTTLING = {
  rttMs: 150,
  throughputKbps: 1638.4,
  requestLatencyMs: 562.5,
  downloadThroughputKbps: 1474.56,
  uploadThroughputKbps: 675,
  cpuSlowdownMultiplier: 4,
} as const

const DESKTOP_THROTTLING = {
  rttMs: 40,
  throughputKbps: 10240,
  requestLatencyMs: 0,
  downloadThroughputKbps: 0,
  uploadThroughputKbps: 0,
  cpuSlowdownMultiplier: 1,
} as const

const PROVIDED_THROTTLING = {
  rttMs: 0,
  throughputKbps: 0,
  requestLatencyMs: 0,
  downloadThroughputKbps: 0,
  uploadThroughputKbps: 0,
  cpuSlowdownMultiplier: 1,
} as const

function safeOrigin(url: string | undefined): string | undefined {
  if (!url)
    return undefined
  try {
    return new URL(url).origin
  }
  catch {
    return undefined
  }
}

function getHeaderCaseInsensitive(headers: Record<string, string>, name: string): string | undefined {
  const lower = name.toLowerCase()
  for (const [k, v] of Object.entries(headers)) {
    if (k.toLowerCase() === lower)
      return v
  }
  return undefined
}

function hasHeaderCaseInsensitive(headers: Record<string, string>, name: string): boolean {
  return getHeaderCaseInsensitive(headers, name) !== undefined
}

export interface CacheableHttpResponseOptions {
  /** When true, refuse `max-age=0` responses because auth/cookies are configured on this scan. */
  hasCredentials?: boolean
}

/**
 * Shared-cache safety guard for HTTP responses reused between Layer 1 and Layer 2.
 * Rejects non-2xx responses and any response carrying private/no-store/no-cache,
 * `max-age=0` with auth credentials, Pragma: no-cache, unsupported Vary headers, or Set-Cookie.
 * Allows `max-age=0` on unauthenticated single-scan caches and `Vary: Accept-Encoding, Origin`.
 */
export function isCacheableHttpResponse(response: CachedHttpResponse, opts?: CacheableHttpResponseOptions): boolean {
  if (response.status < 200 || response.status >= 300)
    return false

  const entries: Array<[string, string]> = [
    ...Object.entries(response.headers ?? {}),
    ...(response.responseHeaders ?? []).map((h): [string, string] => [h.name, h.value]),
  ]

  for (const [rawName, rawValue] of entries) {
    const name = rawName.toLowerCase()
    const value = String(rawValue ?? '')
    if (name === 'cache-control') {
      if (UNCACHEABLE_CC_RE.test(value))
        return false
      if (opts?.hasCredentials && ZERO_MAX_AGE_RE.test(value))
        return false
    }
    if (name === 'pragma' && /\bno-cache\b/i.test(value))
      return false
    if (name === 'vary' && value.trim().length > 0) {
      // Allow standard compression and CORS origin negotiation on single-scan
      // in-memory caches, but reject `*` and request-dependent headers (Cookie, Authorization, etc.).
      const varyTokens = value.split(',').map(v => v.trim().toLowerCase()).filter(Boolean)
      if (varyTokens.some(token => !ALLOWED_VARY_TOKENS.has(token)))
        return false
    }
    if (name === 'set-cookie')
      return false
  }
  return true
}

/** Wraps a `SiteAssetCache` so uncacheable or personalized HTTP responses are never cached. */
export function wrapCacheableSiteCache(inner: SiteAssetCache, opts?: CacheableHttpResponseOptions): SiteAssetCache {
  return {
    getAsset: url => inner.getAsset(url),
    setAsset: (url, summary) => inner.setAsset(url, summary),
    getStylesheet: inner.getStylesheet
      ? url => inner.getStylesheet!(url)
      : undefined,
    setStylesheet: inner.setStylesheet
      ? (url, entry) => inner.setStylesheet!(url, entry)
      : undefined,
    deleteStylesheet: inner.deleteStylesheet
      ? url => inner.deleteStylesheet!(url)
      : undefined,
    getSiteFile: inner.getSiteFile
      ? (origin, path) => inner.getSiteFile!(origin, path)
      : undefined,
    setSiteFile: inner.setSiteFile
      ? (origin, path, resource) => inner.setSiteFile!(origin, path, resource)
      : undefined,
    getHttpResponse: inner.getHttpResponse
      ? url => inner.getHttpResponse!(url)
      : undefined,
    setHttpResponse: inner.setHttpResponse
      ? (url, response) => {
          if (!isCacheableHttpResponse(response, opts))
            return
          return inner.setHttpResponse!(url, response)
        }
      : undefined,
    listHttpResponseUrls: inner.listHttpResponseUrls
      ? () => inner.listHttpResponseUrls!()
      : undefined,
    getBundleVerdict: inner.getBundleVerdict
      ? key => inner.getBundleVerdict!(key)
      : undefined,
    setBundleVerdict: inner.setBundleVerdict
      ? (key, verdict) => inner.setBundleVerdict!(key, verdict)
      : undefined,
    getOriginVerdicts: inner.getOriginVerdicts
      ? key => inner.getOriginVerdicts!(key)
      : undefined,
    addOriginVerdict: inner.addOriginVerdict
      ? (key, verdict) => inner.addOriginVerdict!(key, verdict)
      : undefined,
  }
}

export interface ScopedRiplhFetchOptions {
  baseFetch?: typeof globalThis.fetch
  siteOrigin?: string
  auth?: { username: string, password: string } | false
  cookies?: RiplhCookieInput[] | false
  extraHeaders?: Record<string, string> | false
  userAgent?: string
}

/**
 * Origin-scoped `fetch` wrapper for Layer 1 requests.
 * Follows redirects manually so `Authorization`, `Cookie`, and custom `extraHeaders`
 * are attached ONLY on hops matching `siteOrigin` and never leak cross-origin.
 * Configured `userAgent` always takes precedence over riplh's default UA.
 */
export function createScopedRiplhFetch(opts: ScopedRiplhFetchOptions): typeof globalThis.fetch {
  const baseFetch = opts.baseFetch ?? globalThis.fetch
  const siteOrigin = opts.siteOrigin
  const extraHeaders = opts.extraHeaders && typeof opts.extraHeaders === 'object'
    ? opts.extraHeaders
    : {}
  const authHeader = opts.auth && typeof opts.auth === 'object'
    ? `Basic ${Buffer.from(`${opts.auth.username}:${opts.auth.password}`).toString('base64')}`
    : undefined
  const cookieHeader = Array.isArray(opts.cookies) && opts.cookies.length > 0
    ? opts.cookies.map(c => `${c.name}=${c.value}`).join('; ')
    : undefined
  const configuredUa = opts.userAgent || getHeaderCaseInsensitive(extraHeaders, 'user-agent')

  return async (input: RequestInfo | URL, init?: RequestInit): Promise<Response> => {
    let currentUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.toString()
        : input.url
    let method = init?.method ?? (input instanceof Request
      ? input.method
      : 'GET')
    let body = init?.body ?? (input instanceof Request
      ? input.body
      : undefined)
    const manualRedirect = (init?.redirect ?? (input instanceof Request
      ? input.redirect
      : undefined)) === 'manual'
    const baseHeaders = new Headers(input instanceof Request
      ? input.headers
      : undefined)
    if (init?.headers) {
      new Headers(init.headers).forEach((value, key) => {
        baseHeaders.set(key, value)
      })
    }

    for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
      const headers = new Headers(baseHeaders)
      const targetOrigin = safeOrigin(currentUrl)
      if (siteOrigin && targetOrigin === siteOrigin) {
        for (const [key, value] of Object.entries(extraHeaders)) {
          if (key.toLowerCase() === 'user-agent')
            continue
          headers.set(key, value)
        }
        if (authHeader && !hasHeaderCaseInsensitive(extraHeaders, 'authorization') && !headers.has('authorization'))
          headers.set('authorization', authHeader)
        if (cookieHeader && !hasHeaderCaseInsensitive(extraHeaders, 'cookie') && !headers.has('cookie'))
          headers.set('cookie', cookieHeader)
      }
      if (configuredUa)
        headers.set('user-agent', configuredUa)

      const response = await baseFetch(currentUrl, {
        ...init,
        method,
        headers,
        body,
        redirect: 'manual',
      })

      if (!manualRedirect && REDIRECT_STATUSES.has(response.status)) {
        const location = response.headers.get('location')
        if (location) {
          if (hop === MAX_REDIRECTS)
            throw new Error(`Too many redirects while fetching ${currentUrl}`)
          // Drain body to avoid leaking sockets across hops.
          await response.body?.cancel?.().catch(() => {
            // Stream may already be closed or locked on redirect responses.
          })
          currentUrl = new URL(location, currentUrl).toString()
          if (response.status === 303 || ((response.status === 301 || response.status === 302) && method !== 'GET' && method !== 'HEAD')) {
            method = 'GET'
            body = undefined
          }
          continue
        }
      }

      if (!response.url) {
        try {
          Object.defineProperty(response, 'url', { value: currentUrl, configurable: true })
        }
        catch {
          // Non-configurable Response.url in some runtimes; leave as-is.
        }
      }
      return response
    }

    throw new Error(`Too many redirects while fetching ${currentUrl}`)
  }
}

export interface AuthenticatedCdpTransportOptions {
  siteOrigin?: string
  auth?: { username: string, password: string } | false
  cookies?: RiplhCookieInput[] | false
  extraHeaders?: Record<string, string> | false
  localStorage?: Record<string, unknown>
  sessionStorage?: Record<string, unknown>
  indexedDb?: Record<string, IndexedDbSeedSpec>
  userAgent?: string
}

function toCdpHeaderEntries(
  existing: Record<string, unknown> | Array<{ name: string, value: string }> | undefined,
  extra: Record<string, string>,
): Array<{ name: string, value: string }> {
  const merged = new Map<string, { name: string, value: string }>()
  if (Array.isArray(existing)) {
    for (const h of existing) {
      merged.set(h.name.toLowerCase(), {
        name: h.name,
        value: String(h.value),
      })
    }
  }
  else if (existing && typeof existing === 'object') {
    for (const [k, v] of Object.entries(existing)) {
      merged.set(k.toLowerCase(), {
        name: k,
        value: String(v),
      })
    }
  }
  for (const [k, v] of Object.entries(extra))
    merged.set(k.toLowerCase(), { name: k, value: v })
  return [
    ...merged.values(),
  ]
}

function toBrowserCookies(cookies: RiplhCookieInput[], siteOrigin: string): Array<Record<string, unknown>> {
  const siteUrl = new URL(siteOrigin)
  const out: Array<Record<string, unknown>> = []
  for (const c of cookies) {
    if (!c.name)
      continue
    if (c.url) {
      if (safeOrigin(String(c.url)) !== siteOrigin)
        continue
    }
    else if (c.domain) {
      const normalized = String(c.domain).replace(/^\./, '').toLowerCase()
      const host = siteUrl.hostname.toLowerCase()
      if (host !== normalized && !host.endsWith(`.${normalized}`))
        continue
    }
    const entry: Record<string, unknown> = {
      name: c.name,
      value: c.value,
      url: c.url
        ? String(c.url)
        : siteOrigin,
    }
    if (c.path)
      entry.path = String(c.path)
    if (c.secure !== undefined)
      entry.secure = c.secure === true || c.secure === 'true'
    if (c.httpOnly !== undefined)
      entry.httpOnly = c.httpOnly === true || c.httpOnly === 'true'
    if (c.sameSite)
      entry.sameSite = String(c.sameSite)
    out.push(entry)
  }
  return out
}

function buildOriginScopedStorageScript(
  siteOrigin: string,
  opts: Pick<AuthenticatedCdpTransportOptions, 'localStorage' | 'sessionStorage' | 'indexedDb'>,
): string {
  const parts = [
    buildStorageInjectionScript({ localStorage: opts.localStorage, sessionStorage: opts.sessionStorage }),
    buildIndexedDbInjectionScript(opts.indexedDb),
  ].filter(Boolean)
  if (parts.length === 0)
    return ''
  return `if (window.location && window.location.origin === ${JSON.stringify(siteOrigin)}) {\n${parts.join('\n')}\n}`
}

/**
 * Wraps a `CdpSessionTransport` with strict origin-scoped authentication, headers,
 * cookies, web storage, and User-Agent precedence.
 *
 * Security invariants:
 * - Never calls page-wide `Network.setExtraHTTPHeaders` (would leak secrets to 3P origins).
 * - Uses `Fetch.enable` with `{ urlPattern: `${siteOrigin}/*` }` and `handleAuthRequests`
 *   so Basic Auth and custom headers only apply to `siteOrigin`.
 * - Non-subresource paused requests (`Document`, `XHR`, `Fetch`, etc.) are continued
 *   directly with merged headers instead of being forwarded to riplh's subresource handler.
 * - Cookies and storage scripts are strictly scoped to `siteOrigin`.
 * - Configured `userAgent` overrides riplh's default `Emulation.setUserAgentOverride`.
 */
export function createAuthenticatedCdpTransport(
  inner: CdpSessionTransport,
  opts: AuthenticatedCdpTransportOptions,
): CdpSessionTransport {
  const siteOrigin = opts.siteOrigin
  const auth = opts.auth && typeof opts.auth === 'object'
    ? opts.auth
    : undefined
  const rawExtraHeaders = opts.extraHeaders && typeof opts.extraHeaders === 'object'
    ? opts.extraHeaders
    : {}
  const configuredUa = opts.userAgent || getHeaderCaseInsensitive(rawExtraHeaders, 'user-agent')

  const originHeaders: Record<string, string> = {}
  for (const [key, value] of Object.entries(rawExtraHeaders)) {
    if (key.toLowerCase() === 'user-agent')
      continue
    originHeaders[key] = value
  }
  if (auth && !hasHeaderCaseInsensitive(originHeaders, 'authorization'))
    originHeaders.Authorization = `Basic ${Buffer.from(`${auth.username}:${auth.password}`).toString('base64')}`

  const hasOriginHeaders = Object.keys(originHeaders).length > 0
  const needsOriginFetch = Boolean(siteOrigin && (hasOriginHeaders || auth))
  const browserCookies = siteOrigin && Array.isArray(opts.cookies) && opts.cookies.length > 0
    ? toBrowserCookies(opts.cookies, siteOrigin)
    : []
  const storageScript = siteOrigin
    ? buildOriginScopedStorageScript(siteOrigin, opts)
    : ''

  // Keep the transport's optional capabilities when the scan needs no CDP overrides.
  if (!needsOriginFetch && !configuredUa && browserCookies.length === 0 && !storageScript)
    return inner

  const initializedSessions = new Set<string>()
  const fetchEnabledSessions = new Set<string>()
  const authListenerSessions = new Set<string>()
  const pausedRequests = new Map<string, { sessionId?: string, url: string, headers?: Record<string, unknown> }>()

  function attachAuthHandler(sessionId?: string): void {
    if (!auth || !siteOrigin)
      return
    const key = sessionId ?? '__root__'
    if (authListenerSessions.has(key))
      return
    authListenerSessions.add(key)
    inner.on('Fetch.authRequired', (ev: any) => {
      const challengeOrigin = safeOrigin(ev?.authChallenge?.origin ?? ev?.request?.url)
      const isSameOrigin = challengeOrigin === siteOrigin
      void inner.send('Fetch.continueWithAuth', {
        requestId: ev?.requestId,
        authChallengeResponse: isSameOrigin
          ? { response: 'ProvideCredentials', username: auth.username, password: auth.password }
          : { response: 'Default' },
      }, sessionId).catch(() => {
        // Target session may detach before the auth challenge response settles.
      })
    }, sessionId)
  }

  async function ensureSessionInitialized(sessionId?: string, sendOptions?: CdpSendOptions): Promise<void> {
    const key = sessionId ?? '__root__'
    if (initializedSessions.has(key))
      return
    initializedSessions.add(key)

    if (browserCookies.length > 0)
      await inner.send('Network.setCookies', { cookies: browserCookies }, sessionId, sendOptions)
    if (storageScript)
      await inner.send('Page.addScriptToEvaluateOnNewDocument', { source: storageScript }, sessionId, sendOptions)
    if (configuredUa)
      await inner.send('Emulation.setUserAgentOverride', { userAgent: configuredUa }, sessionId, sendOptions)
    if (needsOriginFetch && !fetchEnabledSessions.has(key)) {
      fetchEnabledSessions.add(key)
      attachAuthHandler(sessionId)
      await inner.send('Fetch.enable', {
        patterns: [
          { urlPattern: `${siteOrigin}/*`, requestStage: 'Request' },
        ],
        handleAuthRequests: Boolean(auth),
      }, sessionId, sendOptions)
      // Fallback handler if caller did not register its own Fetch.requestPaused listener.
      inner.on('Fetch.requestPaused', (ev: any) => {
        const reqUrl = String(ev?.request?.url ?? '')
        const isSameOrigin = siteOrigin && safeOrigin(reqUrl) === siteOrigin
        const headers = isSameOrigin && hasOriginHeaders
          ? toCdpHeaderEntries(ev?.request?.headers, originHeaders)
          : undefined
        void inner.send('Fetch.continueRequest', {
          requestId: ev?.requestId,
          ...(headers
            ? { headers }
            : {}),
        }, sessionId).catch(() => {
          // Request or session may close before Fetch.continueRequest is acknowledged.
        })
      }, sessionId)
    }
  }

  return {
    async send(method: string, params?: Record<string, unknown>, sessionId?: string, sendOptions?: CdpSendOptions): Promise<any> {
      const key = sessionId ?? '__root__'
      if (method === 'Fetch.enable' && needsOriginFetch) {
        fetchEnabledSessions.add(key)
        attachAuthHandler(sessionId)
        const existingPatterns = Array.isArray(params?.patterns)
          ? [...params.patterns]
          : []
        const originPattern = `${siteOrigin}/*`
        const hasOriginPattern = existingPatterns.some((p: any) => p?.urlPattern === originPattern)
        if (!hasOriginPattern)
          existingPatterns.push({ urlPattern: originPattern, requestStage: 'Request' })
        return inner.send(method, {
          ...params,
          patterns: existingPatterns,
          handleAuthRequests: Boolean(auth) || Boolean(params?.handleAuthRequests),
        }, sessionId, sendOptions)
      }

      if (method === 'Emulation.setUserAgentOverride' && configuredUa) {
        return inner.send(method, {
          ...params,
          userAgent: configuredUa,
        }, sessionId, sendOptions)
      }

      if (method === 'Fetch.continueRequest') {
        const reqId = typeof params?.requestId === 'string'
          ? params.requestId
          : undefined
        const tracked = reqId
          ? pausedRequests.get(reqId)
          : undefined
        if (reqId)
          pausedRequests.delete(reqId)
        if (tracked && siteOrigin && safeOrigin(tracked.url) === siteOrigin && hasOriginHeaders) {
          const base = (params?.headers as Array<{ name: string, value: string }> | undefined) ?? tracked.headers
          return inner.send(method, {
            ...params,
            headers: toCdpHeaderEntries(base, originHeaders),
          }, sessionId, sendOptions)
        }
        return inner.send(method, params, sessionId, sendOptions)
      }

      if (method === 'Fetch.fulfillRequest' || method === 'Fetch.failRequest') {
        const reqId = typeof params?.requestId === 'string'
          ? params.requestId
          : undefined
        if (reqId)
          pausedRequests.delete(reqId)
        return inner.send(method, params, sessionId, sendOptions)
      }

      if (method === 'Page.navigate') {
        await ensureSessionInitialized(sessionId, sendOptions)
        return inner.send(method, params, sessionId, sendOptions)
      }

      return inner.send(method, params, sessionId, sendOptions)
    },

    on(method: string, handler: (params: any) => void, sessionId?: string): void {
      if (method === 'Fetch.requestPaused' && needsOriginFetch) {
        inner.on(method, (ev: any) => {
          const reqId = String(ev?.requestId ?? '')
          const reqUrl = String(ev?.request?.url ?? '')
          const resourceType = String(ev?.resourceType ?? '')
          const isSubresource = RIPLH_FETCH_SUBRESOURCES.has(resourceType)

          if (!isSubresource) {
            const isSameOrigin = siteOrigin && safeOrigin(reqUrl) === siteOrigin
            const headers = isSameOrigin && hasOriginHeaders
              ? toCdpHeaderEntries(ev?.request?.headers, originHeaders)
              : undefined
            void inner.send('Fetch.continueRequest', {
              requestId: reqId,
              ...(headers
                ? { headers }
                : {}),
            }, sessionId).catch(() => {
              // Request or session may close before Fetch.continueRequest is acknowledged.
            })
            return
          }

          if (reqId)
            pausedRequests.set(reqId, { sessionId, url: reqUrl, headers: ev?.request?.headers })
          handler(ev)
        }, sessionId)
        return
      }

      inner.on(method, handler, sessionId)
    },

    clearSession(sessionId: string): void {
      initializedSessions.delete(sessionId)
      fetchEnabledSessions.delete(sessionId)
      authListenerSessions.delete(sessionId)
      for (const [reqId, meta] of pausedRequests.entries()) {
        if (meta.sessionId === sessionId)
          pausedRequests.delete(reqId)
      }
      inner.clearSession(sessionId)
    },

    close: inner.close
      ? () => inner.close!()
      : undefined,
  }
}

function readOnlyCategories(flags: Record<string, unknown> | undefined): string[] | undefined {
  const oc = flags?.onlyCategories
  return Array.isArray(oc) && oc.length > 0
    ? oc.map(String)
    : undefined
}

function includesPerformanceCategory(onlyCategories: string[] | undefined): boolean {
  if (!onlyCategories || onlyCategories.length === 0)
    return true
  return onlyCategories.includes('performance')
}

function normalizeRiplhLhr(
  rawLhr: RiplhLighthouseResult,
  args: {
    url: string
    device: 'mobile' | 'desktop'
    layer?: string
    browserProvenance?: BrowserProvenance
    needsBrowser?: EscalationSignals
    lighthouseFlags?: Record<string, unknown>
    userAgent?: string
  },
): Record<string, unknown> {
  const isDesktop = args.device === 'desktop'
  const throttlingMethod = typeof args.lighthouseFlags?.throttlingMethod === 'string'
    ? args.lighthouseFlags.throttlingMethod
    : 'simulate'
  const defaultThrottling = throttlingMethod === 'provided'
    ? PROVIDED_THROTTLING
    : isDesktop
      ? DESKTOP_THROTTLING
      : MOBILE_THROTTLING
  const existingConfig = (rawLhr.configSettings && typeof rawLhr.configSettings === 'object')
    ? rawLhr.configSettings
    : {}
  const existingThrottling = (existingConfig.throttling && typeof existingConfig.throttling === 'object')
    ? existingConfig.throttling as Record<string, unknown>
    : {}
  const flagThrottling = (args.lighthouseFlags?.throttling && typeof args.lighthouseFlags.throttling === 'object')
    ? args.lighthouseFlags.throttling as Record<string, unknown>
    : {}
  const existingEnv = (rawLhr.environment && typeof rawLhr.environment === 'object')
    ? rawLhr.environment
    : {}
  const resolvedUa = args.userAgent || rawLhr.userAgent || ''
  const riplhAttachment = buildRiplhLhrAttachment({
    layer: args.layer,
    browserProvenance: args.browserProvenance,
    needsBrowser: args.needsBrowser,
    fetchTime: rawLhr.fetchTime,
  })

  const categories: Record<string, unknown> = { ...rawLhr.categories }
  const agentic = rawLhr.categories['agentic-browsing']
  if (agentic) {
    categories['agentic-browsing'] = {
      ...agentic,
      categoryScoreDisplayMode: agentic.categoryScoreDisplayMode ?? 'fraction',
    }
  }

  return {
    ...rawLhr,
    lighthouseVersion: rawLhr.lighthouseVersion || '13.7.0',
    requestedUrl: rawLhr.requestedUrl || args.url,
    finalUrl: rawLhr.finalUrl || rawLhr.mainDocumentUrl || args.url,
    userAgent: resolvedUa,
    ...riplhAttachment,
    categories,
    environment: {
      networkUserAgent: resolvedUa,
      hostUserAgent: resolvedUa,
      benchmarkIndex: 1000,
      ...existingEnv,
    },
    configSettings: {
      ...existingConfig,
      formFactor: args.device,
      throttlingMethod,
      screenEmulation: isDesktop
        ? {
            mobile: false,
            width: 1350,
            height: 940,
            deviceScaleFactor: 1,
            disabled: false,
          }
        : {
            mobile: true,
            width: 412,
            height: 823,
            deviceScaleFactor: 1.75,
            disabled: false,
          },
      emulatedUserAgent: resolvedUa,
      throttling: {
        ...defaultThrottling,
        ...existingThrottling,
        ...flagThrottling,
      },
    },
  }
}

interface LazyBrowserState {
  adapter: BrowserLayerAdapter
  close: () => Promise<void>
}

const DEFAULT_DOM_RATIO_THRESHOLD = 4.0

export interface LazyBrowserLayerOptions {
  siteOrigin?: string
  auth?: { username: string, password: string } | false
  cookies?: RiplhCookieInput[] | false
  extraHeaders?: Record<string, string> | false
  localStorage?: Record<string, unknown>
  sessionStorage?: Record<string, unknown>
  indexedDb?: Record<string, IndexedDbSeedSpec>
  userAgent?: string
  executablePath?: string
  resolveExecutablePath?: () => Promise<string | undefined>
  browserWSEndpoint?: string
  chromeFlags?: string[]
  scriptDiffThreshold?: number
  logger?: Logger
}

/**
 * Create a lazy Layer 2 `BrowserLayerAdapter` that only launches Chrome (or connects
 * to `browserWSEndpoint`) when Layer 2 `run()` is actually invoked. Pure static hits
 * and `layer: 'static'` never spawn a browser process.
 */
export function createLazyBrowserLayer(opts: LazyBrowserLayerOptions): { adapter: BrowserLayerAdapter, ensureHelpers: () => Promise<void>, close: () => Promise<void> } {
  let statePromise: Promise<LazyBrowserState> | null = null
  let browserLayerHelpersPromise: Promise<typeof import('riplh/browser')> | null = null
  let closed = false

  function loadBrowserHelpers(): Promise<typeof import('riplh/browser')> {
    browserLayerHelpersPromise ??= import('riplh/browser')
    return browserLayerHelpersPromise
  }

  function ensureBrowser(): Promise<LazyBrowserState> {
    if (closed)
      return Promise.reject(new Error('riplh auditor has been closed'))
    if (statePromise)
      return statePromise

    statePromise = (async () => {
      const browserMod = await loadBrowserHelpers()
      const { createBrowserLayer, createWebSocketCdpTransport } = browserMod
      const authOpts: AuthenticatedCdpTransportOptions = {
        siteOrigin: opts.siteOrigin,
        auth: opts.auth,
        cookies: opts.cookies,
        extraHeaders: opts.extraHeaders,
        localStorage: opts.localStorage,
        sessionStorage: opts.sessionStorage,
        indexedDb: opts.indexedDb,
        userAgent: opts.userAgent,
      }

      if (opts.browserWSEndpoint) {
        const wsUrl = opts.browserWSEndpoint
        const adapter = createBrowserLayer({
          connect: async () => {
            const ws = new WebSocket(wsUrl)
            const raw = createWebSocketCdpTransport(ws)
            return createAuthenticatedCdpTransport(raw, authOpts)
          },
        }, {
          domRatioThreshold: DEFAULT_DOM_RATIO_THRESHOLD,
          scriptDiffThreshold: opts.scriptDiffThreshold,
        })
        return {
          adapter,
          close: () => adapter.close(),
        }
      }

      const { launchBrowser } = await import('riplh/browser/node')
      const resolvedExecutablePath = opts.executablePath ?? await opts.resolveExecutablePath?.()
      opts.logger?.debug?.('Launching Chrome for riplh Layer 2 browser audit')
      const prepared = prepareRiplhChromeLaunch(opts.chromeFlags)
      let launched: Awaited<ReturnType<typeof launchBrowser>>
      try {
        launched = await launchBrowser({
          executablePath: resolvedExecutablePath,
          args: prepared.args,
          timeoutMs: RIPLH_CHROME_LAUNCH_TIMEOUT_MS,
        })
      }
      catch (err) {
        prepared.cleanup()
        throw err
      }
      const closeLaunched = async () => {
        try {
          await launched.close()
        }
        finally {
          prepared.cleanup()
        }
      }
      const adapter = createBrowserLayer({
        cpuThrottleRate: launched.cpuThrottleRate,
        connect: async () => {
          const ws = new WebSocket(launched.wsUrl)
          const raw = createWebSocketCdpTransport(ws)
          return createAuthenticatedCdpTransport(raw, authOpts)
        },
        close: closeLaunched,
      }, { domRatioThreshold: DEFAULT_DOM_RATIO_THRESHOLD })
      return {
        adapter,
        close: async () => {
          await adapter.close()
          await closeLaunched()
        },
      }
    })().catch((err) => {
      statePromise = null
      throw err
    })

    return statePromise
  }

  // Pre-load pure-JS `riplh/browser` helpers (fingerprint + verdict replay) before
  // `auditUrl()` runs so page 1 and page 2+ compute identical JS fingerprints,
  // while still never launching Chrome until `run()` is actually needed.
  let cachedHelpers: typeof import('riplh/browser') | null = null

  async function ensureHelpers(): Promise<void> {
    if (!cachedHelpers)
      cachedHelpers = await loadBrowserHelpers()
  }

  const adapter: BrowserLayerAdapter = {
    domRatioThreshold: DEFAULT_DOM_RATIO_THRESHOLD,
    scriptDiffThreshold: opts.scriptDiffThreshold,
    fingerprint(url, html, manifest) {
      if (!cachedHelpers)
        throw new Error('riplh/browser helpers not initialized before fingerprint()')
      return cachedHelpers.computeJsFingerprint(url, html, manifest)
    },
    extractProfile(url, html, manifest) {
      if (!cachedHelpers)
        throw new Error('riplh/browser helpers not initialized before extractProfile()')
      return cachedHelpers.extractBundleProfile(url, html, manifest)
    },
    scoreVerdict(profile, candidate, scoreOpts) {
      if (!cachedHelpers)
        return 1
      return cachedHelpers.computeBundleDiffScore(profile, candidate, {
        domRatioThreshold: DEFAULT_DOM_RATIO_THRESHOLD,
        ...scoreOpts,
      })
    },
    matchVerdict(profile, candidates, matchOpts) {
      if (!cachedHelpers)
        return undefined
      return cachedHelpers.matchBundleVerdict(profile, candidates, {
        domRatioThreshold: DEFAULT_DOM_RATIO_THRESHOLD,
        scriptDiffThreshold: opts.scriptDiffThreshold,
        ...matchOpts,
      })
    },
    async run(ctx) {
      await ensureHelpers()
      const state = await ensureBrowser()
      return state.adapter.run(ctx)
    },
    applyVerdict(output, verdict, applyOpts) {
      if (!cachedHelpers)
        return output
      return cachedHelpers.applyBundleVerdict(output, verdict, {
        domRatioThreshold: DEFAULT_DOM_RATIO_THRESHOLD,
        ...applyOpts,
      })
    },
    async close() {
      closed = true
      const current = statePromise
      statePromise = null
      if (current) {
        const state = await current.catch(() => {
          // Ignore prior launch failure during shutdown cleanup.
          return null
        })
        await state?.close()
      }
    },
  }

  return {
    adapter,
    ensureHelpers,
    close: () => adapter.close(),
  }
}

function createScanCancelledError(signal: AbortSignal): UnlighthouseError {
  const reason = signal.reason instanceof Error
    ? signal.reason.message
    : typeof signal.reason === 'string' && signal.reason.length > 0
      ? signal.reason
      : 'Scan cancelled.'
  return new UnlighthouseError({
    code: 'SCAN_CANCELLED',
    message: reason,
    cause: signal.reason,
  })
}

function throwIfScanAborted(signal?: AbortSignal): void {
  if (!signal?.aborted)
    return
  throw createScanCancelledError(signal)
}

const RIPLH_CHROME_LAUNCH_TIMEOUT_MS = 30_000

interface NodeOsBuiltin {
  availableParallelism?: () => number
  cpus?: () => unknown[]
  tmpdir?: () => string
}

interface NodeFsBuiltin {
  mkdtempSync?: (prefix: string) => string
  rmSync?: (path: string, opts?: { recursive?: boolean, force?: boolean }) => void
}

interface NodePathBuiltin {
  join?: (...paths: string[]) => string
}

interface ProcessWithBuiltinModule {
  getBuiltinModule?: (id: string) => unknown
}

function hasUserDataDirFlag(flags?: string[]): boolean {
  return Boolean(flags?.some(flag => flag === '--user-data-dir' || flag.startsWith('--user-data-dir=')))
}

/**
 * Ensure Chrome launches with a temporary non-default `--user-data-dir` (required by
 * Chrome 136+ for `--remote-debugging-port`) without importing Node builtins at the top level.
 */
function prepareRiplhChromeLaunch(chromeFlags?: string[]): { args?: string[], cleanup: () => void } {
  if (hasUserDataDirFlag(chromeFlags)) {
    return {
      args: chromeFlags,
      cleanup: () => {},
    }
  }

  const proc = (globalThis as { process?: ProcessWithBuiltinModule }).process
  const fs = proc?.getBuiltinModule?.('node:fs') as NodeFsBuiltin | undefined
  const os = proc?.getBuiltinModule?.('node:os') as NodeOsBuiltin | undefined
  const path = proc?.getBuiltinModule?.('node:path') as NodePathBuiltin | undefined
  if (!fs?.mkdtempSync || !fs?.rmSync || !os?.tmpdir || !path?.join) {
    return {
      args: chromeFlags,
      cleanup: () => {},
    }
  }

  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'unlighthouse-riplh-'))
  let cleaned = false
  return {
    args: [
      ...(chromeFlags ?? []),
      `--user-data-dir=${dir}`,
    ],
    cleanup: () => {
      if (cleaned)
        return
      cleaned = true
      try {
        fs.rmSync!(dir, { recursive: true, force: true })
      }
      catch {
        // Best-effort removal of temp Chrome profile directory on shutdown.
      }
    },
  }
}

/**
 * Compute a CPU-aware default browser pool size using half of available logical
 * cores, clamped to `[1, max]`. Uses `process.getBuiltinModule('node:os')`
 * without importing `node:os` so edge and browser bundles remain portable.
 */
export function defaultRiplhPoolSize(max = 16): number {
  const cap = Number.isFinite(max)
    ? Math.max(1, Math.floor(max))
    : 16
  const proc = (globalThis as { process?: ProcessWithBuiltinModule }).process
  const os = proc?.getBuiltinModule?.('node:os') as NodeOsBuiltin | undefined
  const parallelism = typeof os?.availableParallelism === 'function'
    ? os.availableParallelism()
    : typeof os?.cpus === 'function'
      ? os.cpus().length
      : 1
  if (!Number.isFinite(parallelism) || parallelism <= 0)
    return 1
  return Math.min(cap, Math.max(1, Math.floor(parallelism / 2)))
}

export interface LaunchedRiplhBrowserHandle {
  wsUrl: string
  port?: number
  close: () => Promise<void>
}

export interface SharedRiplhBrowserPoolOptions {
  /** Number of warm Chrome processes to keep in the pool, or `'auto'` for CPU-scaled sizing (default: 1). */
  size?: number | 'auto'
  /** Explicit Chrome / chrome-headless-shell binary path. */
  executablePath?: string
  /** Lazy host Chrome resolver used when `executablePath` is omitted. */
  resolveExecutablePath?: () => Promise<string | undefined>
  /** Extra CLI flags passed to `launchBrowser`. */
  chromeFlags?: string[]
  /** Tagged logger; absent = silent. */
  logger?: Logger
  /** Custom launcher override (primarily for tests). */
  launch?: (opts?: { executablePath?: string, args?: string[], timeoutMs?: number }) => Promise<LaunchedRiplhBrowserHandle>
  /** Custom health probe override (primarily for tests). */
  checkHealth?: (handle: LaunchedRiplhBrowserHandle) => Promise<boolean>
}

export interface SharedRiplhBrowserSlot {
  readonly index: number
  readonly wsUrl: string
  /** Flag this slot for automatic restart on the next acquire after a CDP disconnect or crash. */
  markUnhealthy: () => void
}

export interface SharedRiplhBrowserPool {
  /** Acquire a warm browser WebSocket endpoint (round-robin), restarting crashed processes automatically. */
  acquire: () => Promise<SharedRiplhBrowserSlot>
  /** Pre-warm all configured browser slots concurrently. */
  warm: () => Promise<void>
  readonly size: number
  /** Shut down every browser process owned by the pool. */
  close: () => Promise<void>
}

interface PoolSlotState {
  handle: LaunchedRiplhBrowserHandle | null
  launching: Promise<LaunchedRiplhBrowserHandle> | null
  unhealthy: boolean
}

async function defaultCheckBrowserHealth(handle: LaunchedRiplhBrowserHandle): Promise<boolean> {
  if (!handle.port)
    return true
  try {
    const res = await fetch(`http://127.0.0.1:${handle.port}/json/version`, {
      signal: AbortSignal.timeout(1_000),
    })
    return res.ok
  }
  catch {
    return false
  }
}

/**
 * Maintain `size` warm, persistent Chrome processes shared across independent
 * `createRiplhAuditor({ browserWSEndpoint })` instances, with round-robin
 * assignment, automatic crash restart, and clean shutdown.
 */
export function createSharedRiplhBrowserPool(opts: SharedRiplhBrowserPoolOptions = {}): SharedRiplhBrowserPool {
  const size = opts.size === 'auto'
    ? defaultRiplhPoolSize()
    : Math.max(1, Math.floor(opts.size ?? 1))
  const checkHealth = opts.checkHealth ?? defaultCheckBrowserHealth
  const slots: PoolSlotState[] = Array.from({ length: size }, () => ({
    handle: null,
    launching: null,
    unhealthy: false,
  }))
  let nextIndex = 0
  let closed = false
  let resolvedPathPromise: Promise<string | undefined> | null = null

  async function resolveExecutablePath(): Promise<string | undefined> {
    if (opts.executablePath)
      return opts.executablePath
    if (!opts.resolveExecutablePath)
      return undefined
    resolvedPathPromise ??= opts.resolveExecutablePath().catch((err) => {
      resolvedPathPromise = null
      throw err
    })
    return resolvedPathPromise
  }

  async function launchSlot(index: number): Promise<LaunchedRiplhBrowserHandle> {
    const slot = slots[index]!
    if (closed)
      throw new Error('Shared riplh browser pool has been closed')
    if (slot.launching)
      return slot.launching

    const previous = slot.handle
    slot.handle = null
    slot.unhealthy = false
    if (previous) {
      await previous.close().catch(() => {
        // Ignore errors while tearing down an unhealthy browser process.
      })
    }

    const launchPromise = (async () => {
      const executablePath = await resolveExecutablePath()
      const launchFn = opts.launch ?? (await import('riplh/browser/node')).launchBrowser
      opts.logger?.debug?.(`Launching shared riplh browser pool slot ${index + 1}/${size}`)
      const prepared = prepareRiplhChromeLaunch(opts.chromeFlags)
      let rawLaunched: LaunchedRiplhBrowserHandle
      try {
        rawLaunched = await launchFn({
          executablePath,
          args: prepared.args,
          timeoutMs: RIPLH_CHROME_LAUNCH_TIMEOUT_MS,
        })
      }
      catch (err) {
        prepared.cleanup()
        throw err
      }
      const launched: LaunchedRiplhBrowserHandle = {
        ...rawLaunched,
        async close() {
          try {
            await rawLaunched.close()
          }
          finally {
            prepared.cleanup()
          }
        },
      }
      if (closed) {
        await launched.close().catch(() => {
          // Pool is already closed; best-effort cleanup of late-launched browser.
        })
        throw new Error('Shared riplh browser pool has been closed')
      }
      slot.handle = launched
      slot.unhealthy = false
      return launched
    })().finally(() => {
      if (slot.launching === launchPromise)
        slot.launching = null
    })

    slot.launching = launchPromise
    return launchPromise
  }

  async function ensureSlot(index: number): Promise<SharedRiplhBrowserSlot> {
    if (closed)
      throw new Error('Shared riplh browser pool has been closed')
    const slot = slots[index]!
    let handle = slot.handle
    if (handle && !slot.unhealthy) {
      const healthy = await checkHealth(handle).catch(() => false)
      if (!healthy) {
        opts.logger?.warn?.(`Shared riplh browser pool slot ${index + 1}/${size} became unhealthy; restarting`)
        slot.unhealthy = true
        handle = null
      }
    }
    if (!handle || slot.unhealthy)
      handle = await launchSlot(index)

    const currentHandle = handle
    return {
      index,
      wsUrl: currentHandle.wsUrl,
      markUnhealthy() {
        if (slot.handle === currentHandle)
          slot.unhealthy = true
      },
    }
  }

  return {
    size,
    async acquire() {
      const index = nextIndex
      nextIndex = (nextIndex + 1) % size
      return ensureSlot(index)
    },
    async warm() {
      await Promise.all(slots.map((_, index) => ensureSlot(index)))
    },
    async close() {
      closed = true
      await Promise.allSettled(slots.map(async (slot) => {
        const inFlight = slot.launching
        const existing = slot.handle
        slot.handle = null
        slot.unhealthy = false
        if (inFlight) {
          const launched = await inFlight.catch(() => {
            // Ignore launch failures during pool shutdown.
            return null
          })
          await launched?.close().catch(() => {
            // Best-effort browser cleanup during pool shutdown.
          })
        }
        if (existing) {
          await existing.close().catch(() => {
            // Best-effort browser cleanup during pool shutdown.
          })
        }
      }))
    },
  }
}

export function createRiplhAuditor(opts: RiplhAuditorOptions = {}): RiplhAuditor {
  const layer: RiplhLayer = opts.layer ?? 'auto'
  const parallelPerf = opts.perfConcurrency === 'parallel'
  const siteOrigin = safeOrigin(opts.site)
  const defaultFlags = opts.defaults?.lighthouseFlags
  const defaultUa = opts.userAgent

  // D-042 capability honesty: static-only and escalate-only modes may estimate
  // performance without a browser, and explicit parallel browser perf contends on CPU.
  // Serialized Layer 2 (`auto`, `browser`) preserves reliable lab perf scores.
  const reliablePerfScores = layer !== 'static' && layer !== 'escalate' && !parallelPerf
  const capabilities: AuditorCapabilities = {
    reliablePerfScores,
    reliableFieldData: false,
    supportsThrottling: layer !== 'static',
    categories: [...LIGHTHOUSE_DEFAULT_CATEGORIES],
  }

  // Allocate one shared cache synchronously so concurrent first audits never race.
  const hasExtraHeaderCredentials = Boolean(
    opts.extraHeaders
    && typeof opts.extraHeaders === 'object'
    && (hasHeaderCaseInsensitive(opts.extraHeaders, 'authorization') || hasHeaderCaseInsensitive(opts.extraHeaders, 'cookie')),
  )
  const hasCredentials = Boolean(
    opts.auth
    || (Array.isArray(opts.cookies) && opts.cookies.length > 0)
    || hasExtraHeaderCredentials,
  )
  const sharedCache = wrapCacheableSiteCache(createMemoryCache(), { hasCredentials })
  const scopedFetch = createScopedRiplhFetch({
    baseFetch: opts.fetch,
    siteOrigin,
    auth: opts.auth,
    cookies: opts.cookies,
    extraHeaders: opts.extraHeaders,
    userAgent: defaultUa,
  })

  const lazyBrowser = opts.browser
    ? {
        adapter: opts.browser,
        ensureHelpers: async () => {},
        close: () => opts.browser!.close(),
      }
    : layer === 'static'
      ? null
      : createLazyBrowserLayer({
          siteOrigin,
          auth: opts.auth,
          cookies: opts.cookies,
          extraHeaders: opts.extraHeaders,
          localStorage: opts.localStorage,
          sessionStorage: opts.sessionStorage,
          indexedDb: opts.indexedDb,
          userAgent: defaultUa,
          executablePath: opts.executablePath,
          resolveExecutablePath: opts.resolveExecutablePath,
          browserWSEndpoint: opts.browserWSEndpoint,
          chromeFlags: opts.chromeFlags,
          scriptDiffThreshold: opts.scriptDiffThreshold,
          logger: opts.logger,
        })

  // Serialize Layer 2 Chrome execution when perfConcurrency !== 'parallel' while
  // keeping Layer 1 fetches and deduped sibling pages concurrent (D-042).
  // Track per-URL abort signals so queued Layer 2 runs bail out immediately when
  // a scan is cancelled before they enter Chrome.
  const perfLane = createSerialLane()
  const activeSignals = new Map<string, Set<AbortSignal>>()

  const checkQueuedAbort = (url: string): void => {
    const signals = activeSignals.get(url)
    if (!signals || signals.size === 0)
      return
    let abortedSignal: AbortSignal | undefined
    for (const s of signals) {
      if (!s.aborted)
        return
      abortedSignal = s
    }
    throwIfScanAborted(abortedSignal)
  }

  const resolveLaneSignal = (url: string): { signal?: AbortSignal, cleanup: () => void } => {
    const signals = activeSignals.get(url)
    const noop = () => {}
    if (!signals || signals.size === 0)
      return { cleanup: noop }
    const list = [...signals]
    if (list.length === 1)
      return { signal: list[0], cleanup: noop }
    const controller = new AbortController()
    const check = () => {
      const live = activeSignals.get(url)
      const current = live && live.size > 0
        ? [...live]
        : list
      if (current.length > 0 && current.every(s => s.aborted))
        controller.abort(current[current.length - 1]?.reason)
    }
    check()
    if (controller.signal.aborted)
      return { signal: controller.signal, cleanup: noop }
    for (const s of list)
      s.addEventListener('abort', check, { once: true })
    return {
      signal: controller.signal,
      cleanup: () => {
        for (const s of list)
          s.removeEventListener('abort', check)
      },
    }
  }

  const serializeBrowserAdapter = (adapter: BrowserLayerAdapter): BrowserLayerAdapter => {
    if (parallelPerf)
      return adapter
    return {
      ...adapter,
      run(ctx) {
        if (!includesPerformanceCategory(ctx.options.onlyCategories ?? undefined)) {
          throwIfScanAborted(ctx.signal)
          checkQueuedAbort(ctx.url)
          return adapter.run(ctx)
        }
        const { signal: urlSignal, cleanup } = resolveLaneSignal(ctx.url)
        const signal = ctx.signal ?? urlSignal
        return perfLane.run(
          () => {
            throwIfScanAborted(ctx.signal)
            checkQueuedAbort(ctx.url)
            return adapter.run(ctx)
          },
          { signal, onAbort: createScanCancelledError },
        ).finally(cleanup)
      },
    }
  }

  const riplhAuditor = createRiplhCoreAuditor({
    fetch: scopedFetch,
    cache: sharedCache,
    browser: lazyBrowser
      ? serializeBrowserAdapter(lazyBrowser.adapter)
      : undefined,
    layer,
    timeoutMs: opts.timeoutMs ?? 15_000,
    scriptDiffThreshold: opts.scriptDiffThreshold,
    maxBrowserRunsPerOrigin: opts.maxBrowserRunsPerOrigin,
    options: {
      includeCss: true,
      includeLayout: true,
      includeAgentic: true,
      includeAxe: false,
    },
  })

  return {
    name: 'riplh',
    capabilities,
    seedSiteFile(origin: string, path: string, resource: FetchedResource) {
      return sharedCache.setSiteFile?.(origin, path, resource)
    },
    async audit(url: string, _page?: Page, auditOpts?: AuditOpts): Promise<AuditorReport> {
      throwIfScanAborted(auditOpts?.signal)
      const device = auditOpts?.device ?? 'mobile'
      const mergedFlags: Record<string, unknown> = {
        ...(defaultFlags ?? {}),
        ...(auditOpts?.lighthouseFlags ?? {}),
      }
      const onlyCategories = readOnlyCategories(mergedFlags)
      const includeAgentic = !onlyCategories || onlyCategories.includes('agentic-browsing')

      // When collecting multiple samples under `layer: 'auto'`, force Layer 2 browser
      // measurement instead of reusing a cached bundle verdict so repeated samples
      // genuinely re-measure the route.
      const isMultiSample = Boolean(auditOpts?.sample && auditOpts.sample.total > 1)
      const effectiveLayer: RiplhLayer = isMultiSample && layer === 'auto'
        ? 'browser'
        : layer

      if (effectiveLayer !== 'static')
        await lazyBrowser?.ensureHelpers()

      const riplhOptions: RiplhAuditOptions = {
        includeCss: true,
        includeLayout: true,
        includeAgentic,
        includeAxe: false,
        formFactor: device,
        onlyCategories: onlyCategories ?? null,
      }

      const serialize = effectiveLayer !== 'static' && !parallelPerf && includesPerformanceCategory(onlyCategories)
      throwIfScanAborted(auditOpts?.signal)
      const signal = auditOpts?.signal
      if (signal) {
        let set = activeSignals.get(url)
        if (!set) {
          set = new Set()
          activeSignals.set(url, set)
        }
        set.add(signal)
      }
      const prefetched = !isMultiSample && effectiveLayer !== 'browser'
        ? opts.prefetchCache?.consume(url)
        : undefined
      let output: Awaited<ReturnType<typeof riplhAuditor.auditUrl>>
      try {
        const auditUrlOverrides: RiplhAuditUrlOptions = {
          layer: effectiveLayer,
          options: riplhOptions,
          signal,
          ...(prefetched
            ? { prefetchedDocument: prefetched }
            : {}),
        }
        output = await riplhAuditor.auditUrl(url, auditUrlOverrides)
      }
      catch (err) {
        throwIfScanAborted(signal)
        throw err
      }
      finally {
        if (signal) {
          const set = activeSignals.get(url)
          set?.delete(signal)
          if (set && set.size === 0)
            activeSignals.delete(url)
        }
      }
      throwIfScanAborted(auditOpts?.signal)
      const resolvedLayer = output.layer
        ?? output.browserProvenance?.layer
        ?? (effectiveLayer === 'browser'
          ? 'browser'
          : 'static')
      const normalized = normalizeRiplhLhr(output.lhr, {
        url,
        device,
        layer: resolvedLayer,
        browserProvenance: output.browserProvenance,
        needsBrowser: output.needsBrowser,
        lighthouseFlags: mergedFlags,
        userAgent: defaultUa,
      })

      const report = attachExtractedRouteData(normalized, url, 'riplh')
      report.concurrency = serialize ? 1 : undefined
      return report
    },
    async close(): Promise<void> {
      await lazyBrowser?.close()
    },
  }
}
