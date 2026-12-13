import type { ExecutionLayer, PerformanceSource, ReconciledReport } from '@unlighthouse/contracts/types/atoms'
import type { ExtractedRoute, ExtractedRouteMetrics, LighthouseResult } from './types'
import { parseScanId, parseUrl, PerformanceSourceSchema } from '@unlighthouse/contracts/types/atoms'
import { gunzipToString, gzipSync } from '../util/gzip'

// Per-LH-major-version audit id remap. Lookup is `AUDIT_MAP[version][canonical]`
// — when the canonical metric audit id has moved or been replaced in a given
// LH version, list the replacement here. Returns the canonical id unchanged
// when the version isn't pinned or the canonical id is still current.
//
// LH 13 audit removals (release notes 2025-10-10) — none of these touch the
// canonical perf metrics we map below (LCP / CLS / TBT / FCP / SI / TTFB /
// INP all kept their ids), but other consumers should be aware:
//   - removed: font-size, offscreen-images, preload-fonts, uses-rel-preload,
//     first-meaningful-paint, no-document-write, third-party-facades,
//     uses-passive-event-listeners
//   - deferred to insight equivalents: server-response-time still emits but
//     defers numericValue to Document Latency insight. lcp-breakdown emits
//     but defers to trace engine.
//
// Keeping the map empty for v12/v13 is the right behaviour — the canonical
// ids resolve directly. This scaffolding is here so a future v14 rename
// (the next likely break) only needs a row added, not a code change.
const AUDIT_MAP: Record<string, Record<string, string>> = {
  12: {},
  13: {},
}

function getNumeric(lhr: LighthouseResult, auditId: string): number | null {
  return lhr.audits[auditId]?.numericValue ?? null
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null
}

function isExecutionLayer(value: unknown): value is ExecutionLayer {
  return value === 'static' || value === 'browser' || value === 'hybrid-deduped'
}

export interface ExtractedRiplhProvenance {
  executionLayer: ExecutionLayer | null
  browserProvenance: ReconciledReport['provenance']['browserProvenance']
  escalation: ReconciledReport['provenance']['escalation']
}

function extractEscalationSignals(raw: unknown): ReconciledReport['provenance']['escalation'] {
  if (!isRecord(raw))
    return null
  const out: NonNullable<ReconciledReport['provenance']['escalation']> = {}
  if (typeof raw.emptySpaShell === 'boolean')
    out.emptySpaShell = raw.emptySpaShell
  if (typeof raw.usesImperativeWebmcp === 'boolean')
    out.usesImperativeWebmcp = raw.usesImperativeWebmcp
  if (typeof raw.heavyJsTbtRisk === 'boolean')
    out.heavyJsTbtRisk = raw.heavyJsTbtRisk
  if (typeof raw.predictedTbtMs === 'number' && Number.isFinite(raw.predictedTbtMs))
    out.predictedTbtMs = raw.predictedTbtMs
  if (typeof raw.tbtRiskTier === 'string')
    out.tbtRiskTier = raw.tbtRiskTier
  if (typeof raw.prepaintMutationsApplied === 'boolean')
    out.prepaintMutationsApplied = raw.prepaintMutationsApplied
  else if (typeof raw.prepaintMutationsApplied === 'number' && Number.isFinite(raw.prepaintMutationsApplied))
    out.prepaintMutationsApplied = raw.prepaintMutationsApplied > 0
  return Object.keys(out).length > 0
    ? out
    : null
}

function extractBrowserProvenance(raw: unknown): ReconciledReport['provenance']['browserProvenance'] {
  if (!isRecord(raw))
    return null
  const out: NonNullable<ReconciledReport['provenance']['browserProvenance']> = {}
  if (typeof raw.inheritedFrom === 'string')
    out.inheritedFrom = raw.inheritedFrom
  if (typeof raw.scriptDiffScore === 'number' && Number.isFinite(raw.scriptDiffScore))
    out.scriptDiffScore = raw.scriptDiffScore
  if (typeof raw.budgetFallback === 'boolean')
    out.budgetFallback = raw.budgetFallback
  if (typeof raw.cdpCacheHits === 'number' && Number.isFinite(raw.cdpCacheHits))
    out.cdpCacheHits = raw.cdpCacheHits
  if (typeof raw.cdpCacheMisses === 'number' && Number.isFinite(raw.cdpCacheMisses))
    out.cdpCacheMisses = raw.cdpCacheMisses
  if (typeof raw.cpuThrottleRate === 'number' && Number.isFinite(raw.cpuThrottleRate))
    out.cpuThrottleRate = raw.cpuThrottleRate
  return Object.keys(out).length > 0
    ? out
    : null
}

