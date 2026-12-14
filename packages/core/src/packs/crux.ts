// `crux` pack — bridge to Chrome User Experience Report field data.
//
// Phase 11 / issue #349 — scope:
//   - Per-route p75 LCP / CLS / INP from CrUX next to the lab numbers
//   - Origin-level fallback when a URL has no per-URL CrUX coverage
//   - Severity bucketed against the Google p75 thresholds (good/ni/poor)
//   - "Lab vs field" gap detector: per (url, device) joins the LAB verdict
//     (Lighthouse-extracted metrics on the ScanRoute) with the FIELD verdict
//     (CrUX p75 for the same metric) and partitions into three buckets:
//       * goodLabPoorField — lab passed but real users hit it (most damning)
//       * poorLabGoodField — lab pessimistic, real users fine (tuning hint)
//       * aligned          — lab and field agree on verdict
//     This is the wedge against single-URL competitors: lab-only scores miss
//     real-world variance (slow networks, low-end devices) and field-only
//     hides actionable fixes; we surface both, joined.
//
// Deferred to follow-up PRs (see #349):
//   - UI surfacing in `packages/ui/` (results pages, dashboard widgets).
//
// Why a Pack and not just the existing CrUX auditor:
//   - The auditor (`packages/core/src/auditors/crux.ts`) synthesises a full
//     LHR shaped row from CrUX history — it REPLACES a lab audit when used
//     as a provider.
//   - This pack runs ALONGSIDE any auditor (local, psi, …). It enriches
//     existing ScanRoutes with field p75 numbers so a lab scan can ship
//     "here's the lab metric AND the CrUX p75 for the same URL" without
//     having to swap auditors.
//
// Network: uses baseline `globalThis.fetch`. No new HTTP deps.
// Tests stub `globalThis.fetch` to avoid hitting the live API.
//
// API key resolution (matches the `psi.apiKey` style — see
// `packages/contracts/src/config/index.ts` AuditorProvider discriminator
// where `crux` already declares `apiKey?: string`):
//   1. Explicit config: `auditor.cruxApiKey` (zod-validated string)
// If absent, the pack short-circuits — the report is still
// emitted but every finding has `source: 'none'`. This means the pack
// is safe to register globally; users without a key just see "no
// field data" instead of a hard failure.

import type { CruxFinding, CruxFormFactor, CruxReport, CruxSource, GapAnalysis, GapEntry, Pack, PackReconcileCtx } from '@unlighthouse/contracts/packs'
import type { Device, PerformanceSource, ScanRoute } from '@unlighthouse/contracts/types/atoms'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { CruxReportSchema } from '@unlighthouse/contracts/packs'
import { z } from 'zod'

// ── Thresholds ──────────────────────────────────────────────────────────────
// web.dev/articles/vitals — kept in sync with the cwv pack's THRESHOLDS table
// and the CrUX auditor's CWV_THRESHOLDS so a CrUX-sourced row scores the same
// way the lab row would on the same number.

const THRESHOLDS = {
  lcp: { good: 2500, poor: 4000 },
  cls: { good: 0.1, poor: 0.25 },
  inp: { good: 200, poor: 500 },
} as const

type MetricKey = keyof typeof THRESHOLDS

// ── CrUX API client ─────────────────────────────────────────────────────────

const CRUX_ENDPOINT = 'https://chromeuxreport.googleapis.com/v1/records:queryRecord'

/** Hosted CrUX History proxy for zero-config origin-level field metrics on public sites. */
export const DEFAULT_CRUX_PROXY_URL = 'https://crux.unlighthouse.dev'

const CruxProxyPointSchema = z.object({
  value: z.union([
    z.number(),
    z.string(),
  ]),
  time: z.number(),
})

const CruxProxyResponseSchema = z.object({
  exists: z.boolean().optional(),
  dates: z.array(z.number()).optional(),
  cls: z.array(CruxProxyPointSchema).optional(),
  lcp: z.array(CruxProxyPointSchema).optional(),
  inp: z.array(CruxProxyPointSchema).optional(),
})

