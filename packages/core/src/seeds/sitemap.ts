import type { Logger } from '@unlighthouse/contracts'
import type { SeedSource } from '@unlighthouse/contracts/ports'
import type { FetchConfig, FetchUrlClient, FetchUrlResponse } from '../util/fetch'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { parseRobotsTxt } from '../policies/robots/parser'
import { createFetchClient, fetchUrlRaw } from '../util/fetch'
import { isScanOrigin } from '../util/scan-origin'
import { extractSitemapMetaRefreshUrl, parseSitemapDocument, resolveSitemapLocation } from './sitemap-parser'

export interface ExtractSitemapDeps {
  resolvedConfig: FetchConfig
  siteUrl: URL
  logger?: Logger
  fetchTimeoutMs?: number
  fetchMaxRetries?: number
  onResponse?: (response: FetchUrlResponse) => void
  signal?: AbortSignal
}

export interface SitemapStreamState {
  ignored: number
  fetchedSitemaps: string[]
}

const SITEMAP_CHILD_CONCURRENCY = 4

interface FetchedSitemapText {
  contentType: string | null
  text: string
  url: string
}

function createSitemapClient(config: FetchConfig, origin: string): FetchUrlClient {
  const client = createFetchClient(config)
  const redirectClient = createFetchClient({ ...config, defaultQueryParams: false })
  return {
    async get(url, options) {
      const deadline = AbortSignal.timeout(options?.timeout ?? 30_000)
      const signal = options?.signal
        ? AbortSignal.any([options.signal, deadline])
        : deadline
      const requestOptions = {
        ...options,
        signal,
        timeout: 0,
        redirect: 'manual' as const,
      }
      let response = await client.get(url, requestOptions)
      for (let redirects = 0; redirects < 5; redirects++) {
        if (![301, 302, 303, 307, 308].includes(response.status))
          return response
        const location = response.headers.get('location')
        const target = location && resolveSitemapLocation(location, response.url || url)
        if (!target || new URL(target).origin !== origin)
          return response
        url = target
        response = await redirectClient.get(url, { ...requestOptions, params: undefined, query: undefined })
      }
      return response
    },
  }
}

async function fetchSitemapText(deps: ExtractSitemapDeps, client: FetchUrlClient, sitemapUrl: string): Promise<FetchedSitemapText | null> {
  if (deps.signal?.aborted)
    return null
  const fetched = await fetchUrlRaw(
    sitemapUrl,
    deps.resolvedConfig,
    {
      client,
      logger: deps.logger,
      timeoutMs: deps.fetchTimeoutMs,
      maxRetries: deps.fetchMaxRetries,
      signal: deps.signal,
    },
  )
  if (fetched.response)
    deps.onResponse?.(fetched.response)
  if (!fetched.valid || !fetched.response)
    return null
  return {
    contentType: fetched.response.headers.get('content-type'),
    text: fetched.response.data,
    url: fetched.response.url || sitemapUrl,
  }
}

/**
 * Streams routes from one or more sitemaps as each sitemap loads.
 * Child sitemaps inside a `<sitemapindex>` are fetched with bounded concurrency (4)
 * and abort early when `deps.signal` fires.
 */
