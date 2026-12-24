import type { TopIssueItem } from '@unlighthouse/contracts/commands'
import type { PackRun } from '@unlighthouse/contracts/packs'
import type { Category, Device } from '@unlighthouse/contracts/types/atoms'
import {
  A11yReportSchema,
  AgenticBrowsingReportSchema,
  BestPracticesReportSchema,
  BundleReportSchema,
  CruxReportSchema,
  CwvReportSchema,
  ImagesReportSchema,
  InsightsReportSchema,
  OverviewReportSchema,
  SeoReportSchema,
} from '@unlighthouse/contracts/packs'

export type PackSummaryStatus = 'issues' | 'clean' | 'no-data'

export interface PackSummaryItem {
  name: string
  status: PackSummaryStatus
  issueCount: number
  criticalCount: number
}

export interface SelectPackRunOptions {
  device?: Device
  scanDevice?: Device
  scanDevices?: readonly Device[]
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function latestForVersion(candidates: readonly PackRun[], packVersion: string): PackRun | null {
  if (candidates.length === 0)
    return null
  const exact = candidates.filter(r => r.packVersion === packVersion)
  const pool = exact.length > 0
    ? exact
    : [...candidates]
  pool.sort((a, b) => b.completedAt.localeCompare(a.completedAt))
  return pool[0] ?? null
}

/** Pick the best cached PackRun for one pack without invoking reconcilers. */
export function selectPackRun(
  runs: readonly PackRun[],
  packName: string,
  packVersion: string,
  options: SelectPackRunOptions = {},
): PackRun | null {
  if (options.device) {
    const exact = runs.filter(r => r.packName === `${packName}@${options.device}`)
    if (exact.length > 0)
      return latestForVersion(exact, packVersion)

    // finalizeScan caches single-device scans under the bare pack name.
    const isSingleMatchingDevice = (
      !options.scanDevices
      || (options.scanDevices.length <= 1 && (options.scanDevices[0] ?? options.scanDevice) === options.device)
    ) && options.scanDevice === options.device
    if (isSingleMatchingDevice) {
      const bare = runs.filter(r => r.packName === packName)
      if (bare.length > 0)
        return latestForVersion(bare, packVersion)
    }
    return null
  }

  const bare = runs.filter(r => r.packName === packName)
  if (bare.length > 0)
    return latestForVersion(bare, packVersion)

  if (options.scanDevice) {
    const primary = runs.filter(r => r.packName === `${packName}@${options.scanDevice}`)
    if (primary.length > 0)
      return latestForVersion(primary, packVersion)
  }

  const anyDevice = runs.filter(r => r.packName.startsWith(`${packName}@`))
  return latestForVersion(anyDevice, packVersion)
}

/** True when a cached `cwv` report recorded only `'unavailable'` static sources. */
export function isCwvStaticUnavailable(report: unknown): boolean {
  const parsed = CwvReportSchema.safeParse(report)
  if (!parsed.success)
    return false
  return parsed.data.metrics.length > 0
    && parsed.data.metrics.every(m => m.source === 'unavailable')
}

function noData(name: string): PackSummaryItem {
  return {
    name,
    status: 'no-data',
    issueCount: 0,
    criticalCount: 0,
  }
}

function fromCounts(name: string, issueCount: number, criticalCount: number): PackSummaryItem {
  return {
    name,
    status: issueCount > 0
      ? 'issues'
      : 'clean',
    issueCount,
    criticalCount,
  }
}

/** Derive compact status and issue counts from a single cached pack report. */
export function summarizePackReport(
  packName: string,
  report: unknown,
  context: { cwvUnavailable?: boolean } = {},
): PackSummaryItem {
  if (!isRecord(report))
    return noData(packName)

  switch (packName) {
    case 'overview': {
      const parsed = OverviewReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesScanned === 0)
        return noData(packName)
      const { needsWork, poor } = parsed.data.distribution
      return fromCounts(packName, needsWork + poor, poor)
    }

    case 'cwv': {
      const parsed = CwvReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0 || parsed.data.metrics.length === 0)
        return noData(packName)
      const { metrics, topFixes } = parsed.data
      const allUnavailable = metrics.every(m => m.source === 'unavailable')
      const poorMetrics = metrics.filter(m => m.verdict === 'poor' || m.distribution.poor > 0).length
      if (topFixes.length > 0)
        return fromCounts(packName, topFixes.length, poorMetrics)
      if (allUnavailable)
        return noData(packName)
      return fromCounts(packName, poorMetrics, poorMetrics)
    }