export function extractRiplhProvenance(lhr: LighthouseResult): ExtractedRiplhProvenance {
  const riplh = isRecord(lhr.riplh)
    ? lhr.riplh
    : undefined
  const bp = isRecord(riplh?.browserProvenance)
    ? riplh.browserProvenance
    : undefined
  const rawLayer = riplh?.layer ?? bp?.layer
  const executionLayer = isExecutionLayer(rawLayer)
    ? rawLayer
    : null
  const browserProvenance = extractBrowserProvenance(bp)
  const escalation = extractEscalationSignals(riplh?.escalation ?? lhr.needsBrowser)
  return {
    executionLayer,
    browserProvenance,
    escalation,
  }
}

export function extractExecutionMetadata(lhr: LighthouseResult): {
  executionLayer: ExecutionLayer | null
  timingMs: number | null
  warningsCount: number
  hasRuntimeError: boolean
} {
  const { executionLayer } = extractRiplhProvenance(lhr)
  const timingMs = typeof lhr.timing?.total === 'number' && Number.isFinite(lhr.timing.total)
    ? lhr.timing.total
    : null
  const warningsCount = Array.isArray(lhr.runWarnings)
    ? lhr.runWarnings.length
    : 0
  const hasRuntimeError = Boolean(lhr.runtimeError)
  return {
    executionLayer,
    timingMs,
    warningsCount,
    hasRuntimeError,
  }
}

export function buildRiplhLhrAttachment(args: {
  layer?: string
  browserProvenance?: unknown
  needsBrowser?: unknown
  fetchTime?: string
}): {
  riplh?: {
    layer?: ExecutionLayer
    browserProvenance?: Record<string, unknown>
    escalation?: NonNullable<ReconciledReport['provenance']['escalation']>
  }
  performanceSource?: PerformanceSource
} {
  const bpRecord = isRecord(args.browserProvenance)
    ? args.browserProvenance
    : undefined
  const rawLayer = args.layer ?? bpRecord?.layer
  const layer = isExecutionLayer(rawLayer)
    ? rawLayer
    : undefined
  const escalation = extractEscalationSignals(args.needsBrowser)
  const riplh = (layer || bpRecord || escalation)
    ? {
        ...(layer
          ? { layer }
          : {}),
        ...(bpRecord
          ? { browserProvenance: bpRecord }
          : {}),
        ...(escalation
          ? { escalation }
          : {}),
      }
    : undefined

  let performanceSource: PerformanceSource | undefined
  const inheritedFrom = typeof bpRecord?.inheritedFrom === 'string'
    ? bpRecord.inheritedFrom
    : undefined
  const budgetFallback = bpRecord?.budgetFallback === true
  if (layer === 'static') {
    performanceSource = {
      _tag: 'unavailable',
      reason: 'Static riplh audit estimates performance without executing a browser.',
    }
  }
  else if (budgetFallback) {
    performanceSource = {
      _tag: 'unavailable',
      reason: inheritedFrom
        ? `Chrome pool budget limit reached; performance verdict inherited from ${inheritedFrom}.`
        : 'Chrome pool budget limit reached; performance was estimated without a browser.',
    }
  }
  else if (layer === 'hybrid-deduped' && inheritedFrom) {
    performanceSource = {
      _tag: 'lab',
      auditor: 'riplh',
      capturedAt: args.fetchTime || new Date().toISOString(),
      inheritedFrom,
    }
  }

  return {
    ...(riplh
      ? { riplh }
      : {}),
    ...(performanceSource
      ? { performanceSource }
      : {}),
  }
}

export function isLighthouseResult(value: unknown): value is LighthouseResult {
  if (
    !isRecord(value)
    || typeof value.lighthouseVersion !== 'string'
    || typeof value.requestedUrl !== 'string'
    || typeof value.finalUrl !== 'string'
    || !isRecord(value.categories)
    || !isRecord(value.audits)
  ) {
    return false
  }
  const categoriesValid = Object.values(value.categories).every(category =>
    category === undefined
    || (isRecord(category) && (category.score === null || typeof category.score === 'number')),
  )
  const auditsValid = Object.values(value.audits).every(audit =>
    isRecord(audit)
    && (audit.score === null || typeof audit.score === 'number'),
  )
  return categoriesValid && auditsValid
}