export async function* streamSitemapRoutes(
  deps: ExtractSitemapDeps,
  site: string,
  sitemaps: true | string[],
  state?: SitemapStreamState,
): AsyncGenerator<string> {
  const signal = deps.signal
  if (signal?.aborted)
    return

  // make sure we're working from the host name
  site = new URL(site).origin
  const logger = deps.logger
  const client = createSitemapClient(deps.resolvedConfig, deps.siteUrl.origin)
  const roots = sitemaps === true || sitemaps.length === 0
    ? [`${site}/sitemap.xml`]
    : sitemaps
  const seenSitemaps = new Set<string>()
  const seenPages = new Set<string>()
  const stats = state ?? { ignored: 0, fetchedSitemaps: [] }
  const isExpectedOrigin = (url: string) => new URL(url).origin === deps.siteUrl.origin

  for (const rootUrl of new Set(roots)) {
    if (signal?.aborted)
      return

    const queue: Array<{ sitemapUrl: string, depth: number }> = []
    const readyUrls: string[] = []
    const inFlight = new Set<Promise<void>>()
    const waiters = new Set<() => void>()
    let fatalError: { error: unknown } | undefined
    const checkFatalError = () => {
      if (fatalError)
        throw fatalError.error
    }

    const wake = () => {
      for (const resolve of waiters)
        resolve()
      waiters.clear()
    }

    const enqueue = (rawUrl: string, depth: number, parentUrl: string) => {
      if (signal?.aborted || depth > 3)
        return
      const sitemapUrl = resolveSitemapLocation(rawUrl, parentUrl)
      if (!sitemapUrl || !isExpectedOrigin(sitemapUrl))
        return
      if (seenSitemaps.has(sitemapUrl))
        return
      seenSitemaps.add(sitemapUrl)
      queue.push({ sitemapUrl, depth })
    }

    const visit = async (sitemapUrl: string, depth: number): Promise<void> => {
      if (signal?.aborted)
        return
      stats.fetchedSitemaps.push(sitemapUrl)
      logger?.debug(`Attempting to fetch sitemap at ${sitemapUrl}`)
      const fetched = await fetchSitemapText(deps, client, sitemapUrl)
      if (signal?.aborted)
        return
      if (fetched == null) {
        logger?.debug(`Failed to fetch ${sitemapUrl}.`)
        return
      }
      const effectiveUrl = resolveSitemapLocation(fetched.url, sitemapUrl)
      if (!effectiveUrl || !isExpectedOrigin(effectiveUrl)) {
        logger?.debug(`Rejected cross-origin sitemap redirect from ${sitemapUrl}.`)
        return
      }
      if (effectiveUrl !== sitemapUrl && seenSitemaps.has(effectiveUrl))
        return
      seenSitemaps.add(effectiveUrl)

      const document = parseSitemapDocument(fetched.text, {
        contentType: fetched.contentType,
        url: effectiveUrl,
      })
      if (document.kind === 'unknown') {
        const redirect = extractSitemapMetaRefreshUrl(fetched.text, effectiveUrl)
        if (redirect && isExpectedOrigin(redirect))
          enqueue(redirect, depth + 1, effectiveUrl)
        else
          logger?.debug(`Fetched ${sitemapUrl}, but it was not a supported sitemap document.`)
        return
      }

      if (document.kind === 'index') {
        for (const loc of document.locations)
          enqueue(loc, depth + 1, effectiveUrl)
      }
      else {
        for (const loc of document.locations) {
          const url = resolveSitemapLocation(loc, effectiveUrl)
          if (!url || !isScanOrigin({ siteUrl: deps.siteUrl }, url)) {
            stats.ignored++
            continue
          }
          if (seenPages.has(url))
            continue
          seenPages.add(url)
          readyUrls.push(url)
        }
        logger?.debug(`Fetched ${sitemapUrl} with ${document.locations.length} URLs.`)
      }
    }

    enqueue(rootUrl, 0, site)
    signal?.addEventListener('abort', wake, { once: true })
    try {
      while (true) {
        while (readyUrls.length && !signal?.aborted)
          yield readyUrls.shift()!
        if (signal?.aborted)
          return
        checkFatalError()
        while (queue.length && inFlight.size < SITEMAP_CHILD_CONCURRENCY && !signal?.aborted) {
          const item = queue.shift()!
          const task = visit(item.sitemapUrl, item.depth)
            .catch((error: unknown) => {
              fatalError ??= { error }
            })
            .finally(() => {
              inFlight.delete(task)
              wake()
            })
          inFlight.add(task)
        }
        if (readyUrls.length)
          continue
        if (!queue.length && !inFlight.size)
          break
        await new Promise<void>(resolve => waiters.add(resolve))
      }
      checkFatalError()
    }
    finally {
      signal?.removeEventListener('abort', wake)
    }
  }
}

/**
 * Fetches routes from a sitemap file.
 */
export async function extractSitemapRoutes(deps: ExtractSitemapDeps, site: string, sitemaps: true | (string[])) {
  const origin = new URL(site).origin
  const resolvedSitemaps = sitemaps === true || sitemaps.length === 0
    ? [`${origin}/sitemap.xml`]
    : sitemaps
  const state: SitemapStreamState = { ignored: 0, fetchedSitemaps: [] }
  const paths: string[] = []
  for await (const url of streamSitemapRoutes(deps, origin, resolvedSitemaps, state))
    paths.push(url)

  return {
    paths,
    ignored: state.ignored,
    sitemaps: state.fetchedSitemaps.length ? state.fetchedSitemaps : resolvedSitemaps,
  }
}

export interface RobotsTxtFetchResult {
  status?: number
  content?: string
  errorMessage?: string
}

export interface SitemapSeedsOptions {
  resolvedConfig: FetchConfig
  siteUrl: URL
  /** Explicit sitemap URLs, or `true` (default) to discover them. */
  sitemaps?: true | string[]
  /** Discover sitemap URLs from robots.txt when no explicit URLs are configured. */
  robotsTxt?: boolean
  fetchTimeoutMs?: number
  fetchMaxRetries?: number
  /** Receive the fetched robots.txt result so downstream auditors can reuse it without another request. */
  onRobotsTxt?: (origin: string, res: RobotsTxtFetchResult) => void
  logger?: Logger
  signal?: AbortSignal
}

