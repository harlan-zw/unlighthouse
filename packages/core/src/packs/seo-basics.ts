// `seo-basics` pack — D-028. Per-route SEO health-check + sitewide
// crawlability checks.
//
// Reads every audit under the Lighthouse `seo` category (same source-of-
// truth pattern as a11y-quick-wins). Failing audits land in `findings`,
// keyed by audit id, with the routes that flagged them and a copy-paste
// fix hint.
//
// Crawlability percentage counts routes with known triad results.
// The checks are is-crawlable, http-status-code, and robots-txt.
// Missing checks remain unknown. These checks cannot prove indexing or ranking.

import type { Pack, PackReconcileCtx, SeoFinding, SeoReport, SeoRouteCheck } from '@unlighthouse/contracts/packs'
import type { LighthouseResult } from '@unlighthouse/contracts/ports'
import type { Device } from '@unlighthouse/contracts/types/atoms'
import { SeoReportSchema } from '@unlighthouse/contracts/packs'
import { isAuditEligible, isAuditPassed } from '@unlighthouse/contracts/types/atoms'
import { resolveDistinctPackRoutes } from './reconcile-context'

// ── Helpers ─────────────────────────────────────────────────────────────────

type LhrLike = Pick<LighthouseResult, 'categories' | 'audits'>

// is-crawlable is the load-bearing audit — a non-crawlable route is invisible
// to search engines regardless of how good its meta tags are. Weight comes
// out around 4 in the LHR. Everything else is weight 1.
function severityFromWeight(weight: number): SeoFinding['severity'] {
  if (weight >= 3)
    return 'critical'
  if (weight >= 1)
    return 'serious'
  if (weight > 0)
    return 'moderate'
  return 'minor'
}

// Hand-written fix hints. Falls back to the audit's `description` field
// when an audit id isn't covered.
const FIX_HINTS: Record<string, string> = {
  'is-crawlable': 'Remove `<meta name="robots" content="noindex">` and ensure robots.txt doesn\'t disallow this path.',
  'document-title': 'Add a unique, descriptive `<title>` tag. Lead with the page name, end with the brand.',
  'meta-description': 'Add a `<meta name="description">` between 50-160 characters. Summarise the page in one sentence.',
  'http-status-code': 'Return a 2xx status. 3xx redirects bleed link equity; 4xx/5xx blocks indexing entirely.',
  'link-text': 'Replace generic anchor text ("click here", "read more") with text describing the destination.',
  'crawlable-anchors': 'Make sure `<a href="…">` uses a real URL, not `javascript:` or empty. Search engines won\'t follow JS.',
  'robots-txt': 'Add a valid `robots.txt` at the site root. Even a minimal `User-agent: *` is better than nothing.',
  'hreflang': 'Ensure every `<link rel="alternate" hreflang="…">` uses a valid BCP 47 language code and self-references.',
  'canonical': 'Add `<link rel="canonical" href="…">` pointing at the preferred URL for this page.',
  'image-alt': 'Add `alt` attributes — search engines use them as a fallback when image content can\'t be parsed.',
  'structured-data': 'Add JSON-LD `schema.org` markup (Article, BreadcrumbList, Organization). Test with Google\'s Rich Results tool.',
  // Note: `font-size` was removed in Lighthouse 13 (2025-10). Hint kept for
  // pre-13 LHRs that still surface it; LH 13+ scans iterate the SEO category
  // and won't include this id, so the hint table just won't be consulted.
  'font-size': 'Use a base font-size of at least 12px; 16px is the modern default. Tiny text hurts mobile rankings.',
  'viewport': 'Add `<meta name="viewport" content="width=device-width, initial-scale=1">` — required for mobile-friendliness.',
  'plugins': 'Remove `<embed>` / `<object>` / `<applet>` references. Flash and Java applets aren\'t crawled.',
}

// The crawlability triad checks access to each URL.
// Content-quality audits, such as link-text, remain separate findings.
const CRAWL_AUDITS = ['is-crawlable', 'http-status-code', 'robots-txt'] as const

interface RawFinding {
  auditId: string
  title: string
  description: string | null
  weight: number
  routes: Set<string>
  sampleElements: Array<{
    selector: string | null
    snippet: string | null
    nodeLabel: string | null
  }>
}

interface RouteViewItem {
  selector: string | null
  snippet: string | null
  nodeLabel: string | null
}

