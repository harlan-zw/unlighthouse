import type { Result } from 'lighthouse'
import type { SiteAssetCache } from 'riplh'
import type { ResolvedUserConfig, UnlighthouseContext, UnlighthouseRouteReport } from '../../types'
import type { Page } from '../../types/puppeteer'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { useUnlighthouse } from '../../unlighthouse'
import { ReportArtifacts } from '../../util'
import { resolveRequestHeaders } from '../../util/requestHeaders'

const scanCaches = new WeakMap<UnlighthouseContext, SiteAssetCache>()

async function getScanCache(ctx: UnlighthouseContext): Promise<SiteAssetCache> {
  const existing = scanCaches.get(ctx)
  if (existing)
    return existing
  const { createMemoryCache } = await import('riplh')
  const cache = createMemoryCache()
  scanCaches.set(ctx, cache)
  return cache
}

/**
 * Wrap `globalThis.fetch` so first-party requests carry Unlighthouse's configured
 * headers, auth, user-agent, and scoped cookies without leaking credentials to third-party origins.
 */
export function createScopedRiplhFetch(
  resolvedConfig: ResolvedUserConfig,
  baseFetch: typeof fetch = globalThis.fetch,
): typeof fetch {
  let siteOrigin = ''
  try {
    siteOrigin = new URL(resolvedConfig.site).origin
  }
  catch {}

  return async (input, init) => {
    const reqUrl = typeof input === 'string'
      ? input
      : input instanceof URL
        ? input.href
        : input.url

    let isSameOrigin = false
    try {
      isSameOrigin = !!siteOrigin && new URL(reqUrl).origin === siteOrigin
    }
    catch {}

    const headers = new Headers(init?.headers || (input instanceof Request ? input.headers : undefined))
    if (isSameOrigin) {
      const scoped = resolveRequestHeaders(resolvedConfig, { url: reqUrl, site: resolvedConfig.site })
      for (const [k, v] of Object.entries(scoped)) {
        if (!headers.has(k))
          headers.set(k, v)
      }
    }
    if (resolvedConfig.userAgent && !headers.has('user-agent'))
      headers.set('user-agent', resolvedConfig.userAgent)

    return baseFetch(input, { ...init, headers })
  }
}

/**
 * Convert a `riplh` LHR payload into a complete Lighthouse `Result` object so
 * `ReportGenerator.generateReport(..., 'html')` and `normaliseLighthouseResult` render cleanly.
 */
export function toLighthouseResult(
  lhr: Record<string, any>,
  requestedUrl: string,
  resolvedConfig: ResolvedUserConfig,
): Result {
  const formFactor = resolvedConfig.lighthouseOptions.formFactor === 'desktop' ? 'desktop' : 'mobile'
  const finalUrl = lhr.finalDisplayedUrl || lhr.finalUrl || requestedUrl
  return {
    lighthouseVersion: lhr.lighthouseVersion || '13.7.0',
    requestedUrl: lhr.requestedUrl || requestedUrl,
    mainDocumentUrl: lhr.mainDocumentUrl || finalUrl,
    finalDisplayedUrl: finalUrl,
    finalUrl,
    fetchTime: lhr.fetchTime || new Date().toISOString(),
    gatherMode: lhr.gatherMode || 'navigation',
    runWarnings: Array.isArray(lhr.runWarnings) ? lhr.runWarnings : [],
    userAgent: lhr.userAgent || resolvedConfig.lighthouseOptions.emulatedUserAgent || '',
    environment: lhr.environment || {
      networkUserAgent: resolvedConfig.lighthouseOptions.emulatedUserAgent || '',
      hostUserAgent: resolvedConfig.lighthouseOptions.emulatedUserAgent || '',
      benchmarkIndex: 1000,
    },
    configSettings: lhr.configSettings || {
      formFactor,
      screenEmulation: resolvedConfig.lighthouseOptions.screenEmulation,
      throttlingMethod: resolvedConfig.lighthouseOptions.throttlingMethod || 'simulate',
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

export async function runRiplhAudit(
  routeReport: UnlighthouseRouteReport,
  page: Page,
  targetUrl: string,
  generateReportArtifacts: (report: Result) => { html: string, json: string },
): Promise<Result> {
  const ctx = useUnlighthouse()
  const { resolvedConfig } = ctx
  const layer = resolvedConfig.scanner.riplhLayer || 'auto'
  const formFactor = resolvedConfig.lighthouseOptions.formFactor === 'desktop' ? 'desktop' : 'mobile'
  const onlyCategories = resolvedConfig.lighthouseOptions.onlyCategories?.length
    ? resolvedConfig.lighthouseOptions.onlyCategories
    : undefined

  const { createAuditor } = await import('riplh')
  const cache = await getScanCache(ctx)
  const scopedFetch = createScopedRiplhFetch(resolvedConfig)

  let browserAdapter: any
  if (layer !== 'static') {
    const { createBrowserLayer } = await import('riplh/browser')
    // Reuse Puppeteer's already-running Chrome via CDP; leave browser lifecycle to puppeteer-cluster.
    browserAdapter = createBrowserLayer({
      wsUrl: page.browser().wsEndpoint(),
      close: async () => {},
    })
  }

  const auditor = createAuditor({
    cache,
    fetch: scopedFetch,
    browser: browserAdapter,
    layer,
    options: {
      formFactor,
      onlyCategories,
    },
  })

  try {
    const out = await auditor.auditUrl(targetUrl, { layer })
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
