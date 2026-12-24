import type { Logger } from '@unlighthouse/contracts'
import type { Crawler, CrawlerRunOptions, CrawlerState, CrawlEvent } from '@unlighthouse/contracts/ports'
import type { FetchConfig } from '../util/fetch'
import { resolveFetchHeaders } from '../util/fetch'
import { extractPageDiscovery } from '../util/html-discovery'
import { isI18nAlternatePage, isSameUrlIgnoringWww, normaliseUrl, sameHostCanonical } from '../util/i18n'

const DEFAULT_CRAWLER_USER_AGENT = 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/136.0.0.0 Mobile Safari/537.36'
const DEFAULT_HTML_TIMEOUT_MS = 10_000
const MAX_RETRY_WAIT_MS = 1_500

export interface PrefetchedHtmlDocument {
  url: string
  finalUrl: string
  html: string
  statusCode: number
  headers: Record<string, string>
  redirectChain: string[]
  ttfbMs: number
}

export interface HtmlCrawlerOptions {
  concurrency?: number
  maxRequests?: number
  logger?: Logger
  noFollow?: boolean
  fetchConfig?: FetchConfig
  site?: string
  timeoutMs?: number
  maxHtmlBytes?: number
  fetch?: typeof globalThis.fetch
  /** Receive each fetched HTML document so downstream auditors can reuse it without refetching. */
  onHtmlFetched?: (doc: PrefetchedHtmlDocument) => void
  /** Complete the first seed before fanning remaining queued routes out to full concurrency. */
  primeFirstSeed?: boolean
}

type HtmlResult
  = | { _tag: 'Ok', url: string, html: string, doc: PrefetchedHtmlDocument }
    | { _tag: 'Skip' }
    | { _tag: 'Download', message: string }
    | { _tag: 'Err', error: Error }

function hasExplicitUserAgent(config?: FetchConfig): boolean {
  if (!config)
    return false
  if (config.userAgent)
    return true
  if (typeof config.lighthouseOptions?.emulatedUserAgent === 'string' && config.lighthouseOptions.emulatedUserAgent.length > 0)
    return true
  if (config.extraHeaders && typeof config.extraHeaders === 'object') {
    for (const key of Object.keys(config.extraHeaders)) {
      if (key.toLowerCase() === 'user-agent')
        return true
    }
  }
  return false
}

function asError(error: unknown): Error {
  return error instanceof Error
    ? error
    : new Error(String(error))
}

function waitForRetry(ms: number, signal: AbortSignal): Promise<void> {
  signal.throwIfAborted()
  return new Promise((resolve, reject) => {
    const abort = () => {
      clearTimeout(timer)
      reject(signal.reason)
    }
    const timer = setTimeout(() => {
      signal.removeEventListener('abort', abort)
      resolve()
    }, ms)
    signal.addEventListener('abort', abort, { once: true })
  })
}

