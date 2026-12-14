// `best-practices` pack — D-045. Per-route best-practices health-check.
//
// Reads every audit under the Lighthouse `best-practices` category (same
// source-of-truth pattern as `seo-basics` / `a11y-quick-wins`). Failing,
// scored audits below the native pass threshold land in `findings`.
// Informative, manual, not-applicable, error, and unknown results remain separate.
// Findings are keyed by audit id, with the
// routes that flagged them and a copy-paste fix hint.
//
// Replaces the UI's `best-practices.vue` client-side `route.audits` fan-out
// (O(routes) requests) — this pack is the one reconciler-shaped source of
// truth for the category, matching `seo-basics` and `a11y-quick-wins`.

import type { BestPracticesFinding, BestPracticesReport, Pack, PackReconcileCtx } from '@unlighthouse/contracts/packs'
import type { LighthouseResult } from '@unlighthouse/contracts/ports'
import type { Device } from '@unlighthouse/contracts/types/atoms'
import { BestPracticesReportSchema } from '@unlighthouse/contracts/packs'
import { isAuditEligible, isAuditPassed } from '@unlighthouse/contracts/types/atoms'
import { resolveDistinctPackRoutes } from './reconcile-context'

// ── Helpers ─────────────────────────────────────────────────────────────────

type LhrLike = Pick<LighthouseResult, 'categories' | 'audits'>

// weight → severity, mirroring seo-basics' severityFromWeight. Most
// best-practices audits are weight 1; a handful of security checks
// (has-hsts, csp-xss, trusted-types-xss) come in heavier.
function severityFromWeight(weight: number): BestPracticesFinding['severity'] {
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
  'is-on-https': 'Serve all resources over HTTPS. Mixed content blocks modern APIs and triggers browser warnings.',
  'redirects-http': 'Redirect HTTP to HTTPS with a 301 status at the edge to avoid plaintext requests.',
  'geolocation-on-start': 'Request `navigator.geolocation` only after a user gesture. Browsers deny prompts on page load.',
  'notification-on-start': 'Request Notification permission only after a user gesture, not on page load.',
  'csp-xss': 'Add a `Content-Security-Policy` header restricting script sources to mitigate XSS.',
  'has-hsts': 'Add `Strict-Transport-Security` with a long `max-age` so browsers do not downgrade to HTTP.',
  'origin-isolation': 'Add `Cross-Origin-Opener-Policy` and `Cross-Origin-Embedder-Policy` headers to isolate the origin.',
  'clickjacking-mitigation': 'Add `X-Frame-Options` or a `frame-ancestors` CSP directive to prevent clickjacking.',
  'trusted-types-xss': 'Adopt a Trusted Types CSP policy to block DOM-XSS sinks at the browser level.',
  'paste-preventing-inputs': 'Remove `onpaste` handlers that block pasting into password and input fields.',
  'image-aspect-ratio': 'Set explicit `width`/`height` or `aspect-ratio` matching the natural image ratio.',
  'image-size-responsive': 'Serve images sized to their rendered dimensions instead of oversized files.',
  'doctype': 'Add `<!DOCTYPE html>` on the first line so browsers do not enter quirks mode.',
  'charset': 'Declare `<meta charset="utf-8">` within the first 1024 bytes of the document.',
  'deprecations': 'Remove calls to deprecated browser APIs flagged in the console.',
  'third-party-cookies': 'Migrate third-party cookies to the Storage Access API or a first-party alternative.',
  'errors-in-console': 'Fix runtime errors logged to the console during page load.',
  'inspector-issues': 'Resolve issues flagged in the DevTools Issues panel (CORS, quirks mode, deprecations).',
  'js-libraries': 'Upgrade JavaScript libraries with known vulnerabilities to patched versions.',
  'valid-source-maps': 'Ship valid source maps for production JavaScript or omit broken map references.',
}

const CATEGORY = 'best-practices' as const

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

// Per-route view of just the best-practices bits this pack needs. Sourced
// from the reconciled blob first (LH-version stable; best-practices audits
// are in the PROJECTED_DETAIL_AUDITS allowlist so `items` already carries
// node-level detail where Lighthouse provides it), raw LHR as fallback for
// older scans that predate the reconciled blob.
interface RouteView {
  audits: Record<string, { score: number | null, scoreDisplayMode: string, title: string | null, description: string | null, items: Array<{ selector: string | null, snippet: string | null, nodeLabel: string | null }> | null }>
  auditWeights: Map<string, number>
  rawLhr: LhrLike | null
}

