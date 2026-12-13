import type { PackRun } from '@unlighthouse/contracts/packs'
import type { Device } from '@unlighthouse/contracts/types/atoms'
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
