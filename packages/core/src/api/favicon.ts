import type { Logger } from '@unlighthouse/contracts'
import type { H3Event } from 'h3'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { defineEventHandler, getQuery, setResponseHeader, setResponseStatus } from 'h3'

const FAVICON_CACHE_CONTROL = 'public, max-age=604800, s-maxage=2592000, immutable'

// 1x1 transparent PNG; decoded with Web APIs so it stays portable in workerd.
const BLANK_PNG = Uint8Array.from(
  atob('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAAC0lEQVR4nGNgAAIAAAUAAXpeqz8AAAAASUVORK5CYII='),
  c => c.charCodeAt(0),
)

const LOOPBACK_HOSTS = new Set(['localhost', '127.0.0.1', '::1'])
const IPV4_LITERAL_RE = /^\d+(?:\.\d+){3}$/
const PUBLIC_HOSTNAME_RE = /^[a-z0-9.-]+\.[a-z]{2,}$/

export interface CreateFaviconHandlerOptions {
  logger?: Logger
  fetchFn?: typeof fetch
}

/**
 * Normalize a raw `domain` query value (`sc-domain:`, URL, or `host:port`)
 * into a lowercase hostname without protocol, path, or port.
 */
export function normalizeFaviconDomain(raw: unknown): string {
  const value = Array.isArray(raw)
    ? raw[0]
    : raw
  if (typeof value !== 'string')
    return ''
  return value
    .trim()
    .toLowerCase()
    .replace(/^sc-domain:/, '')
    .replace(/^https?:\/\//, '')
    .replace(/\/.*$/, '')
    .replace(/:\d+$/, '')
    .trim()
}

function isPublicHostname(domain: string): boolean {
  if (!domain || LOOPBACK_HOSTS.has(domain) || IPV4_LITERAL_RE.test(domain))
    return false
  return PUBLIC_HOSTNAME_RE.test(domain)
}

function sendBlankPng(event: H3Event): Uint8Array {
  setResponseStatus(event, 200)
  setResponseHeader(event, 'Content-Type', 'image/png')
  setResponseHeader(event, 'Cache-Control', FAVICON_CACHE_CONTROL)
  return BLANK_PNG
}

/**
 * Create a portable H3 event handler that proxies public site favicons via
 * Google's S2 service and falls back to a 1x1 transparent PNG when requested.
 */
export function createFaviconHandler(opts?: CreateFaviconHandlerOptions) {
  const log = opts?.logger?.withTag('favicon')
  const fetchFn = opts?.fetchFn ?? fetch

  return defineEventHandler(async (event) => {
    const query = getQuery(event) as { domain?: unknown, fallback?: unknown }
    const domain = normalizeFaviconDomain(query.domain)
    const fallback = Array.isArray(query.fallback)
      ? query.fallback[0]
      : query.fallback
    const wantsBlank = fallback === 'blank'

    if (!isPublicHostname(domain)) {
      if (wantsBlank)
        return sendBlankPng(event)
      setResponseStatus(event, 400)
      return { error: 'Invalid domain' }
    }

    const upstreamUrl = `https://www.google.com/s2/favicons?domain=${encodeURIComponent(domain)}&sz=128`
    let res: Response | undefined
    try {
      res = await fetchFn(upstreamUrl, {
        signal: AbortSignal.timeout(4000),
      })
    }
    catch (err) {
      logOperationalWarn('api.unhandled_error', err, { route: '/api/favicon', domain }, log)
    }

    if (!res?.ok) {
      if (wantsBlank)
        return sendBlankPng(event)
      setResponseStatus(event, 404)
      return { error: 'Favicon not found' }
    }

    let bytes: Uint8Array
    try {
      bytes = new Uint8Array(await res.arrayBuffer())
    }
    catch (err) {
      logOperationalWarn('api.error_body_read_failed', err, { route: '/api/favicon', domain, status: res.status }, log)
      if (wantsBlank)
        return sendBlankPng(event)
      setResponseStatus(event, 404)
      return { error: 'Favicon not found' }
    }

    setResponseHeader(event, 'Content-Type', res.headers.get('content-type') ?? 'image/png')
    setResponseHeader(event, 'Cache-Control', FAVICON_CACHE_CONTROL)
    return bytes
  })
}