export function assertLighthouseResult(value: unknown): LighthouseResult {
  if (!isLighthouseResult(value))
    throw new TypeError('Expected a Lighthouse result with valid URLs, categories, and audits.')
  return value
}

export function extractRouteMetrics(lhr: LighthouseResult): ExtractedRouteMetrics {
  const version = lhr.lighthouseVersion.split('.')[0] ?? ''
  const mapAudit = (id: string) => AUDIT_MAP[version]?.[id] ?? id

  const fpNodes = lhr.fullPageScreenshot?.nodes
  let screenshotNodes: Record<string, { left: number, top: number, width: number, height: number }> | undefined
  if (fpNodes && typeof fpNodes === 'object') {
    screenshotNodes = {}
    for (const [lhId, node] of Object.entries(fpNodes)) {
      const { left, top, width, height } = node
      if (
        typeof left === 'number'
        && typeof top === 'number'
        && typeof width === 'number'
        && width > 0
        && typeof height === 'number'
        && height > 0
      ) {
        screenshotNodes[lhId] = { left, top, width, height }
      }
    }
    if (Object.keys(screenshotNodes).length === 0)
      screenshotNodes = undefined
  }

  return {
    lcp: getNumeric(lhr, mapAudit('largest-contentful-paint')),
    // CLS is unitless (0–1+). Store it raw — every consumer (cwv pack
    // thresholds {good:0.1,poor:0.25}, route-detail thresholds, UI
    // toFixed(3)) reads it on the 0–1 scale, and none divide. Storing
    // milli-CLS (×1000) made non-zero CLS render 1000× too large and the
    // cwv pack flag every shifting page as "poor".
    cls: getNumeric(lhr, mapAudit('cumulative-layout-shift')),
    tbt: getNumeric(lhr, mapAudit('total-blocking-time')),
    fcp: getNumeric(lhr, mapAudit('first-contentful-paint')),
    si: getNumeric(lhr, mapAudit('speed-index')),
    ttfb: getNumeric(lhr, mapAudit('server-response-time')),
    inp: getNumeric(lhr, mapAudit('interaction-to-next-paint')),
    scores: {
      performance: lhr.categories.performance?.score ?? null,
      accessibility: lhr.categories.accessibility?.score ?? null,
      bestPractices: lhr.categories['best-practices']?.score ?? null,
      seo: lhr.categories.seo?.score ?? null,
      agenticBrowsing: lhr.categories['agentic-browsing']?.score ?? null,
    },
    audits: lhr.audits,
    screenshotNodes,
  }
}

export function extractRouteData(lhr: LighthouseResult): ExtractedRoute {
  return {
    ...extractRouteMetrics(lhr),
    lhrGzip: gzipSync(JSON.stringify(lhr)),
  }
}

export function decompressLhr(gzipped: Uint8Array): LighthouseResult {
  const parsed: unknown = JSON.parse(gunzipToString(gzipped))
  return assertLighthouseResult(parsed)
}

export interface ReconciledRouteReport {
  route: { path: string, url: string, routeName: string | null }
  scores: { performance: number | null, accessibility: number | null, seo: number | null, bestPractices: number | null, agenticBrowsing: number | null }
  metrics: { lcp: number | null, cls: number | null, tbt: number | null, fcp: number | null, si: number | null, ttfb: number | null, inp: number | null }
  categories: Array<{ key: string, id: string, title: string, score: number | null, categoryScoreDisplayMode: 'gauge' | 'fraction' | null }>
  audits: Record<string, { score: number | null, numericValue?: number, displayValue?: string, title?: string, description?: string }>
  capturedAt: string
  lighthouseVersion: string
  reportBlobKey: string
}

/**
 * Build the UI-shaped per-route report from an LHR. Decoupled from the LHR
 * structure so dashboard handlers + the static client never see the raw LH JSON.
 *
 * Audits are projected to the small set the UI actually renders to keep the
 * blob payload small; consumers needing the full audit blob can read the
 * companion LHR blob via `lhrBlobKey`.
 */
