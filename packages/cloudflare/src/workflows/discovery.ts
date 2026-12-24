import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { manualSeeds } from '@unlighthouse/core/seeds'
import { createFilter } from '@unlighthouse/core/util/filter'
import { extractPageDiscovery } from '@unlighthouse/core/util/html-discovery'
import { normaliseUrl } from '@unlighthouse/core/util/i18n'
import { fuseSeedsDedup, workerSitemapSeeds } from '../seeds'

export const MAX_CLOUDFLARE_SCAN_QUEUE = 200
export const MAX_LINK_DISCOVERY_HTML_BYTES = 2 * 1024 * 1024
export const DEFAULT_LINK_DISCOVERY_TIMEOUT_MS = 15_000

export function resolveScanQueueLimit(config: UnlighthouseConfig): number {
  return Math.min(MAX_CLOUDFLARE_SCAN_QUEUE, config.scanner?.maxRoutes || MAX_CLOUDFLARE_SCAN_QUEUE)
}

function buildAllows(config: UnlighthouseConfig): (url: string) => boolean {
  const filter = createFilter({
    include: config.scanner?.include,
    exclude: config.scanner?.exclude,
  })
  return (url: string): boolean => {
    try {
      return filter(new URL(url).pathname)
    }
    catch (_err) {
      return filter(url)
    }
  }
}

async function cancelBody(response: Response): Promise<void> {
  await response.body?.cancel().catch(() => {
    // Best-effort cleanup of a discarded response stream.
  })
}

async function cancelReader(reader: ReadableStreamDefaultReader<Uint8Array>, reason?: string): Promise<void> {
  await reader.cancel(reason).catch(() => {
    // Best-effort cleanup when aborting or discarding an active stream reader.
  })
}

export async function readBoundedText(response: Response, maxBytes: number): Promise<string> {
  const declaredLength = response.headers.get('content-length')
  if (declaredLength !== null) {
    const bytes = Number(declaredLength)
    if (Number.isFinite(bytes) && bytes > maxBytes) {
      await cancelBody(response)
      throw new RangeError(`Response body exceeds ${maxBytes} bytes.`)
    }
  }

  if (!response.body)
    return ''

  const reader = response.body.getReader()
  const decoder = new TextDecoder()
  let bytes = 0
  let text = ''
  let finished = false
  try {
    while (true) {
      const { value, done } = await reader.read()
      if (done) {
        finished = true
        break
      }
      bytes += value.byteLength
      if (bytes > maxBytes) {
        await cancelReader(reader, 'response body limit exceeded')
        finished = true
        throw new RangeError(`Response body exceeds ${maxBytes} bytes.`)
      }
      text += decoder.decode(value, { stream: true })
    }
    return text + decoder.decode()
  }
  catch (error) {
    if (!finished)
      await cancelReader(reader)
    throw error
  }
  finally {
    reader.releaseLock()
  }
}

export interface CloudflareInitialDiscoveryInput {
  site: string
  mode: 'site' | 'page'
  config: UnlighthouseConfig
}

export interface CloudflareInitialDiscoveryResult {
  urls: string[]
  linkDiscovery: boolean
}

/** Discover the stable initial queue from the manual seed and sitemap. */
export async function discoverCloudflareScanUrls(
  input: CloudflareInitialDiscoveryInput,
): Promise<CloudflareInitialDiscoveryResult> {
  const { site, mode, config } = input
  const seedSources = [
    manualSeeds({
      urls: [site],
    }),
  ]
  const sitemap = config.scanner?.sitemap
  if (mode !== 'page' && sitemap !== false) {
    seedSources.push(workerSitemapSeeds({
      site: () => site,
      sitemaps: Array.isArray(sitemap)
        ? sitemap
        : true,
    }))
  }

  const allows = buildAllows(config)
  const limit = resolveScanQueueLimit(config)
  const urls: string[] = []
  const seen = new Set<string>()
  for await (const seed of fuseSeedsDedup(seedSources).seeds()) {
    if (urls.length >= limit)
      break
    const canonical = normaliseUrl(seed.url) ?? seed.url
    if (seen.has(canonical) || !allows(canonical))
      continue
    seen.add(canonical)
    urls.push(canonical)
  }

  return {
    urls,
    linkDiscovery: mode !== 'page' && urls.length <= 1,
  }
}

export interface CloudflareLinkDiscoveryInput {
  pageUrl: string
  site: string
  config: UnlighthouseConfig
  maxBytes?: number
  timeoutMs?: number
}

/** Fetch and parse bounded same-origin links for sitemap-less scans. */
export async function discoverCloudflarePageLinks(
  input: CloudflareLinkDiscoveryInput,
): Promise<string[]> {
  const timeoutMs = Math.max(1, input.timeoutMs ?? DEFAULT_LINK_DISCOVERY_TIMEOUT_MS)
  const response = await fetch(input.pageUrl, {
    headers: { accept: 'text/html' },
    // Never let discovery follow an unchecked redirect to a different origin.
    redirect: 'manual',
    signal: AbortSignal.timeout(timeoutMs),
  })
  if (!response.ok || !(response.headers.get('content-type') ?? '').includes('text/html')) {
    await cancelBody(response)
    return []
  }

  const html = await readBoundedText(response, input.maxBytes ?? MAX_LINK_DISCOVERY_HTML_BYTES)
  const discovery = extractPageDiscovery({ html, pageUrl: input.pageUrl, siteUrl: input.site })
  for (const malformed of discovery.malformedLinks) {
    logOperationalWarn('cloudflare.link_discovery_url_skipped', malformed.error, {
      raw: malformed.href,
      pageUrl: input.pageUrl,
    })
  }
  const allows = buildAllows(input.config)
  return discovery.links.filter(allows)
}