    case 'crux': {
      const parsed = CruxReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0 || parsed.data.findings.length === 0)
        return noData(packName)
      const withData = parsed.data.findings.filter(f => f.source !== 'none')
      if (withData.length === 0)
        return noData(packName)
      const criticalCount = withData.filter(f => f.severity === 'poor').length
      const issueCount = withData.filter(f => f.severity === 'poor' || f.severity === 'needsImprovement').length
      return fromCounts(packName, issueCount, criticalCount)
    }

    case 'images': {
      const parsed = ImagesReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0)
        return noData(packName)
      return fromCounts(packName, parsed.data.findings.length, parsed.data.severityCounts.critical)
    }

    case 'a11y-quick-wins': {
      const parsed = A11yReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0)
        return noData(packName)
      return fromCounts(packName, parsed.data.findings.length, parsed.data.severityCounts.critical)
    }

    case 'seo-basics': {
      const parsed = SeoReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0)
        return noData(packName)
      return fromCounts(packName, parsed.data.findings.length, parsed.data.severityCounts.critical)
    }

    case 'best-practices': {
      const parsed = BestPracticesReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0)
        return noData(packName)
      return fromCounts(packName, parsed.data.findings.length, parsed.data.severityCounts.critical)
    }

    case 'js-bundle': {
      const parsed = BundleReportSchema.safeParse(report)
      if (!parsed.success)
        return noData(packName)
      if (parsed.data.findings.length > 0)
        return fromCounts(packName, parsed.data.findings.length, parsed.data.severityCounts.critical)
      if (parsed.data.routesAnalysed === 0 || context.cwvUnavailable)
        return noData(packName)
      return fromCounts(packName, 0, 0)
    }

    case 'insights': {
      const parsed = InsightsReportSchema.safeParse(report)
      if (!parsed.success)
        return noData(packName)
      if (parsed.data.insights.length > 0) {
        const criticalCount = parsed.data.insights.filter(insight =>
          (insight.maxSingleRouteSavings.LCP ?? 0) >= 500
          || (insight.maxSingleRouteSavings.FCP ?? 0) >= 500
          || (insight.maxSingleRouteSavings.INP ?? 0) >= 500
          || (insight.maxSingleRouteSavings.TBT ?? 0) >= 500
          || (insight.maxSingleRouteSavings.CLS ?? 0) >= 0.25,
        ).length
        return fromCounts(packName, parsed.data.insights.length, criticalCount)
      }
      if (parsed.data.routesAnalysed === 0 || context.cwvUnavailable)
        return noData(packName)
      return fromCounts(packName, 0, 0)
    }

    case 'agentic-browsing': {
      const parsed = AgenticBrowsingReportSchema.safeParse(report)
      if (!parsed.success || parsed.data.routesAnalysed === 0)
        return noData(packName)
      const r = parsed.data
      const hasLlmsCheck = r.hasLlmsTxt
        || (r.llmsTxt != null && r.llmsTxt.status !== 'unknown')
        || r.findings.some(f => f.auditId === 'llms-txt' && f.routeCount > 0)
      const hasWebmcpCheck = r.webmcp.supported != null
        || r.webmcp.routesWithTools > 0
        || r.webmcp.formCoverage != null
        || r.webmcp.schemaValid != null
        || r.findings.some(f => f.auditId.startsWith('webmcp-') && f.routeCount > 0)
      const hasAgenticChecks = hasLlmsCheck
        || hasWebmcpCheck
        || r.agentA11yTree.routeCount > 0
        || (r.totalChecks ?? 0) > 0
        || r.avgScore != null
      if (!hasAgenticChecks)
        return noData(packName)
      const criticalCount = r.findings.filter(f => f.severity === 'fail').length
      const warnCount = r.findings.filter(f => f.severity === 'warn').length
      return fromCounts(packName, criticalCount + warnCount, criticalCount)
    }

    default: {
      if (typeof report.routesAnalysed === 'number' && report.routesAnalysed === 0)
        return noData(packName)
      if (Array.isArray(report.findings)) {
        const criticalFromCounts = isRecord(report.severityCounts) && typeof report.severityCounts.critical === 'number'
          ? report.severityCounts.critical
          : null
        const criticalCount = criticalFromCounts
          ?? report.findings.filter(f => isRecord(f) && (f.severity === 'critical' || f.severity === 'fail')).length
        return fromCounts(packName, report.findings.length, criticalCount)
      }
      if (Array.isArray(report.insights))
        return fromCounts(packName, report.insights.length, 0)
      return fromCounts(packName, 0, 0)
    }
  }
}