// Per-route view of just the SEO bits seo-basics needs. Sourced from the
// reconciled blob first (LH-version stable; v2 blobs project detail items for
// SEO audits), falling back to raw LHR only when reconciled is missing or
// predates v2 item projection and a failing audit needs sample elements.
interface RouteView {
  audits: Record<string, { score: number | null, scoreDisplayMode: string, title: string | null, description: string | null, items: RouteViewItem[] | null }>
  auditWeights: Map<string, number>
  schemaVersion: number | undefined
  rawLhr: LhrLike | null
}

async function loadRouteView(url: string, device: Device, ctx: PackReconcileCtx): Promise<RouteView | null> {
  const reconciled = ctx.getReconciled
    ? await ctx.getReconciled(url, device).catch((err) => {
        ctx.logger?.debug?.(`seo-basics pack: failed to load reconciled report for ${url} [${device}]`, err)
        return null
      })
    : null

  if (reconciled?.audits && reconciled.categories?.seo) {
    const audits: RouteView['audits'] = {}
    const auditWeights = new Map<string, number>()
    for (const ref of reconciled.categories.seo?.auditRefs ?? [])
      auditWeights.set(ref.id, ref.weight ?? 0)
    for (const [id, a] of Object.entries(reconciled.audits)) {
      audits[id] = {
        score: a.score,
        scoreDisplayMode: a.scoreDisplayMode,
        title: a.title,
        description: a.description,
        items: a.items?.map(it => ({
          selector: it.node?.selector ?? null,
          snippet: it.node?.snippet ?? null,
          nodeLabel: it.node?.nodeLabel ?? null,
        })) ?? null,
      }
    }
    return { audits, auditWeights, schemaVersion: reconciled.schemaVersion, rawLhr: null }
  }

  const lhr = ctx.getLhr
    ? await ctx.getLhr(url, device).catch((err) => {
        ctx.logger?.debug?.(`seo-basics pack: failed to load LHR for ${url} [${device}]`, err)
        return null
      })
    : null

  if (!lhr)
    return null

  const audits: RouteView['audits'] = {}
  const auditWeights = new Map<string, number>()
  for (const ref of lhr.categories?.seo?.auditRefs ?? [])
    auditWeights.set(ref.id, ref.weight ?? 0)
  for (const [id, a] of Object.entries(lhr.audits ?? {})) {
    audits[id] = {
      score: a.score ?? null,
      scoreDisplayMode: a.scoreDisplayMode ?? 'unknown',
      title: a.title ?? null,
      description: a.description ?? null,
      items: null,
    }
  }

  return { audits, auditWeights, schemaVersion: undefined, rawLhr: lhr }
}

// ── Reconciler ──────────────────────────────────────────────────────────────