export interface CruxProxySeries {
  lcp: Array<{ value: number, time: number }>
  cls: Array<{ value: number, time: number }>
  inp: Array<{ value: number, time: number }>
}

/** True when `hostname` is a public domain eligible for hosted CrUX proxy lookup. */
export function isPublicCruxHost(hostname: string): boolean {
  const host = hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.+$/, '')
  if (!host || !host.includes('.'))
    return false
  if (host === 'localhost' || host.endsWith('.localhost') || host.endsWith('.local') || host.endsWith('.test') || host.endsWith('.internal'))
    return false
  // Reject IPv4 literals (loopback, RFC1918, or raw IP) and IPv6 literals.
  if (/^\d+(?:\.\d+){3}$/.test(host) || host.includes(':'))
    return false
  return true
}

function normaliseProxySeries(points: Array<{ value: number | string, time: number }> | undefined, allowZero: boolean): Array<{ value: number, time: number }> {
  if (!points?.length)
    return []
  return points.flatMap((point) => {
    const value = typeof point.value === 'string'
      ? Number.parseFloat(point.value)
      : point.value
    if (!Number.isFinite(value))
      return []
    if (!allowZero && value <= 0)
      return []
    if (allowZero && value < 0)
      return []
    return [
      { value, time: point.time },
    ]
  })
}

function formatEpochDay(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10)
}

/**
 * Fetch origin-level CrUX history via the hosted Unlighthouse proxy (no API key required).
 * Returns latest origin p75 metrics plus the normalised time series, or null when unavailable.
 */
export async function fetchCruxProxyOrigin(
  hostname: string,
  proxyUrl: string = DEFAULT_CRUX_PROXY_URL,
): Promise<{ origin: CruxQueryResult, series: CruxProxySeries } | null> {
  if (!isPublicCruxHost(hostname))
    return null
  const base = proxyUrl.replace(/\/$/, '')
  const endpoint = `${base}/api/${encodeURIComponent(hostname)}/crux/history`
  const res = await fetch(endpoint, {
    signal: AbortSignal.timeout(5000),
  })
  if (res.status === 404 || res.status === 400)
    return null
  if (!res.ok)
    throw new Error(`CrUX proxy ${res.status}: ${res.statusText}`)
  const json: unknown = await res.json()
  const parsed = CruxProxyResponseSchema.safeParse(json)
  if (!parsed.success || parsed.data.exists === false)
    return null

  const lcp = normaliseProxySeries(parsed.data.lcp, false)
  const cls = normaliseProxySeries(parsed.data.cls, true)
  const inp = normaliseProxySeries(parsed.data.inp, false)
  if (!lcp.length && !cls.length && !inp.length)
    return null

  const lcp_p75 = lcp.length
    ? lcp[lcp.length - 1]!.value
    : null
  const cls_p75 = cls.length
    ? cls[cls.length - 1]!.value
    : null
  const inp_p75 = inp.length
    ? inp[inp.length - 1]!.value
    : null
  const dates = parsed.data.dates ?? []
  const collectionPeriod = dates.length
    ? {
        firstDate: formatEpochDay(dates[0]!),
        lastDate: formatEpochDay(dates[dates.length - 1]!),
      }
    : null

  return {
    origin: {
      source: 'origin',
      collectionPeriod,
      scopeUrl: `https://${hostname}`,
      lcp_p75,
      cls_p75,
      inp_p75,
    },
    series: { lcp, cls, inp },
  }
}