const SEVERITY_RANK: Record<TopIssueItem['severity'], number> = {
  critical: 0,
  serious: 1,
  moderate: 2,
  minor: 3,
}

const INSIGHT_METRICS = ['LCP', 'FCP', 'TBT', 'INP', 'CLS'] as const

/** Scale unitless CLS to ms-equivalent (0.25 CLS == 500ms critical bar) for ranking. */
function normalizedImpact(metric: string | undefined, value: number | undefined): number {
  if (typeof value !== 'number' || !Number.isFinite(value) || value <= 0)
    return 0
  return metric === 'cls'
    ? value * 2000
    : value
}

function compareTopIssues(a: TopIssueItem, b: TopIssueItem): number {
  const bySev = SEVERITY_RANK[a.severity] - SEVERITY_RANK[b.severity]
  if (bySev !== 0)
    return bySev
  const byRoutes = b.routeCount - a.routeCount
  if (byRoutes !== 0)
    return byRoutes
  const byImpact = normalizedImpact(b.metric, b.impactMs) - normalizedImpact(a.metric, a.impactMs)
  if (byImpact !== 0)
    return byImpact
  if (a.pack !== b.pack) {
    if (a.pack === 'cwv')
      return -1
    if (b.pack === 'cwv')
      return 1
  }
  return a.title.localeCompare(b.title) || a.id.localeCompare(b.id)
}

function shortAssetName(raw: string): string {
  try {
    const parsed = new URL(raw)
    const segment = parsed.pathname.split('/').filter(Boolean).pop()
    return segment || parsed.host || raw
  }
  catch {
    return raw
  }
}

function normalizeFindingSeverity(value: unknown): TopIssueItem['severity'] {
  if (value === 'critical' || value === 'fail')
    return 'critical'
  if (value === 'serious')
    return 'serious'
  if (value === 'moderate' || value === 'warn')
    return 'moderate'
  return 'minor'
}

function extractAuditFindingPack(
  pack: string,
  category: Category,
  findings: ReadonlyArray<{ auditId: string, title: string, severity: TopIssueItem['severity'], routeCount: number, routes: string[] }>,
): TopIssueItem[] {
  return findings.map(f => ({
    pack,
    category,
    id: f.auditId,
    title: f.title,
    severity: f.severity,
    routeCount: f.routeCount,
    routes: f.routes.slice(0, 5),
  }))
}

