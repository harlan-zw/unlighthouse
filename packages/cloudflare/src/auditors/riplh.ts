/**
 * Cloudflare Workers adapter for `riplh@0.2.0` (`riplh/edge` WASM + optional
 * Cloudflare Browser Rendering via `riplh/browser`).
 *
 * Keeps ZERO Node-only imports so Workers bundles stay lightweight and
 * portable. Pass `browser: env.BROWSER` for two-layer auditing (`auto`,
 * `escalate`, `browser`), or omit `browser` for pure-WASM Layer 1 (`static`).
 */
import type { AuditOpts, Auditor, AuditorCapabilities, AuditorReport, Page } from '@unlighthouse/contracts/ports'
import type {
  AuditLayer,
  BrowserAuditOptions,
  BrowserBindingLike,
  BrowserLayerAdapter,
  BrowserProvenance,
  BrowserTarget,
  EscalationSignals,
  AuditOptions as RiplhAuditOptions,
  LighthouseResult as RiplhLighthouseResult,
} from 'riplh'
import { ExtractedMetricsSchema } from '@unlighthouse/contracts/types/atoms'
import { assertLighthouseResult, buildRiplhLhrAttachment, extractExecutionMetadata, extractRouteData } from '@unlighthouse/core/report'
import { createMemoryCache, createAuditor as createRiplhEdgeAuditor } from 'riplh'

export type EdgeRiplhLayer = AuditLayer

export interface EdgeRiplhAuditorOptions {
  /** Cloudflare Browser Rendering binding (`env.BROWSER`), CDP transport, or custom browser target. */
  browser?: BrowserBindingLike | BrowserTarget
  /** Custom Layer 2 browser adapter override (primarily for tests). */
  browserLayer?: BrowserLayerAdapter
  /** Target execution layer: `auto` when `browser` is supplied, `static` otherwise. */
  layer?: EdgeRiplhLayer
  /** Layer 2 browser timing/throttling options (e.g. `cpuThrottleRate`, `quietMs`, `timeoutMs`). */
  browserOptions?: BrowserAuditOptions
  /** Per-request timeout in ms for Layer 1 fetches (default: 15000). */
  timeoutMs?: number
  /** Custom fetch implementation (defaults to global `fetch`). */
  fetch?: typeof globalThis.fetch
  /** Default Lighthouse flags (e.g. `onlyCategories`, `throttlingMethod`, `throttling`). */
  defaults?: {
    lighthouseFlags?: Record<string, unknown>
  }
}

const EDGE_CATEGORIES = [
  'performance',
  'accessibility',
  'seo',
  'best-practices',
  'agentic-browsing',
] as const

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

function readOnlyCategories(flags: Record<string, unknown> | undefined): string[] | undefined {
  const oc = flags?.onlyCategories
  return Array.isArray(oc) && oc.length > 0
    ? oc.map(String)
    : undefined
}

function normalizeEdgeLhr(
  rawLhr: RiplhLighthouseResult,
  args: {
    url: string
    device: 'mobile' | 'desktop'
    layer: string
    browserProvenance?: BrowserProvenance
    needsBrowser?: EscalationSignals
    lighthouseFlags?: Record<string, unknown>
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

  const categories: Record<string, unknown> = { ...rawLhr.categories }
  const agentic = rawLhr.categories['agentic-browsing']
  if (agentic) {
    categories['agentic-browsing'] = {
      ...agentic,
      categoryScoreDisplayMode: agentic.categoryScoreDisplayMode ?? 'fraction',
    }
  }

  const resolvedUa = rawLhr.userAgent || ''
  const riplhAttachment = buildRiplhLhrAttachment({
    layer: args.layer,
    browserProvenance: args.browserProvenance,
    needsBrowser: args.needsBrowser,
    fetchTime: rawLhr.fetchTime,
  })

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
      emulatedUserAgent: resolvedUa,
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
      throttling: {
        ...defaultThrottling,
        ...existingThrottling,
        ...flagThrottling,
      },
    },
  }
}

function attachEdgeExtractedData(value: unknown, url: string): AuditorReport {
  const lhr = assertLighthouseResult(value)
  const extracted = extractRouteData(lhr)
  const executionMeta = extractExecutionMetadata(lhr)
  let path = url
  try {
    path = new URL(url).pathname
  }
  catch {
    // Preserve non-absolute route labels.
  }
  const metrics = ExtractedMetricsSchema.parse({
    url,
    path,
    routeName: null,
    scorePerformance: extracted.scores.performance,
    scoreAccessibility: extracted.scores.accessibility,
    scoreSeo: extracted.scores.seo,
    scoreBestPractices: extracted.scores.bestPractices,
    scoreAgenticBrowsing: extracted.scores.agenticBrowsing,
    lcp: extracted.lcp,
    cls: extracted.cls,
    inp: extracted.inp,
    fcp: extracted.fcp,
    ttfb: extracted.ttfb,
    tbt: extracted.tbt,
    si: extracted.si,
    lighthouseVersion: lhr.lighthouseVersion ?? 'unknown',
    auditor: 'riplh',
    executionLayer: executionMeta.executionLayer,
    timingMs: executionMeta.timingMs,
    warningsCount: executionMeta.warningsCount,
    hasRuntimeError: executionMeta.hasRuntimeError,
    capturedAt: new Date().toISOString(),
  })
  return Object.assign(lhr, { extracted: metrics, lhrGzip: extracted.lhrGzip, auditor: 'riplh' })
}