// Raw CrUX response shape — only the fields we read. See:
// https://developer.chrome.com/docs/crux/api/#queryrecord
const CruxPercentilesSchema = z.object({
  p75: z.union([
    z.number(),
    z.string(),
  ]).optional(),
})
const CruxMetricSchema = z.object({
  percentiles: CruxPercentilesSchema.optional(),
})
const CruxApiRecordSchema = z.object({
  collectionPeriod: z.object({
    firstDate: z.object({
      year: z.number(),
      month: z.number(),
      day: z.number(),
    }),
    lastDate: z.object({
      year: z.number(),
      month: z.number(),
      day: z.number(),
    }),
  }).optional(),
  key: z.object({
    formFactor: z.enum(['PHONE', 'DESKTOP', 'TABLET']).optional(),
    origin: z.string().optional(),
    url: z.string().optional(),
  }),
  metrics: z.object({
    largest_contentful_paint: CruxMetricSchema.optional(),
    cumulative_layout_shift: CruxMetricSchema.optional(),
    interaction_to_next_paint: CruxMetricSchema.optional(),
  }).optional(),
})
const CruxApiEnvelopeSchema = z.object({
  record: CruxApiRecordSchema.optional(),
  error: z.object({
    code: z.number().optional(),
    message: z.string().optional(),
    status: z.string().optional(),
  }).optional(),
})
type CruxApiRecord = z.infer<typeof CruxApiRecordSchema>

export interface CruxQueryResult {
  source: CruxSource
  collectionPeriod: { firstDate: string, lastDate: string } | null
  scopeUrl: string | null
  lcp_p75: number | null
  cls_p75: number | null
  inp_p75: number | null
}

function originOf(url: string): string {
  const parsed = new URL(url)
  return `${parsed.protocol}//${parsed.host}`
}

function readP75(metric: { percentiles?: { p75?: number | string } } | undefined): number | null {
  const raw = metric?.percentiles?.p75
  if (raw == null)
    return null
  const num = typeof raw === 'string'
    ? Number.parseFloat(raw)
    : raw
  return Number.isFinite(num)
    ? num
    : null
}

function metricsFromRecord(record: CruxApiRecord | undefined): {
  lcp_p75: number | null
  cls_p75: number | null
  inp_p75: number | null
} {
  return {
    lcp_p75: readP75(record?.metrics?.largest_contentful_paint),
    cls_p75: readP75(record?.metrics?.cumulative_layout_shift),
    inp_p75: readP75(record?.metrics?.interaction_to_next_paint),
  }
}