function extractIssuesForPack(packName: string, report: unknown): TopIssueItem[] {
  if (!isRecord(report))
    return []

  switch (packName) {
    case 'cwv': {
      const parsed = CwvReportSchema.safeParse(report)
      if (!parsed.success)
        return []
      return parsed.data.topFixes.map(fix => ({
        pack: 'cwv',
        category: 'performance',
        id: fix.insight,
        title: fix.title || fix.insight,
        severity: (fix.metric === 'cls'
          ? fix.maxImpactMs >= 0.25
          : fix.maxImpactMs >= 500)
          ? 'critical'
          : 'serious',
        routeCount: fix.routeCount,
        routes: fix.routes.slice(0, 5),
        metric: fix.metric,
        impactMs: fix.maxImpactMs,
      }))
    }

    case 'insights': {
      const parsed = InsightsReportSchema.safeParse(report)
      if (!parsed.success)
        return []
      return parsed.data.insights.map((insight) => {
        let topMetric: (typeof INSIGHT_METRICS)[number] | undefined
        let topValue = 0
        let topScore = 0
        for (const metric of INSIGHT_METRICS) {
          const val = insight.maxSingleRouteSavings[metric]
          const score = normalizedImpact(metric.toLowerCase(), val)
          if (typeof val === 'number' && score > topScore) {
            topValue = val
            topScore = score
            topMetric = metric
          }
        }
        const routes = (topMetric
          ? insight.worstRoutesByMetric[topMetric]?.map(r => r.url)
          : Object.values(insight.worstRoutesByMetric).flatMap(list => (list ?? []).map(r => r.url))) ?? []
        const isCritical = topMetric === 'CLS'
          ? topValue >= 0.25
          : topValue >= 500
        return {
          pack: 'insights',
          category: 'performance',
          id: insight.id,
          title: insight.title ?? insight.id,
          severity: isCritical
            ? 'critical'
            : topValue > 0
              ? 'serious'
              : 'moderate',
          routeCount: insight.routeCount,
          routes: [
            ...new Set(routes),
          ].slice(0, 5),
          ...(topMetric && topValue > 0
            ? {
                metric: topMetric.toLowerCase(),
                impactMs: topValue,
              }
            : {}),
        }
      })
    }

    case 'a11y-quick-wins': {
      const parsed = A11yReportSchema.safeParse(report)
      return parsed.success
        ? extractAuditFindingPack('a11y-quick-wins', 'accessibility', parsed.data.findings)
        : []
    }

    case 'seo-basics': {
      const parsed = SeoReportSchema.safeParse(report)
      return parsed.success
        ? extractAuditFindingPack('seo-basics', 'seo', parsed.data.findings)
        : []
    }

    case 'best-practices': {
      const parsed = BestPracticesReportSchema.safeParse(report)
      return parsed.success
        ? extractAuditFindingPack('best-practices', 'best-practices', parsed.data.findings)
        : []
    }

    case 'agentic-browsing': {
      const parsed = AgenticBrowsingReportSchema.safeParse(report)
      if (!parsed.success)
        return []
      return parsed.data.findings
        .filter(f => f.severity !== 'pass')
        .map(f => ({
          pack: 'agentic-browsing',
          category: 'agentic-browsing',
          id: f.auditId,
          title: f.title ?? f.auditId,
          severity: f.severity === 'fail'
            ? 'critical'
            : 'moderate',
          routeCount: Math.max(f.failingRoutes.length, f.routeCount - f.passingRouteCount, 1),
          routes: f.failingRoutes.slice(0, 5),
        }))
    }

    case 'images': {
      const parsed = ImagesReportSchema.safeParse(report)
      if (!parsed.success)
        return []
      return parsed.data.findings.map(f => ({
        pack: 'images',
        category: 'performance',
        id: `${f.kind}:${f.imageUrl}`,
        title: f.reason
          ? `${f.reason} (${shortAssetName(f.imageUrl)})`
          : shortAssetName(f.imageUrl),
        severity: f.severity,
        routeCount: f.routeCount,
        routes: f.routes.slice(0, 5),
        ...(f.lcpImpactMs != null && f.lcpImpactMs > 0
          ? { metric: 'lcp', impactMs: f.lcpImpactMs }
          : {}),
      }))
    }

    case 'js-bundle': {
      const parsed = BundleReportSchema.safeParse(report)
      if (!parsed.success)
        return []
      return parsed.data.findings.map(f => ({
        pack: 'js-bundle',
        category: 'performance',
        id: `${f.kind}:${f.resource}`,
        title: `${shortAssetName(f.resource)}: ${f.fixHint}`,
        severity: f.severity,
        routeCount: f.routeCount,
        routes: f.routes.slice(0, 5),
        ...(f.wastedMs != null && f.wastedMs > 0
          ? { metric: 'fcp', impactMs: f.wastedMs }
          : {}),
      }))
    }

    case 'overview':
    case 'crux':
      return []

    default: {
      if (!Array.isArray(report.findings))
        return []
      const items: TopIssueItem[] = []
      for (const f of report.findings) {
        if (!isRecord(f) || typeof f.title !== 'string')
          continue
        const routes = Array.isArray(f.routes)
          ? f.routes.filter((r): r is string => typeof r === 'string').slice(0, 5)
          : []
        const routeCount = typeof f.routeCount === 'number' && Number.isFinite(f.routeCount) && f.routeCount >= 0
          ? Math.trunc(f.routeCount)
          : routes.length
        items.push({
          pack: packName,
          id: typeof f.auditId === 'string'
            ? f.auditId
            : f.title,
          title: f.title,
          severity: normalizeFindingSeverity(f.severity),
          routeCount,
          routes,
        })
      }
      return items
    }
  }
}