export function reconcileRoute(args: {
  url: string
  path: string
  routeName: string | null
  reportBlobKey: string
  lhr: LighthouseResult
  extracted?: ExtractedRouteMetrics
}): ReconciledRouteReport {
  const { url, path, routeName, reportBlobKey, lhr } = args
  const ext = args.extracted ?? extractRouteMetrics(lhr)

  const categories = Object.entries(lhr.categories ?? {}).map(([key, c]) => {
    const categoryScoreDisplayMode: 'gauge' | 'fraction' = c?.categoryScoreDisplayMode === 'fraction'
      ? 'fraction'
      : 'gauge'
    return {
      key,
      id: c?.id ?? key,
      title: c?.title ?? key,
      score: c?.score ?? null,
      categoryScoreDisplayMode,
    }
  })

  const audits: ReconciledRouteReport['audits'] = {}
  for (const [id, a] of Object.entries(lhr.audits ?? {})) {
    audits[id] = {
      score: a.score ?? null,
      numericValue: a.numericValue,
      displayValue: a.displayValue,
      title: a.title,
      description: a.description,
    }
  }

  return {
    route: { path, url, routeName },
    scores: {
      performance: ext.scores.performance,
      accessibility: ext.scores.accessibility,
      seo: ext.scores.seo,
      bestPractices: ext.scores.bestPractices,
      agenticBrowsing: ext.scores.agenticBrowsing,
    },
    metrics: {
      lcp: ext.lcp,
      cls: ext.cls,
      tbt: ext.tbt,
      fcp: ext.fcp,
      si: ext.si,
      ttfb: ext.ttfb,
      inp: ext.inp,
    },
    categories,
    audits,
    capturedAt: new Date().toISOString(),
    lighthouseVersion: lhr.lighthouseVersion,
    reportBlobKey,
  }
}

// D-030 reconciler — produces the `ReconciledReport` atom shape from a raw
// LHR. Distinct from `reconcileRoute` above (which still serves the UI's
// per-route view); this one is the substrate packs read from. Kept small and
// flat so we don't grow it past the LH features Packs actually depend on —
// `opportunities` / `diagnostics` / `fullPageScreenshot` deliberately omitted,
// callers that need them fetch the raw LHR.
//
// `severity` is derived once at ingest so packs don't reinvent the rule:
//   - manual / notApplicable / informative / error / unknown have no severity
//   - score >= 0.9 → 'pass'
//   - score >= 0.5 → 'warn'
//   - score <  0.5 → 'fail'
//   - score null on a numeric/binary audit → 'fail' (treats "couldn't run" as
//     pessimistic so packs surface it)
interface ContractAuditDetailItem {
  url: string | null
  type: string | null
  totalBytes: number | null
  wastedBytes: number | null
  node: { selector: string | null, snippet: string | null, nodeLabel: string | null } | null
  snippet: string | null
  reason: string | null
  entity: string | null
  blockingTime: number | null
  transferSize: number | null
  wastedMs: number | null
}

type ContractAuditFinding = ReconciledReport['audits'][string]