const DEFAULT_SITEMAP_TIMEOUT_MS = 8_000
const DEFAULT_SITEMAP_MAX_RETRIES = 1
const MAX_ROBOTS_TXT_CACHE_CHARS = 65_536

async function discoverRobotsSitemaps(opts: SitemapSeedsOptions, signal?: AbortSignal): Promise<string[]> {
  if (signal?.aborted)
    return []
  const { origin } = opts.siteUrl
  const robotsUrl = new URL('/robots.txt', origin)
  const { valid, response, error } = await fetchUrlRaw(robotsUrl.href, opts.resolvedConfig, {
    client: createSitemapClient(opts.resolvedConfig, origin),
    logger: opts.logger,
    timeoutMs: opts.fetchTimeoutMs ?? DEFAULT_SITEMAP_TIMEOUT_MS,
    maxRetries: opts.fetchMaxRetries ?? DEFAULT_SITEMAP_MAX_RETRIES,
    signal,
  })
  if (signal?.aborted)
    return []
  const sameOrigin = response
    ? new URL(response.url || robotsUrl).origin === origin
    : false
  if (response && sameOrigin) {
    opts.onRobotsTxt?.(origin, {
      status: response.status,
      content: response.data.slice(0, MAX_ROBOTS_TXT_CACHE_CHARS),
    })
  }
  else if (!response) {
    opts.onRobotsTxt?.(origin, {
      status: 0,
      errorMessage: error instanceof Error
        ? error.message
        : String(error ?? 'Failed to fetch robots.txt'),
    })
  }
  if (!valid || !response || !sameOrigin)
    return []

  return parseRobotsTxt(response.data).sitemaps
}

export async function discoverSitemapPaths(deps: ExtractSitemapDeps, declarations: string[]): Promise<string[]> {
  const { origin } = deps.siteUrl
  const result = await extractSitemapRoutes(deps, origin, declarations)
  if (result.paths.length || result.sitemaps.includes(`${origin}/sitemap.xml`))
    return result.paths
  return (await extractSitemapRoutes(deps, origin, true)).paths
}

/**
 * SeedSource that streams URLs from one or more sitemaps as each sitemap loads.
 *
 * Sitemap fetch failures are logged at debug level; the source yields nothing rather than
 * throwing so the scan can fall back to other seed sources (manual, link-discovery).
 */
export function sitemapSeeds(opts: SitemapSeedsOptions): SeedSource {
  return {
    seeds() {
      const controller = new AbortController()
      const signal = opts.signal
        ? AbortSignal.any([opts.signal, controller.signal])
        : controller.signal

      const gen = (async function* () {
        const logger = opts.logger
        try {
          const deps: ExtractSitemapDeps = {
            resolvedConfig: opts.resolvedConfig,
            siteUrl: opts.siteUrl,
            fetchTimeoutMs: opts.fetchTimeoutMs ?? DEFAULT_SITEMAP_TIMEOUT_MS,
            fetchMaxRetries: opts.fetchMaxRetries ?? DEFAULT_SITEMAP_MAX_RETRIES,
            logger,
            signal,
          }
          if (Array.isArray(opts.sitemaps) && opts.sitemaps.length > 0) {
            for await (const url of streamSitemapRoutes(deps, opts.siteUrl.origin, opts.sitemaps))
              yield { url, source: 'sitemap' as const }
            return
          }
          const declarations = opts.robotsTxt
            ? await discoverRobotsSitemaps(opts, signal)
            : []
          if (signal.aborted)
            return
          const state: SitemapStreamState = { ignored: 0, fetchedSitemaps: [] }
          let yielded = 0
          for await (const url of streamSitemapRoutes(deps, opts.siteUrl.origin, declarations, state)) {
            yielded++
            yield { url, source: 'sitemap' as const }
          }
          if (!signal.aborted && yielded === 0 && !state.fetchedSitemaps.includes(`${opts.siteUrl.origin}/sitemap.xml`)) {
            for await (const url of streamSitemapRoutes(deps, opts.siteUrl.origin, true))
              yield { url, source: 'sitemap' as const }
          }
        }
        catch (err) {
          if (!signal.aborted) {
            logOperationalWarn('seeds.sitemap_fetch_failed', err, {
              site: opts.siteUrl.toString(),
            }, logger)
          }
        }
      })()

      return {
        [Symbol.asyncIterator]() {
          return {
            next: () => gen.next(),
            return(value?: unknown) {
              controller.abort()
              return gen.return(value as never)
            },
            throw(err?: unknown) {
              controller.abort()
              return gen.throw(err)
            },
          }
        },
      }
    },
  }
}