/** Collect and rank top issues across all cached check reports for one scan. */
export function extractTopIssuesFromReports(
  reports: ReadonlyMap<string, unknown>,
  limit = 6,
): TopIssueItem[] {
  const byKey = new Map<string, TopIssueItem>()
  for (const [packName, report] of reports) {
    for (const item of extractIssuesForPack(packName, report)) {
      const dedupeKey = item.pack === 'cwv' || item.pack === 'insights'
        ? `perf:${item.id}`
        : `${item.pack}:${item.id}`
      const existing = byKey.get(dedupeKey)
      if (!existing || compareTopIssues(item, existing) < 0)
        byKey.set(dedupeKey, item)
    }
  }

  return Array.from(byKey.values())
    .sort(compareTopIssues)
    .slice(0, limit)
}

// Checks whose findings are not rules. `cwv` keeps only its top three fixes and
// repeats `insights`. `images` and `js-bundle` key findings by file URL, and a
// hashed file name changes on every deploy, so each deploy would read as every
// issue fixed and every issue new.
const NOT_RULE_CHECKS: ReadonlySet<string> = new Set([
  'overview',
  'cwv',
  'crux',
  'images',
  'js-bundle',
])
const LIGHTHOUSE_CHECKS = new Set([
  'a11y-quick-wins',
  'seo-basics',
  'best-practices',
  'agentic-browsing',
  'insights',
])

/** Whether a check reports failed rules, so callers can skip loading the others. */
export function countsRules(packName: string): boolean {
  return !NOT_RULE_CHECKS.has(packName)
}

export interface VersionedReport {
  packVersion: string
  report: unknown
}

/** One key per failed rule in a report. */
function failedRules(packName: string, report: unknown): string[] {
  return extractIssuesForPack(packName, report).map(issue => LIGHTHOUSE_CHECKS.has(packName)
    // Lighthouse files one audit under several categories. It is one thing to fix.
    ? `audit:${issue.id}`
    : `${packName}:${issue.id}`)
}

function rulesIn(reports: ReadonlyMap<string, VersionedReport>, packNames: Iterable<string>): Set<string> {
  return new Set([...packNames].flatMap(name => failedRules(name, reports.get(name)?.report)))
}

/** A report that measured nothing found no rules, which is not the same as passing. */
function measured(reports: ReadonlyMap<string, VersionedReport> | null, packName: string): boolean {
  return summarizePackReport(packName, reports?.get(packName)?.report ?? null).status !== 'no-data'
}

/** Count failed rules, and what changed since a base scan. */
export function countIssues(
  current: ReadonlyMap<string, VersionedReport>,
  base: ReadonlyMap<string, VersionedReport> | null,
): { issues: number | null, added: number | null, fixed: number | null } {
  const checks = [
    ...current.keys(),
  ].filter(name => countsRules(name) && measured(current, name))
  if (!checks.length)
    return { issues: null, added: null, fixed: null }
  const issues = rulesIn(current, checks).size
  // A new version of a check can find different rules on the same page.
  const shared = checks.filter(name => base?.get(name)?.packVersion === current.get(name)!.packVersion && measured(base, name))
  if (!base || !shared.length)
    return { issues, added: null, fixed: null }
  const now = rulesIn(current, shared)
  const before = rulesIn(base, shared)
  return {
    issues,
    added: [...now].filter(rule => !before.has(rule)).length,
    fixed: [...before].filter(rule => !now.has(rule)).length,
  }
}