// Audits whose `details.items` we project into the reconciled blob. Adding
// an id here costs ~30 items × 6 fields per route → typically <2KB even on
// the worst-offender pages. Off-list audits stay items: null and the packs
// that need them fall through to getLhr.
//
// Membership chosen by what the built-in packs actually read (a11y-quick-
// wins + images today). Third-party packs can still call getLhr.
// Project details.items for ALL audits that produce actionable item data.
// This eliminates the need to gunzip the 200KB+ raw LHR for most queries.
const PROJECTED_DETAIL_AUDITS = new Set<string>([
  // Performance — Insight audits (LH13)
  'cache-insight',
  'cls-culprits-insight',
  'document-latency-insight',
  'dom-size-insight',
  'duplicated-javascript-insight',
  'font-display-insight',
  'forced-reflow-insight',
  'image-delivery-insight',
  'inp-breakdown-insight',
  'lcp-breakdown-insight',
  'lcp-discovery-insight',
  'legacy-javascript-insight',
  'modern-http-insight',
  'network-dependency-tree-insight',
  'render-blocking-insight',
  'third-parties-insight',
  'viewport-insight',
  // Performance — Diagnostics
  'unminified-css',
  'unminified-javascript',
  'unused-css-rules',
  'unused-javascript',
  'total-byte-weight',
  'bootup-time',
  'mainthread-work-breakdown',
  'long-tasks',
  'non-composited-animations',
  'unsized-images',
  'bf-cache',
  'user-timings',
  // Performance — Hidden but useful
  'network-requests',
  'resource-summary',
  'redirects',
  'server-response-time',
  // Accessibility — all failing audits with element-level data
  'accesskeys',
  'aria-allowed-attr',
  'aria-command-name',
  'aria-conditional-attr',
  'aria-deprecated-role',
  'aria-dialog-name',
  'aria-hidden-body',
  'aria-hidden-focus',
  'aria-input-field-name',
  'aria-meter-name',
  'aria-progressbar-name',
  'aria-prohibited-attr',
  'aria-required-attr',
  'aria-required-children',
  'aria-required-parent',
  'aria-roles',
  'aria-text',
  'aria-toggle-field-name',
  'aria-tooltip-name',
  'aria-treeitem-name',
  'aria-valid-attr-value',
  'aria-valid-attr',
  'button-name',
  'bypass',
  'color-contrast',
  'definition-list',
  'dlitem',
  'document-title',
  'duplicate-id-aria',
  'empty-heading',
  'form-field-multiple-labels',
  'frame-title',
  'heading-order',
  'html-has-lang',
  'html-lang-valid',
  'html-xml-lang-mismatch',
  'identical-links-same-purpose',
  'image-alt',
  'image-redundant-alt',
  'input-button-name',
  'input-image-alt',
  'label-content-name-mismatch',
  'label',
  'landmark-one-main',
  'link-in-text-block',
  'link-name',
  'list',
  'listitem',
  'meta-refresh',
  'meta-viewport',
  'object-alt',
  'select-name',
  'skip-link',
  'tabindex',
  'table-duplicate-name',
  'table-fake-caption',
  'target-size',
  'td-has-header',
  'td-headers-attr',
  'th-has-data-cells',
  'valid-lang',
  'video-caption',
  'autocomplete-valid',
  'presentation-role-conflict',
  'svg-img-alt',
  // Best Practices
  'is-on-https',
  'redirects-http',
  'geolocation-on-start',
  'notification-on-start',
  'csp-xss',
  'has-hsts',
  'origin-isolation',
  'clickjacking-mitigation',
  'trusted-types-xss',
  'paste-preventing-inputs',
  'image-aspect-ratio',
  'image-size-responsive',
  'doctype',
  'charset',
  'deprecations',
  'third-party-cookies',
  'errors-in-console',
  'inspector-issues',
  'js-libraries',
  'valid-source-maps',
  // SEO
  'is-crawlable',
  'meta-description',
  'http-status-code',
  'link-text',
  'crawlable-anchors',
  'robots-txt',
  'hreflang',
  'canonical',
  // Agentic Browsing (LH13)
  'agent-accessibility-tree',
  'webmcp-registered-tools',
  'webmcp-form-coverage',
  'webmcp-schema-validity',
  'llms-txt',
])

const DETAIL_ITEM_CAP = 30
type ContractScoreDisplayMode = ContractAuditFinding['scoreDisplayMode']

function contractScoreDisplayMode(value: string | undefined): ContractScoreDisplayMode {
  switch (value) {
    case 'numeric':
    case 'binary':
    case 'metricSavings':
    case 'informative':
    case 'manual':
    case 'notApplicable':
    case 'error':
      return value
    default:
      return 'unknown'
  }
}

function projectDetailItem(raw: unknown): ContractAuditDetailItem {
  const r = isRecord(raw)
    ? raw
    : {}
  const rawNode = isRecord(r.node)
    ? r.node
    : undefined
  const node = rawNode
    ? {
        selector: typeof rawNode.selector === 'string'
          ? rawNode.selector
          : null,
        snippet: typeof rawNode.snippet === 'string'
          ? rawNode.snippet
          : null,
        nodeLabel: typeof rawNode.nodeLabel === 'string'
          ? rawNode.nodeLabel
          : null,
      }
    : null
  const subItems = isRecord(r.subItems) && Array.isArray(r.subItems.items)
    ? r.subItems.items
    : undefined
  const firstSubItem = subItems?.[0]
  const reason = isRecord(firstSubItem) && typeof firstSubItem.reason === 'string'
    ? firstSubItem.reason
    : null
  return {
    url: typeof r.url === 'string'
      ? r.url
      : null,
    type: typeof r.type === 'string'
      ? r.type
      : null,
    totalBytes: typeof r.totalBytes === 'number'
      ? r.totalBytes
      : null,
    wastedBytes: typeof r.wastedBytes === 'number'
      ? r.wastedBytes
      : null,
    node,
    snippet: typeof r.snippet === 'string'
      ? r.snippet
      : null,
    reason,
    entity: typeof r.entity === 'string'
      ? r.entity
      : null,
    blockingTime: typeof r.blockingTime === 'number'
      ? r.blockingTime
      : null,
    transferSize: typeof r.transferSize === 'number'
      ? r.transferSize
      : null,
    wastedMs: typeof r.wastedMs === 'number'
      ? r.wastedMs
      : null,
  }
}