/** Native fetch and bounded work, adapted from NuxtSEO's fetch-html provider. */
export function htmlCrawler(opts: HtmlCrawlerOptions = {}): Crawler {
  const concurrency = Math.max(1, Math.floor(opts.concurrency ?? 5))
  const fetch = opts.fetch ?? globalThis.fetch
  const headers = resolveFetchHeaders(opts.fetchConfig ?? {})
  if (!hasExplicitUserAgent(opts.fetchConfig))
    headers['user-agent'] = DEFAULT_CRAWLER_USER_AGENT
  let state: CrawlerState = 'idle'

  async function fetchHtml(input: string, signal: AbortSignal, allows?: (url: string) => boolean): Promise<HtmlResult> {
    const requestSignal = AbortSignal.any([
      signal,
      AbortSignal.timeout(opts.timeoutMs ?? DEFAULT_HTML_TIMEOUT_MS),
    ])
    const credentialOrigin = new URL(opts.site ?? input).origin
    try {
      let url = new URL(input)
      const redirectChain: string[] = []
      for (const [key, value] of Object.entries(opts.fetchConfig?.defaultQueryParams || {}))
        url.searchParams.set(key, String(value))
      for (let redirects = 0; redirects <= 5; redirects++) {
        if (!['http:', 'https:'].includes(url.protocol))
          throw new Error(`Unsupported redirect protocol ${url.protocol}`)
        if (allows && !allows(url.toString()))
          return { _tag: 'Skip' }
        // Every redirect rechecks the origin before sending configured credentials.
        const requestHeaders = url.origin === credentialOrigin
          ? headers
          : { 'user-agent': headers['user-agent']! }
        const request = async (): Promise<{ response: Response, ttfbMs: number }> => {
          for (let attempt = 0; attempt < 2; attempt++) {
            let response: Response
            const hopStart = performance.now()
            try {
              response = await fetch(url, { headers: requestHeaders, redirect: 'manual', signal: requestSignal })
            }
            catch (error) {
              if (requestSignal.aborted || attempt === 1)
                throw error
              opts.logger?.debug?.(`Retrying HTML request: ${url}`, error)
              continue
            }
            const ttfbMs = Math.max(0, Math.round((performance.now() - hopStart) * 100) / 100)
            if (attempt === 0 && [408, 425, 429, 500, 502, 503, 504].includes(response.status)) {
              await response.body?.cancel()
              const after = response.headers.get('retry-after')
              const delay = after === null
                ? 250
                : /^\d+(?:\.\d+)?$/.test(after)
                  ? Number(after) * 1000
                  : Date.parse(after) - Date.now()
              await waitForRetry(Math.max(0, Math.min(MAX_RETRY_WAIT_MS, Number.isFinite(delay)
                ? delay
                : 250)), requestSignal)
              continue
            }
            return { response, ttfbMs }
          }
          throw new Error(`HTML request exhausted retries: ${url}`)
        }
        const { response, ttfbMs } = await request()
        if ([301, 302, 303, 307, 308].includes(response.status)) {
          await response.body?.cancel()
          const location = response.headers.get('location')
          if (!location)
            throw new Error(`Redirect has no location: ${url}`)
          redirectChain.push(url.toString())
          url = new URL(location, url)
          continue
        }
        const contentType = response.headers.get('content-type')?.toLowerCase() ?? ''
        if (!response.ok || response.status === 204 || response.status === 205) {
          await response.body?.cancel()
          throw new Error(`HTML request failed: ${response.status} ${url}`)
        }
        if (!/text\/html|application\/xhtml\+xml/.test(contentType)) {
          await response.body?.cancel()
          const message = `Expected HTML from ${url}. Received ${contentType || 'no content type'}.`
          if (contentType && response.status === 200)
            return { _tag: 'Download', message }
          throw new Error(message)
        }
        const reader = response.body?.getReader()
        const charset = /charset\s*=\s*["']?([^\s;"']+)/i.exec(contentType)?.[1] ?? 'utf-8'
        const decoder = new TextDecoder(charset)
        const maxBytes = opts.maxHtmlBytes ?? 8 * 1024 * 1024
        let bytes = 0
        let html = ''
        if (reader) {
          try {
            while (true) {
              const chunk = await reader.read()
              if (chunk.done)
                break
              bytes += chunk.value.byteLength
              if (bytes > maxBytes) {
                await reader.cancel()
                throw new Error(`HTML exceeds ${maxBytes} bytes: ${url}`)
              }
              html += decoder.decode(chunk.value, { stream: true })
            }
            html += decoder.decode()
          }
          finally {
            reader.releaseLock()
          }
        }
        const finalUrl = url.toString()
        const responseHeaders: Record<string, string> = {}
        response.headers.forEach((value, key) => {
          responseHeaders[key.toLowerCase()] = value
        })
        return {
          _tag: 'Ok',
          url: finalUrl,
          html,
          doc: {
            url: input,
            finalUrl,
            html,
            statusCode: response.status,
            headers: responseHeaders,
            redirectChain,
            ttfbMs,
          },
        }
      }
      throw new Error(`Too many redirects: ${input}`)
    }
    catch (error) {
      return {
        _tag: 'Err',
        error: asError(error),
      }
    }
  }

  async function* run(runOpts: CrawlerRunOptions): AsyncIterable<CrawlEvent> {
    state = 'running'
    const controller = new AbortController()
    const signal = runOpts.signal
      ? AbortSignal.any([controller.signal, runOpts.signal])
      : controller.signal
    const ctx = {
      scanId: globalThis.crypto.randomUUID(),
      signal,
    }
    const limit = Math.max(0, Math.min(opts.maxRequests ?? Number.POSITIVE_INFINITY, runOpts.maxRoutes ?? 1000))
    const events: CrawlEvent[] = []
    const pending: string[] = []
    const discovered = new Set<string>()
    const seedKeys = new Set<string>()
    const linkedDownloads = new Map<string, string>()
    const audited = new Set<string>()
    const tasks = new Set<Promise<void>>()
    const waiters = new Set<() => void>()
    const allowedHosts = new Set<string>()
    let seedsDone = false
    let seedFailure: { error: unknown } | undefined
    const checkSeedFailure = () => {
      if (seedFailure)
        throw seedFailure.error
    }
    const wake = () => {
      for (const resolve of waiters)
        resolve()
      waiters.clear()
    }
    const emit = (event: CrawlEvent) => {
      events.push(event)
      wake()
    }
    const seedIterator = runOpts.seeds.seeds()[Symbol.asyncIterator]()
    let seedIteratorClosed = false
    const closeIterator = () => {
      if (seedIteratorClosed)
        return
      seedIteratorClosed = true
      // A seed provider may still await network I/O when the route limit is hit or the scan is cancelled.
      void seedIterator.return?.().catch((error: unknown) => {
        opts.logger?.warn?.('Seed source cleanup failed', error)
      })
    }
    const noFollow = Boolean(runOpts.noFollow ?? opts.noFollow)
    const startKey = noFollow || !runOpts.startUrl || !runOpts.allows || runOpts.allows(runOpts.startUrl)
      ? undefined
      : normaliseUrl(runOpts.startUrl)
    let startQueued = false
    const enqueue = (raw: string, from?: string, seed = false) => {
      if (signal.aborted || discovered.size >= limit)
        return
      if (seed && startKey && !startQueued && normaliseUrl(raw) === startKey) {
        // Left out of `discovered` so a page that is not audited does not use up maxRoutes.
        startQueued = true
        emit({ type: 'url-discovered', url: raw, from })
        allowedHosts.add(new URL(startKey).host)
        seedKeys.add(startKey)
        pending.push(startKey)
        wake()
        return
      }
      if (runOpts.allows && !runOpts.allows(raw))
        return
      // Invalid seeds remain fatal configuration errors, rather than empty scans.
      const key = normaliseUrl(raw) ?? raw
      if (discovered.has(key)) {
        // A sitemap may request a URL after we already skipped it as a linked download.
        if (seed && !seedKeys.has(key)) {
          seedKeys.add(key)
          const message = linkedDownloads.get(key)
          if (message) {
            emit({
              type: 'url-failed',
              url: key,
              error: new Error(message),
            })
          }
        }
        return
      }
      if (seed)
        emit({ type: 'url-discovered', url: raw, from })
      const parsed = new URL(raw)
      if (!['http:', 'https:'].includes(parsed.protocol))
        throw new Error(`Unsupported seed protocol: ${parsed.protocol}`)
      if (!seed && allowedHosts.size > 0 && !allowedHosts.has(parsed.host))
        return
      if (seed) {
        allowedHosts.add(parsed.host)
        seedKeys.add(key)
      }
      else if (allowedHosts.size === 0) {
        allowedHosts.add(parsed.host)
      }
      discovered.add(key)
      pending.push(key)
      if (!seed)
        emit({ type: 'url-discovered', url: key, from })
      if (discovered.size >= limit)
        closeIterator()
      wake()
    }
    const runAuditAndDelay = async (url: string, duplicate = false) => {
      const key = normaliseUrl(url) ?? url
      if (!audited.has(key) && !duplicate) {
        audited.add(key)
        emit({ type: 'url-started', url })
        try {
          await runOpts.audit(url, ctx)
          if (!signal.aborted)
            emit({ type: 'url-completed', url })
        }
        catch (error) {
          if (!signal.aborted) {
            emit({
              type: 'url-failed',
              url,
              error: asError(error),
            })
          }
        }
      }
      if (runOpts.crawlDelayMs && !signal.aborted) {
        await new Promise<void>((resolve) => {
          const finish = () => {
            clearTimeout(timer)
            signal.removeEventListener('abort', finish)
            resolve()
          }
          const timer = setTimeout(finish, runOpts.crawlDelayMs)
          signal.addEventListener('abort', finish, { once: true })
        })
      }
    }
    const visit = async (input: string) => {
      const result = await fetchHtml(input, signal, input === startKey
        ? undefined
        : runOpts.allows)
      if (signal.aborted)
        return
      if (input === startKey && (result._tag === 'Err' || result._tag === 'Download')) {
        opts.logger?.warn?.(`Could not read links from the start page ${input}`, result._tag === 'Err'
          ? result.error
          : result.message)
        emit({ type: 'url-skipped', url: input, reason: 'excluded' })
        return
      }
      if (result._tag === 'Skip') {
        emit({ type: 'url-skipped', url: input, reason: 'excluded' })
        return
      }
      if (result._tag === 'Download') {
        const inputKey = normaliseUrl(input) ?? input
        if (seedKeys.has(inputKey)) {
          emit({
            type: 'url-failed',
            url: input,
            error: new Error(result.message),
          })
        }
        else {
          if (!seedsDone)
            linkedDownloads.set(input, result.message)
          emit({ type: 'url-skipped', url: input, reason: 'non-html' })
        }
        return
      }
      if (result._tag === 'Err') {
        emit({ type: 'url-failed', url: input, error: result.error })
        return
      }
      opts.onHtmlFetched?.(result.doc)
      const url = result.url
      if (input === startKey && runOpts.allows?.(url))
        discovered.add(normaliseUrl(url) ?? url)
      const inputKey = normaliseUrl(input) ?? input
      if (seedKeys.has(inputKey)) {
        // When a seed redirects to its canonical host (e.g. www.example.com →
        // example.com), allow links on the redirected host so discovery keeps
        // working instead of dropping every link on the site.
        try {
          allowedHosts.add(new URL(url).host)
        }
        catch (_err) {
          // Ignore malformed redirected URLs.
        }
      }
      const skipFollow = noFollow || discovered.size >= limit
      const needsXDefault = Boolean(runOpts.ignoreI18nPages && /x-default/i.test(result.html))
      let xDefault: string | undefined
      if (!skipFollow || needsXDefault) {
        const discovery = extractPageDiscovery({ html: result.html, pageUrl: url, siteUrl: url })
        xDefault = discovery.xDefault
        if (!skipFollow) {
          for (const link of discovery.links)
            enqueue(link, url)
          for (const href of [discovery.canonical, discovery.xDefault]) {
            const target = sameHostCanonical(url, href)
            if (target)
              enqueue(target, url)
          }
        }
      }
      // When the requested URL itself IS the x-default (modulo www.) and
      // redirected to a regional URL (e.g. stripe.com/ -> stripe.com/au or
      // www.example.com/ -> example.com/au), do not skip it as an i18n duplicate
      // or the whole scan produces zero routes.
      const redirectedFromXDefault = Boolean(
        xDefault && isSameUrlIgnoringWww(input, xDefault, url),
      )
      const duplicate = Boolean(
        runOpts.ignoreI18nPages
        && !redirectedFromXDefault
        && isI18nAlternatePage(url, xDefault),
      )
      if (duplicate)
        emit({ type: 'url-skipped', url, reason: 'i18n-alternate' })
      await runAuditAndDelay(url, duplicate)
    }
    signal.addEventListener('abort', wake)
    // Seed discovery proceeds independently, so slow sitemaps cannot block ready URLs.
    const producer = (async () => {
      try {
        while (!signal.aborted && discovered.size < limit) {
          const next = await seedIterator.next()
          if (next.done)
            break
          enqueue(next.value.url, next.value.source, true)
        }
      }
      finally {
        closeIterator()
      }
    })().catch((error: unknown) => {
      seedFailure = { error }
    }).finally(() => {
      seedsDone = true
      wake()
    })
    void producer
    let priming = Boolean(opts.primeFirstSeed && concurrency > 1)
    try {
      while (!signal.aborted) {
        checkSeedFailure()
        const activeLimit = priming ? 1 : concurrency
        while (pending.length && tasks.size < activeLimit) {
          const input = pending.shift()!
          const isPrimeTask = priming
          const task = visit(input).catch((error: unknown) => {
            emit({
              type: 'url-failed',
              url: input,
              error: asError(error),
            })
          }).finally(() => {
            if (isPrimeTask)
              priming = false
            tasks.delete(task)
            wake()
          })
          tasks.add(task)
        }
        while (events.length)
          yield events.shift()!
        checkSeedFailure()
        if ((seedsDone || discovered.size >= limit) && !pending.length && !tasks.size)
          break
        const nextLimit = priming ? 1 : concurrency
        if (events.length || (pending.length && tasks.size < nextLimit))
          continue
        await new Promise<void>(resolve => waiters.add(resolve))
      }
      while (events.length)
        yield events.shift()!
      yield { type: 'idle' }
    }
    finally {
      controller.abort()
      closeIterator()
      signal.removeEventListener('abort', wake)
      await Promise.all(tasks)
      state = 'idle'
    }
  }

  return {
    run,
    state: () => state,
  }
}