async function loadRouteView(url: string, device: Device, ctx: PackReconcileCtx): Promise<RouteView | null> {
  const reconciled = ctx.getReconciled
    ? await ctx.getReconciled(url, device).catch((err) => {
        ctx.logger?.debug?.(`best-practices pack: failed to load reconciled report for ${url} [${device}]`, err)
        return null
      })
    : null

  if (reconciled?.audits && reconciled.categories?.[CATEGORY]) {
    const audits: RouteView['audits'] = {}
    const auditWeights = new Map<string, number>()
    for (const ref of reconciled.categories[CATEGORY]?.auditRefs ?? [])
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
    return { audits, auditWeights, rawLhr: null }
  }

  const lhr = ctx.getLhr
    ? await ctx.getLhr(url, device).catch((err) => {
        ctx.logger?.debug?.(`best-practices pack: failed to load LHR for ${url} [${device}]`, err)
        return null
      })
    : null

  if (!lhr)
    return null

  const audits: RouteView['audits'] = {}
  const auditWeights = new Map<string, number>()
  for (const ref of lhr.categories?.[CATEGORY]?.auditRefs ?? [])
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

  return { audits, auditWeights, rawLhr: lhr }
}

// ── Reconciler ──────────────────────────────────────────────────────────────

async function reconcile(ctx: PackReconcileCtx): Promise<BestPracticesReport> {
  if (!ctx.getReconciled && !ctx.getLhr) {
    throw new Error('best-practices pack requires getReconciled or getLhr (both PackReconcileCtx fetchers were undefined).')
  }

  const findings = new Map<string, RawFinding>()
  let routesAnalysed = 0

  for (const { url, device } of resolveDistinctPackRoutes(ctx.routes)) {
    const view = await loadRouteView(url, device, ctx)
    if (!view || view.auditWeights.size === 0)
      continue
    routesAnalysed++

    for (const [auditId, weight] of view.auditWeights) {
      const audit = view.audits[auditId]
      if (!audit)
        continue
      const score = audit.score
      // notApplicable / manual / informative audits carry no numeric score —
      // neither pass nor fail, mirrors the UI's `a.score === null` skip.
      if (score == null || !isAuditEligible(audit) || isAuditPassed(audit) || audit.scoreDisplayMode === 'error')
        continue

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

      // Prefer the reconciled projection's items (already node-shaped);
      // fall back to raw LHR detail items for older scans.
      const rawAudit = view.rawLhr?.audits?.[auditId]
      const sourceItems = audit.items ?? (rawAudit?.details?.items ?? []).map(it => ({
        selector: it.node?.selector ?? null,
        snippet: it.node?.snippet ?? null,
        nodeLabel: it.node?.nodeLabel ?? null,
      }))
      for (const item of sourceItems) {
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

  const result: BestPracticesFinding[] = [
    ...findings.values(),
  ].map((f) => {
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

  const severityRank: Record<BestPracticesFinding['severity'], number> = {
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

  const severityCounts = {
    critical: 0,
    serious: 0,
    moderate: 0,
    minor: 0,
  }
  for (const f of result)
    severityCounts[f.severity]++

  return {
    scanId: ctx.scanId,
    routesAnalysed,
    coverage: { eligible: resolveDistinctPackRoutes(ctx.routes).length, analysed: routesAnalysed, missing: resolveDistinctPackRoutes(ctx.routes).length - routesAnalysed },
    severityCounts,
    findings: result,
  }
}

// ── Pack definition ─────────────────────────────────────────────────────────

export const bestPracticesPack: Pack<BestPracticesReport> = {
  name: 'best-practices',
  description: 'Best Practices findings grouped by rule: HTTPS and security headers, console errors, deprecated APIs, and image sizing.',
  version: '2.0.0',
  auditors: [
    { kind: 'lh-category', id: 'best-practices', required: true },
  ],
  reconciler: reconcile,
  reportSchema: BestPracticesReportSchema,
  ui: { tab: 'Best Practices', icon: 'shield-check' },
}