export function reconcileToContract(args: {
  scanId: string
  url: string
  device: 'mobile' | 'desktop'
  lhr: LighthouseResult
  extracted?: ExtractedRouteMetrics
  /** D-040: backend that produced the report (`local` / `psi` / `split` / …). */
  auditor?: string | null
  /** D-041: per-category backend map when a split composer fanned categories. */
  auditors?: Record<string, string> | null
  /** D-042: effective pool concurrency at capture time. */
  concurrency?: number | null
  capturedAt?: string
}): ReconciledReport {
  const { scanId, url, device, lhr } = args
  const ext = args.extracted ?? extractRouteMetrics(lhr)

  const categories: Record<string, { score: number | null, categoryScoreDisplayMode: 'gauge' | 'fraction' | null, auditRefs: Array<{ id: string, weight: number, group?: string }> }> = {}
  for (const [key, c] of Object.entries(lhr.categories ?? {})) {
    categories[key] = {
      score: c?.score ?? null,
      categoryScoreDisplayMode: c?.categoryScoreDisplayMode === 'fraction'
        ? 'fraction'
        : 'gauge',
      auditRefs: (c?.auditRefs ?? []).map(r => ({
        id: r.id,
        ...(r.group
          ? { group: r.group }
          : {}),
        // LHR usually carries a weight on every auditRef. Defensive default of
        // 0 — a non-existent weight shouldn't crash pack severity rules; they
        // already cap at "minor" when weight rounds down to 0.
        weight: typeof r.weight === 'number' && r.weight >= 0
          ? r.weight
          : 0,
      })),
    }
  }

  const audits: Record<string, ContractAuditFinding> = {}
  for (const [id, a] of Object.entries(lhr.audits ?? {})) {
    const mode = contractScoreDisplayMode(a.scoreDisplayMode)
    // Only project metricSavings when at least one field is present + numeric;
    // an empty object would round-trip as truthy and confuse pack guards.
    let metricSavings: ContractAuditFinding['metricSavings'] = null
    if (a.metricSavings) {
      const out: NonNullable<ContractAuditFinding['metricSavings']> = {}
      for (const k of ['LCP', 'FCP', 'INP', 'CLS', 'TBT'] as const) {
        const v = a.metricSavings[k]
        if (typeof v === 'number')
          out[k] = v
      }
      if (Object.keys(out).length > 0)
        metricSavings = out
    }
    // Project details.items only for allowlisted audits and cap the count.
    // Off-list audits + empty arrays stay items: null so the packs can guard
    // on truthiness without worrying about empty-array footguns.
    let items: ContractAuditDetailItem[] | null = null
    if (PROJECTED_DETAIL_AUDITS.has(id)) {
      const raw = a.details?.items
      if (Array.isArray(raw) && raw.length > 0)
        items = raw.slice(0, DETAIL_ITEM_CAP).map(projectDetailItem)
    }
    audits[id] = {
      id,
      score: a.score ?? null,
      scoreDisplayMode: mode,
      errorMessage: a.errorMessage ?? null,
      numericValue: a.numericValue ?? null,
      displayValue: a.displayValue ?? null,
      title: a.title ?? null,
      description: a.description ?? null,
      severity: deriveSeverity(a.score ?? null, mode),
      metricSavings,
      items,
    }
  }

  // Extract stackPacks (framework-specific recommendations)
  const rawStackPacks = lhr.stackPacks
  const stackPacks = rawStackPacks?.length
    ? rawStackPacks.map(sp => ({
        id: sp.id,
        title: typeof sp.title === 'string'
          ? sp.title
          : sp.id,
        iconDataURL: sp.iconDataURL ?? null,
        descriptions: sp.descriptions ?? {},
      }))
    : null

  // Extract entities (third-party origins)
  const rawEntities = lhr.entities
  const entities = rawEntities?.length
    ? rawEntities.map(e => ({
        name: e.name,
        isFirstParty: e.isFirstParty ?? false,
        origins: e.origins ?? [],
      }))
    : null

  const timing = lhr.timing
  const runtimeError = lhr.runtimeError
  const runWarnings = lhr.runWarnings
  const riplhProvenance = extractRiplhProvenance(lhr)

  return {
    schemaVersion: 2,
    scanId: parseScanId(scanId),
    url: parseUrl(url),
    device,
    metrics: {
      scorePerformance: ext.scores.performance,
      scoreAccessibility: ext.scores.accessibility,
      scoreSeo: ext.scores.seo,
      scoreBestPractices: ext.scores.bestPractices,
      scoreAgenticBrowsing: ext.scores.agenticBrowsing,
      lcp: ext.lcp,
      cls: ext.cls,
      inp: ext.inp,
      fcp: ext.fcp,
      ttfb: ext.ttfb,
      tbt: ext.tbt,
      si: ext.si,
    },
    categories,
    audits,
    provenance: {
      lighthouseVersion: lhr.lighthouseVersion,
      userAgent: lhr.userAgent ?? null,
      capturedAt: lhr.fetchTime ?? args.capturedAt ?? new Date().toISOString(),
      benchmarkIndex: lhr.environment?.benchmarkIndex ?? null,
      timingTotal: timing?.total ?? null,
      warnings: Array.isArray(runWarnings)
        ? runWarnings.filter((w): w is string => typeof w === 'string')
        : [],
      runtimeError: runtimeError?.code
        ? { code: runtimeError.code, message: runtimeError.message ?? '' }
        : null,
      auditor: args.auditor ?? null,
      auditors: args.auditors ?? null,
      concurrency: args.concurrency ?? null,
      performanceSource: resolvePerformanceSource(lhr, args.auditors?.performance ?? args.auditor ?? null, args.capturedAt),
      executionLayer: riplhProvenance.executionLayer,
      browserProvenance: riplhProvenance.browserProvenance,
      escalation: riplhProvenance.escalation,
    },
    stackPacks,
    entities,
  }
}