async function postCrux(
  apiKey: string,
  body: Record<string, unknown>,
): Promise<{ ok: true, record?: CruxApiRecord } | { ok: false, status: number }> {
  const res = await fetch(`${CRUX_ENDPOINT}?key=${encodeURIComponent(apiKey)}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify(body),
  })
  if (res.status === 404)
    return { ok: false, status: 404 }
  if (!res.ok) {
    // 400 from CrUX usually means "no data" (e.g. origin not in dataset).
    // Treat as a soft miss so the pack continues with origin fallback / none.
    if (res.status === 400)
      return { ok: false, status: 400 }
    const body = await res.text().catch((err) => {
      logOperationalWarn('api.error_body_read_failed', err, { endpoint: CRUX_ENDPOINT, status: res.status })
      return ''
    })
    throw new Error(`CrUX API ${res.status}: ${body.slice(0, 200)}`)
  }
  const json: unknown = await res.json()
  const parsed = CruxApiEnvelopeSchema.parse(json)
  return { ok: true, record: parsed.record }
}

/**
 * Query the CrUX REST API for a single URL. Returns p75 values plus
 * a `source` tag indicating which lookup hit:
 *  - `'url'`    — per-URL record matched
 *  - `'origin'` — per-URL missed (404 / 400), origin-level fallback hit
 *  - `'none'`   — both missed, or the response carried no metric payload
 *
 * Throws only on unexpected (non-400/404) HTTP errors; per-route misses
 * are normal and represented in the return value.
 */
export async function queryCrux(
  url: string,
  formFactor: CruxFormFactor,
  apiKey: string,
): Promise<CruxQueryResult> {
  const formFactorBody = formFactor === 'ALL_FORM_FACTORS'
    ? {}
    : { formFactor }

  // 1) Try per-URL record.
  const urlAttempt = await postCrux(apiKey, { url, ...formFactorBody })
  if (urlAttempt.ok && urlAttempt.record) {
    const metrics = metricsFromRecord(urlAttempt.record)
    if (metrics.lcp_p75 != null || metrics.cls_p75 != null || metrics.inp_p75 != null) {
      return {
        source: 'url',
        scopeUrl: urlAttempt.record.key.url ?? url,
        collectionPeriod: periodFromRecord(urlAttempt.record),
        ...metrics,
      }
    }
  }

  // 2) Per-URL missed → origin-level fallback.
  const originAttempt = await postCrux(apiKey, {
    origin: originOf(url),
    ...formFactorBody,
  })
  if (originAttempt.ok && originAttempt.record) {
    const metrics = metricsFromRecord(originAttempt.record)
    if (metrics.lcp_p75 != null || metrics.cls_p75 != null || metrics.inp_p75 != null) {
      return {
        source: 'origin',
        scopeUrl: originAttempt.record.key.origin ?? originOf(url),
        collectionPeriod: periodFromRecord(originAttempt.record),
        ...metrics,
      }
    }
  }

  return {
    source: 'none',
    scopeUrl: null,
    collectionPeriod: null,
    lcp_p75: null,
    cls_p75: null,
    inp_p75: null,
  }
}

function periodFromRecord(record: CruxApiRecord): CruxQueryResult['collectionPeriod'] {
  const period = record.collectionPeriod
  if (!period)
    return null
  const date = (value: { year: number, month: number, day: number }) => `${value.year}-${String(value.month).padStart(2, '0')}-${String(value.day).padStart(2, '0')}`
  return {
    firstDate: date(period.firstDate),
    lastDate: date(period.lastDate),
  }
}

// ── Severity ────────────────────────────────────────────────────────────────

function verdictFor(metric: MetricKey, value: number | null): 'good' | 'needsImprovement' | 'poor' | null {
  if (value == null)
    return null
  const t = THRESHOLDS[metric]
  if (value <= t.good)
    return 'good'
  if (value <= t.poor)
    return 'needsImprovement'
  return 'poor'
}

// Severity rank — bigger is worse. The route-level severity is the worst
// across the three metrics we have data for.
const SEVERITY_RANK = {
  good: 0,
  needsImprovement: 1,
  poor: 2,
  unknown: 3,
} as const

function worstSeverity(metrics: {
  lcp_p75: number | null
  cls_p75: number | null
  inp_p75: number | null
}): CruxFinding['severity'] {
  const verdicts = [
    verdictFor('lcp', metrics.lcp_p75),
    verdictFor('cls', metrics.cls_p75),
    verdictFor('inp', metrics.inp_p75),
  ].filter((v): v is 'good' | 'needsImprovement' | 'poor' => v != null)

  if (!verdicts.length)
    return 'unknown'
  return verdicts.reduce<'good' | 'needsImprovement' | 'poor'>((acc, v) => {
    return SEVERITY_RANK[v] > SEVERITY_RANK[acc]
      ? v
      : acc
  }, 'good')
}

// ── Lab vs field gap detector ───────────────────────────────────────────────

// CrUX speaks PHONE/DESKTOP/TABLET; the rest of the scan stack speaks
// 'mobile'/'desktop'. TABLET is intentionally dropped — we never schedule
// tablet lab runs, so there's nothing to join against.
function deviceFromFormFactor(formFactor: CruxFormFactor): Device | null {
  if (formFactor === 'PHONE')
    return 'mobile'
  if (formFactor === 'DESKTOP')
    return 'desktop'
  // TABLET / ALL_FORM_FACTORS have no lab counterpart in this codebase.
  return null
}

// The three CrUX metrics on a finding mapped to their lab ScanRoute columns.
// Keep this aligned with the THRESHOLDS table at the top of the file — both
// lab and field verdicts use the same Google p75 thresholds, which is the
// whole reason an apples-to-apples comparison is meaningful.
const COMPARABLE_METRICS = [
  { metric: 'lcp', field: 'lcp_p75', lab: 'lcp' },
  { metric: 'cls', field: 'cls_p75', lab: 'cls' },
  { metric: 'inp', field: 'inp_p75', lab: 'inp' },
] as const

/**
 * Join lab metrics (per `(url, device)` on ScanRoute) with CrUX findings
 * (per `(url, formFactor)`) and partition into three buckets by verdict
 * agreement. Routes / metrics with missing data on either side are skipped
 * silently — they're not "aligned", they're just "unknown" and don't
 * belong in any bucket.
 *
 * Exported for unit testing — the reconciler is the production caller.
 */
export function analyzeLabVsField(
  routes: ReadonlyArray<ScanRoute>,
  findings: ReadonlyArray<CruxFinding>,
  sources: ReadonlyMap<string, PerformanceSource> = new Map(),
): GapAnalysis {
  const result: GapAnalysis = {
    goodLabPoorField: [],
    poorLabGoodField: [],
    aligned: [],
  }

  // Index lab routes by `(device, url)` so the inner loop over findings is
  // O(1) per lookup. Field findings are the natural outer loop because
  // they're the data we conditionally have — lab is always present.
  const labIndex = new Map<string, ScanRoute>()
  for (const route of routes) {
    labIndex.set(`${route.device}|${route.url}`, route)
  }

  for (const finding of findings) {
    // No field data → no comparison possible.
    if (finding.source === 'none')
      continue
    const device = deviceFromFormFactor(finding.formFactor)
    if (!device)
      continue
    const route = labIndex.get(`${device}|${finding.url}`)
    const source = sources.get(`${device}|${finding.url}`)
    if (source?._tag !== 'lab')
      continue
    if (!route)
      continue

    for (const { metric, field, lab } of COMPARABLE_METRICS) {
      const fieldValue = finding[field]
      const labValueRaw = route[lab]
      const labValue = typeof labValueRaw === 'number'
        ? labValueRaw
        : null
      if (fieldValue == null || labValue == null)
        continue

      const labVerdict = verdictFor(metric, labValue)
      const fieldVerdict = verdictFor(metric, fieldValue)
      if (!labVerdict || !fieldVerdict)
        continue

      const entry: GapEntry = {
        url: finding.url,
        labCapturedAt: source.capturedAt,
        fieldCollectionPeriod: finding.collectionPeriod,
        fieldScope: finding.source === 'origin'
          ? 'origin'
          : 'url',
        fieldScopeUrl: finding.scopeUrl ?? finding.url,
        formFactor: finding.formFactor,
        metric,
        labVerdict,
        fieldVerdict,
        labValue,
        fieldValue,
      }

      if (labVerdict === 'good' && fieldVerdict === 'poor')
        result.goodLabPoorField.push(entry)
      else if (labVerdict === 'poor' && fieldVerdict === 'good')
        result.poorLabGoodField.push(entry)
      else if (labVerdict === fieldVerdict)
        result.aligned.push(entry)
      // Other combinations (e.g. good/ni, poor/ni, ni/good) are real but not
      // in the headline buckets — leave them out rather than invent a fourth
      // bin nobody asked for. We can extend the schema later if needed.
    }
  }

  return result
}

// ── Pack config ─────────────────────────────────────────────────────────────

export interface CruxPackOptions {
  apiKey?: string
  /** Optional hosted CrUX proxy URL used for zero-config origin-level data when `apiKey` is absent. */
  proxyUrl?: string
  formFactor?: CruxFormFactor
}

function resolveApiKey(opts: CruxPackOptions, ctx: PackReconcileCtx): string | null {
  // `ctx.config?.auditor?.cruxApiKey` would be the long-term path
  // once the reconcile ctx carries the full UnlighthouseOptions blob. For
  // now the auditor config drops into the pack via the explicit `apiKey`
  // option (host wiring sets it from `auditor.cruxApiKey` / the `crux`
  // provider). Hosts translate environment variables at creation time.
  void ctx
  return opts.apiKey ?? null
}

// ── Reconciler ──────────────────────────────────────────────────────────────

function formFactorForRoute(route: ScanRoute, explicit?: CruxFormFactor): CruxFormFactor {
  if (explicit)
    return explicit
  return route.device === 'desktop'
    ? 'DESKTOP'
    : 'PHONE'
}

function buildPack(options: CruxPackOptions = {}): Pack<CruxReport> {
  async function reconcile(ctx: PackReconcileCtx): Promise<CruxReport> {
    const apiKey = resolveApiKey(options, ctx)
    const routes = ctx.routes
    const findings: CruxFinding[] = []
    const severityCounts = {
      good: 0,
      needsImprovement: 0,
      poor: 0,
      unknown: 0,
    }
    let hasOriginFallback = false
    let totalRoutesQueried = 0

    // No key → use hosted origin CrUX proxy when configured, otherwise emit stub.
    if (!apiKey) {
      if (options.proxyUrl && routes.length > 0) {
        const originCache = new Map<string, CruxQueryResult | null>()
        for (const route of routes) {
          const routeFormFactor = formFactorForRoute(route, options.formFactor)
          // Hosted proxy returns PHONE origin CrUX only; never mislabel non-PHONE rows.
          if (routeFormFactor !== 'PHONE') {
            findings.push({
              url: route.url,
              formFactor: routeFormFactor,
              lcp_p75: null,
              cls_p75: null,
              inp_p75: null,
              source: 'none',
              collectionPeriod: null,
              scopeUrl: null,
              severity: 'unknown',
            })
            severityCounts.unknown++
            continue
          }
          let hostname = ''
          try {
            hostname = new URL(route.url).hostname
          }
          catch {
            hostname = ''
          }
          if (!originCache.has(hostname)) {
            if (!isPublicCruxHost(hostname)) {
              originCache.set(hostname, null)
            }
            else {
              totalRoutesQueried++
              try {
                const proxy = await fetchCruxProxyOrigin(hostname, options.proxyUrl)
                originCache.set(hostname, proxy?.origin ?? null)
              }
              catch (error) {
                const message = error instanceof Error
                  ? error.message
                  : String(error)
                ctx.logger?.warn?.(`crux pack: proxy lookup failed for ${hostname}: ${message}`)
                originCache.set(hostname, null)
              }
            }
          }
          const result = originCache.get(hostname)
          if (result) {
            hasOriginFallback = true
            const severity = worstSeverity(result)
            severityCounts[severity]++
            findings.push({
              url: route.url,
              formFactor: routeFormFactor,
              lcp_p75: result.lcp_p75,
              cls_p75: result.cls_p75,
              inp_p75: result.inp_p75,
              source: result.source,
              collectionPeriod: result.collectionPeriod,
              scopeUrl: result.scopeUrl,
              severity,
            })
          }
          else {
            findings.push({
              url: route.url,
              formFactor: routeFormFactor,
              lcp_p75: null,
              cls_p75: null,
              inp_p75: null,
              source: 'none',
              collectionPeriod: null,
              scopeUrl: null,
              severity: 'unknown',
            })
            severityCounts.unknown++
          }
        }

        const sources = new Map<string, PerformanceSource>()
        for (const route of routes) {
          const contract = ctx.getReconciled
            ? await ctx.getReconciled(route.url, route.device)
            : null
          if (contract?.provenance.performanceSource)
            sources.set(`${route.device}|${route.url}`, contract.provenance.performanceSource)
        }
        return {
          scanId: ctx.scanId,
          routesAnalysed: routes.length,
          totalRoutesQueried,
          hasOriginFallback,
          severityCounts,
          findings,
          gapAnalysis: analyzeLabVsField(routes, findings, sources),
        }
      }

      for (const r of routes) {
        findings.push({
          url: r.url,
          formFactor: formFactorForRoute(r, options.formFactor),
          lcp_p75: null,
          cls_p75: null,
          inp_p75: null,
          source: 'none',
          collectionPeriod: null,
          scopeUrl: null,
          severity: 'unknown',
        })
        severityCounts.unknown++
      }
      return {
        scanId: ctx.scanId,
        routesAnalysed: routes.length,
        totalRoutesQueried: 0,
        hasOriginFallback: false,
        severityCounts,
        findings,
        // No field data → no gaps to detect. Empty buckets keep the wire
        // shape stable for downstream consumers.
        gapAnalysis: { goodLabPoorField: [], poorLabGoodField: [], aligned: [] },
      }
    }

    // Sequential — keeps us under the CrUX free-tier 150 QPM ceiling in
    // common cases. A future PR can add bounded parallelism via Promise
    // pool once we wire CrUX into compare/run.
    for (const route of routes) {
      const routeFormFactor = formFactorForRoute(route, options.formFactor)
      totalRoutesQueried++
      try {
        const result = await queryCrux(route.url, routeFormFactor, apiKey)
        if (result.source === 'origin')
          hasOriginFallback = true
        const severity = result.source === 'none'
          ? 'unknown'
          : worstSeverity(result)
        severityCounts[severity]++
        findings.push({
          url: route.url,
          formFactor: routeFormFactor,
          lcp_p75: result.lcp_p75,
          cls_p75: result.cls_p75,
          inp_p75: result.inp_p75,
          source: result.source,
          collectionPeriod: result.collectionPeriod,
          scopeUrl: result.scopeUrl,
          severity,
        })
      }
      catch (error) {
        const message = error instanceof Error
          ? error.message
          : String(error)
        ctx.logger?.warn?.(`crux pack: query failed for ${route.url}: ${message}`)
        findings.push({
          url: route.url,
          formFactor: routeFormFactor,
          lcp_p75: null,
          cls_p75: null,
          inp_p75: null,
          source: 'none',
          collectionPeriod: null,
          scopeUrl: null,
          severity: 'unknown',
        })
        severityCounts.unknown++
      }
    }

    const sources = new Map<string, PerformanceSource>()
    for (const route of routes) {
      const contract = ctx.getReconciled
        ? await ctx.getReconciled(route.url, route.device)
        : null
      if (contract?.provenance.performanceSource)
        sources.set(`${route.device}|${route.url}`, contract.provenance.performanceSource)
    }
    return {
      scanId: ctx.scanId,
      routesAnalysed: routes.length,
      totalRoutesQueried,
      hasOriginFallback,
      severityCounts,
      findings,
      // Always compute — `analyzeLabVsField` short-circuits when there's no
      // overlap, returning empty buckets. The caller can then decide whether
      // to surface "0 gaps detected" or hide the section entirely.
      gapAnalysis: analyzeLabVsField(routes, findings, sources),
    }
  }

  return {
    name: 'crux',
    description: 'Per-route p75 LCP/CLS/INP from the Chrome User Experience Report. Falls back to origin-level data when per-URL coverage is unavailable.',
    version: '2.0.0',
    // No auditor requirements — the pack queries CrUX directly during
    // reconcile and doesn't depend on any LH audit being present.
    auditors: [],
    reconciler: reconcile,
    reportSchema: CruxReportSchema,
    ui: { tab: 'CrUX', icon: 'globe' },
  }
}

/**
 * Default registered pack instance. Host wiring (CLI / server) can call
 * `createCruxPack({ apiKey })` to override the key from auditor config.
 */
export const cruxPack: Pack<CruxReport> = buildPack()

/**
 * Factory for hosts that want to pass an explicit API key / formFactor
 * (e.g. CLI reads `auditor.cruxApiKey` from the resolved config).
 */
export function createCruxPack(options: CruxPackOptions = {}): Pack<CruxReport> {
  return buildPack(options)
}