export function createEdgeRiplhAuditor(opts: EdgeRiplhAuditorOptions = {}): Auditor {
  const hasBrowser = Boolean(opts.browserLayer || opts.browser)
  const layer: EdgeRiplhLayer = opts.layer ?? (hasBrowser ? 'auto' : 'static')
  const capabilities: AuditorCapabilities = {
    reliablePerfScores: hasBrowser && layer !== 'static' && layer !== 'escalate',
    reliableFieldData: false,
    supportsThrottling: hasBrowser && layer !== 'static',
    categories: [...EDGE_CATEGORIES],
  }

  const cache = createMemoryCache()
  let browserAdapterPromise: Promise<BrowserLayerAdapter | undefined> | null = null
  let edgeAuditorPromise: Promise<ReturnType<typeof createRiplhEdgeAuditor>> | null = null

  async function ensureBrowserAdapter(): Promise<BrowserLayerAdapter | undefined> {
    if (opts.browserLayer)
      return opts.browserLayer
    if (!opts.browser || layer === 'static')
      return undefined
    if (!browserAdapterPromise) {
      const target = opts.browser
      browserAdapterPromise = import('riplh/browser').then(({ createBrowserLayer }) =>
        createBrowserLayer(target, opts.browserOptions),
      )
    }
    return browserAdapterPromise
  }

  async function ensureEdgeAuditor(): Promise<ReturnType<typeof createRiplhEdgeAuditor>> {
    if (!edgeAuditorPromise) {
      edgeAuditorPromise = ensureBrowserAdapter().then(browser =>
        createRiplhEdgeAuditor({
          fetch: opts.fetch,
          cache,
          browser,
          layer,
          timeoutMs: opts.timeoutMs ?? 15_000,
          options: {
            includeCss: true,
            includeLayout: true,
            includeAgentic: true,
            includeAxe: false,
          },
        }),
      )
    }
    return edgeAuditorPromise
  }

  return {
    name: 'riplh',
    capabilities,
    async audit(url: string, _page?: Page, auditOpts?: AuditOpts): Promise<AuditorReport> {
      auditOpts?.signal?.throwIfAborted()
      const device = auditOpts?.device ?? 'mobile'
      const mergedFlags: Record<string, unknown> = {
        ...(opts.defaults?.lighthouseFlags ?? {}),
        ...(auditOpts?.lighthouseFlags ?? {}),
      }
      const onlyCategories = readOnlyCategories(mergedFlags)
      const includeAgentic = !onlyCategories || onlyCategories.includes('agentic-browsing')
      const isMultiSample = Boolean(auditOpts?.sample && auditOpts.sample.total > 1)
      const effectiveLayer: EdgeRiplhLayer = isMultiSample && layer === 'auto' && hasBrowser
        ? 'browser'
        : layer

      const riplhOptions: RiplhAuditOptions = {
        includeCss: true,
        includeLayout: true,
        includeAgentic,
        includeAxe: false,
        formFactor: device,
        onlyCategories: onlyCategories ?? null,
      }

      const auditor = await ensureEdgeAuditor()
      const output = await auditor.auditUrl(url, {
        layer: effectiveLayer,
        options: riplhOptions,
        signal: auditOpts?.signal,
      })

      const resolvedLayer = output.layer
        ?? output.browserProvenance?.layer
        ?? (effectiveLayer === 'browser'
          ? 'browser'
          : 'static')
      const normalized = normalizeEdgeLhr(output.lhr, {
        url,
        device,
        layer: resolvedLayer,
        browserProvenance: output.browserProvenance,
        needsBrowser: output.needsBrowser,
        lighthouseFlags: mergedFlags,
      })
      return attachEdgeExtractedData(normalized, url)
    },
    async close(): Promise<void> {
      if (opts.browserLayer) {
        await opts.browserLayer.close()
        return
      }
      if (browserAdapterPromise) {
        const adapter = await browserAdapterPromise.catch(() => {
          // Ignore prior browser-layer initialization failure during cleanup.
          return undefined
        })
        await adapter?.close()
      }
    },
  }
}