function deriveSeverity(
  score: number | null,
  mode: ContractScoreDisplayMode,
): 'pass' | 'warn' | 'fail' | null {
  if ([
    'manual',
    'notApplicable',
    'informative',
    'error',
    'unknown',
  ].includes(mode)) {
    return null
  }
  if (score == null)
    return 'fail'
  if (score >= 0.9)
    return 'pass'
  if (score >= 0.5)
    return 'warn'
  return 'fail'
}

function resolvePerformanceSource(lhr: LighthouseResult, auditor: string | null, capturedAt?: string): PerformanceSource {
  const supplied = PerformanceSourceSchema.safeParse(lhr.performanceSource)
  if (supplied.success)
    return supplied.data
  const riplh = extractRiplhProvenance(lhr)
  const resolvedCapturedAt = lhr.fetchTime ?? capturedAt ?? new Date().toISOString()
  if (riplh.executionLayer === 'static') {
    return {
      _tag: 'unavailable',
      reason: 'Static riplh audit estimates performance without executing a browser.',
    }
  }
  if (riplh.browserProvenance?.budgetFallback) {
    return {
      _tag: 'unavailable',
      reason: riplh.browserProvenance.inheritedFrom
        ? `Chrome pool budget limit reached; performance verdict inherited from ${riplh.browserProvenance.inheritedFrom}.`
        : 'Chrome pool budget limit reached; performance was estimated without a browser.',
    }
  }
  if (riplh.executionLayer === 'hybrid-deduped' && riplh.browserProvenance?.inheritedFrom) {
    return {
      _tag: 'lab',
      auditor: auditor ?? 'riplh',
      capturedAt: resolvedCapturedAt,
      inheritedFrom: riplh.browserProvenance.inheritedFrom,
    }
  }
  const labAuditors = [
    'riplh',
    'local',
    'psi',
    'remote-lighthouse',
    'cdp-connect',
    'dataforseo',
    'container-lighthouse',
  ]
  if (labAuditors.includes(auditor ?? ''))
    return { _tag: 'lab', auditor, capturedAt: resolvedCapturedAt }
  return { _tag: 'unavailable', reason: 'The report does not identify its performance measurement source.' }
}