async function reconcile(ctx: PackReconcileCtx): Promise<SeoReport> {
  if (!ctx.getReconciled && !ctx.getLhr) {
    throw new Error('seo-basics pack requires getReconciled or getLhr (both PackReconcileCtx fetchers were undefined).')
  }

  const findings = new Map<string, RawFinding>()
  const routeChecks: SeoRouteCheck[] = []
  let routesAnalysed = 0
  let passingCrawlabilityRoutes = 0
  let failingCrawlabilityRoutes = 0
  let unknownCrawlabilityRoutes = 0

  for (const { url, device } of resolveDistinctPackRoutes(ctx.routes)) {
    const view = await loadRouteView(url, device, ctx)
    if (!view || view.auditWeights.size === 0)
      continue
    routesAnalysed++

    let passes = 0
    let fails = 0
    const checks = CRAWL_AUDITS.map((id) => {
      const audit = view.audits[id]
      return isAuditEligible(audit) && audit?.scoreDisplayMode !== 'error' ? audit?.score : null
    })
    const missingChecks = checks.filter(score => score == null).length
    const crawlability = checks.some(score => score != null && score < 0.9) ? 'fail' : missingChecks ? 'unknown' : 'pass'

    let routeRawLhr = view.rawLhr
    let routeRawLhrAttempted = routeRawLhr !== null
    for (const [auditId, weight] of view.auditWeights) {
      const audit = view.audits[auditId]
      if (!audit)
        continue
      const score = audit.score
      if (score == null || !isAuditEligible(audit) || audit.scoreDisplayMode === 'error')
        continue // notApplicable / manual — neither pass nor fail
      if (isAuditPassed(audit)) {
        passes++
        continue
      }
      // Count the failing audit and accumulate its cross-route finding.
      fails++

      let finding = findings.get(auditId)
      if (!finding) {
        finding = {
          auditId,
          title: audit.title ?? auditId,
          description: audit.description,
          weight,
          routes: new Set(),
          sampleElements: [],
        }
        findings.set(auditId, finding)
      }
      finding.routes.add(url)

      // Prefer projected items from v2 reconciled blobs; only fall back to raw
      // LHR for legacy blobs (missing schemaVersion 2) or LHR-only loads.
      if (finding.sampleElements.length < 3) {
        let sourceItems = audit.items
        if (sourceItems == null && view.schemaVersion !== 2 && !routeRawLhrAttempted && ctx.getLhr) {
          routeRawLhrAttempted = true
          routeRawLhr = await ctx.getLhr(url, device).catch((err) => {
            ctx.logger?.debug?.(`seo-basics pack: failed to load LHR for ${url} [${device}]`, err)
            return null
          })
        }
        if (sourceItems == null && routeRawLhr) {
          const rawAudit = routeRawLhr.audits?.[auditId]
          sourceItems = (rawAudit?.details?.items ?? []).flatMap(it => it.node
            ? [{
                selector: it.node.selector ?? null,
                snippet: it.node.snippet ?? null,
                nodeLabel: it.node.nodeLabel ?? null,
              }]
            : [])
        }
        for (const item of sourceItems ?? []) {
          if (finding.sampleElements.length >= 3)
            break
          if (item.selector == null && item.snippet == null && item.nodeLabel == null)
            continue
          if (finding.sampleElements.some(e => e.selector === item.selector))
            continue
          finding.sampleElements.push(item)
        }
      }
    }

    if (crawlability === 'pass')
      passingCrawlabilityRoutes++
    else if (crawlability === 'fail')
      failingCrawlabilityRoutes++
    else
      unknownCrawlabilityRoutes++
    routeChecks.push({ url, passes, fails, crawlability, missingChecks })
  }

  // Show failing checks first, then unknown checks, then passing checks.
  // Within each group, show routes with more failing audits first.
  routeChecks.sort((a, b) => {
    if (a.crawlability !== b.crawlability)
      return ['fail', 'unknown', 'pass'].indexOf(a.crawlability) - ['fail', 'unknown', 'pass'].indexOf(b.crawlability)
    return b.fails - a.fails
  })

  const result: SeoFinding[] = [...findings.values()].map((f) => {
    const routesArr = [...f.routes]
    return {
      auditId: f.auditId,
      title: f.title,
      description: f.description,
      severity: severityFromWeight(f.weight),
      weight: f.weight,
      routeCount: routesArr.length,
      routes: routesArr.slice(0, 5),
      sampleElements: f.sampleElements,
      fixHint: FIX_HINTS[f.auditId] ?? f.description ?? 'See the Lighthouse audit description for details.',
    }
  })

  const severityRank: Record<SeoFinding['severity'], number> = {
    critical: 0,
    serious: 1,
    moderate: 2,
    minor: 3,
  }
  result.sort((a, b) => {
    if (severityRank[a.severity] !== severityRank[b.severity])
      return severityRank[a.severity] - severityRank[b.severity]
    return b.routeCount - a.routeCount
  })

  const severityCounts = { critical: 0, serious: 0, moderate: 0, minor: 0 }
  for (const f of result)
    severityCounts[f.severity]++

  const measuredCrawlability = passingCrawlabilityRoutes + failingCrawlabilityRoutes
  const crawlabilityPercent = measuredCrawlability > 0
    ? Math.round((passingCrawlabilityRoutes / measuredCrawlability) * 1000) / 10
    : null

  return {
    scanId: ctx.scanId,
    routesAnalysed,
    coverage: { eligible: resolveDistinctPackRoutes(ctx.routes).length, analysed: routesAnalysed, missing: resolveDistinctPackRoutes(ctx.routes).length - routesAnalysed },
    crawlabilityPercent,
    passingCrawlabilityRoutes,
    failingCrawlabilityRoutes,
    unknownCrawlabilityRoutes,
    routeChecks: routeChecks.slice(0, 50),
    severityCounts,
    findings: result,
  }
}

// ── Pack definition ─────────────────────────────────────────────────────────

export const seoBasicsPack: Pack<SeoReport> = {
  name: 'seo-basics',
  description: 'Lighthouse SEO findings and crawlability checks, with unavailable checks and report coverage shown separately.',
  version: '2.0.0',
  auditors: [
    { kind: 'lh-category', id: 'seo', required: true },
  ],
  reconciler: reconcile,
  reportSchema: SeoReportSchema,
  ui: { tab: 'SEO', icon: 'search' },
}
