import type { PerformanceSource } from '@unlighthouse/contracts/types/atoms'
import { categoryCoverageSummary, performanceSourceDetails, performanceSourceLabel } from '../../pack-presentation'

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isPerformanceSource(value: unknown): value is PerformanceSource {
  return isRecord(value) && typeof value._tag === 'string' && ['lab', 'field', 'unavailable'].includes(value._tag)
}

function isCoverage(value: unknown): value is { eligible: number, analysed: number, missing: number } {
  return isRecord(value)
    && typeof value.eligible === 'number'
    && typeof value.analysed === 'number'
    && typeof value.missing === 'number'
}

export function resolvePackCaveat(report: unknown): string | null {
  if (!isRecord(report))
    return null

  const parts: string[] = []
  const provenance = isRecord(report.provenance)
    ? report.provenance
    : null

  if (provenance?.executionLayer === 'static' || report.executionLayer === 'static')
    parts.push('Static audit without browser execution')
  else if (isRecord(provenance?.browserProvenance) && provenance.browserProvenance.budgetFallback === true)
    parts.push('Browser budget reached; static fallback used')

  const directSource = isPerformanceSource(report.performanceSource)
    ? report.performanceSource
    : isPerformanceSource(provenance?.performanceSource)
      ? provenance.performanceSource
      : null

  if (directSource) {
    if (directSource._tag === 'unavailable')
      parts.push(directSource.reason)
    else
      parts.push(performanceSourceDetails(directSource).slice(0, 2).join(' · '))
  }
  else if (Array.isArray(report.metrics) && report.metrics.length) {
    const activeSources = new Set<string>()
    const allSources = new Set<string>()
    let lowestCoverage: { eligible: number, analysed: number, missing: number } | null = null
    for (const m of report.metrics) {
      if (!isRecord(m))
        continue
      const src = typeof m.source === 'string'
        ? m.source
        : null
      if (src) {
        allSources.add(src)
        if (src !== 'unavailable')
          activeSources.add(src)
      }
      if (isCoverage(m.coverage) && m.coverage.missing > 0 && m.coverage.analysed > 0) {
        if (!lowestCoverage || m.coverage.analysed < lowestCoverage.analysed)
          lowestCoverage = m.coverage
      }
    }
    const metricSources = activeSources.size > 0
      ? activeSources
      : allSources
    if (metricSources.size === 1) {
      const only = [...metricSources][0]!
      if (only !== 'lab' || lowestCoverage)
        parts.push(performanceSourceLabel(only))
    }
    else if (metricSources.size > 1) {
      parts.push('Mixed measurement sources across metrics')
    }
    if (lowestCoverage)
      parts.push(`Measurements available for ${lowestCoverage.analysed} of ${lowestCoverage.eligible} entries`)
  }
  else if (isCoverage(report.coverage) && report.coverage.missing > 0 && !Array.isArray(report.findings)) {
    const cov = categoryCoverageSummary(report.coverage, 1)
    parts.push(cov.missing
      ? `${cov.scope} · ${cov.missing}`
      : cov.scope)
  }

  return parts.length
    ? parts.join(' · ')
    : null
}
