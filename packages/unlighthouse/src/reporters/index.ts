import type { ResolvedUserConfig, UnlighthouseRouteReport } from '../index.ts'
import type { ReporterConfig, ReportJsonExpanded, ReportJsonSimple } from './types'
import { writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { reportAgentSummary } from './agentSummary'
import { reportCSVExpanded } from './csvExpanded'
import { reportCSVSimple } from './csvSimple'
import { reportJsonExpanded } from './jsonExpanded'
import { reportJsonSimple } from './jsonSimple'
import { reportNdjson } from './ndjson'
import { hasLighthouseReport } from './types'

export function generateReportPayload(reporter: 'lighthouseServer', reports: UnlighthouseRouteReport[], config?: ReporterConfig, loadLighthouseResult?: (report: UnlighthouseRouteReport) => Promise<unknown>): Promise<void>
export function generateReportPayload(reporter: 'jsonExpanded', reports: UnlighthouseRouteReport[]): ReportJsonExpanded
export function generateReportPayload(reporter: 'jsonSimple' | 'json', reports: UnlighthouseRouteReport[]): ReportJsonSimple
export function generateReportPayload(reporter: 'csvSimple' | 'csv', reports: UnlighthouseRouteReport[]): string
export function generateReportPayload(reporter: 'csvExpanded', reports: UnlighthouseRouteReport[], config?: ReporterConfig): string
export function generateReportPayload(reporter: 'ndjson' | 'agentSummary', reports: UnlighthouseRouteReport[]): string
export function generateReportPayload(reporter: string, reports: UnlighthouseRouteReport[], config?: ReporterConfig, loadLighthouseResult?: (report: UnlighthouseRouteReport) => Promise<unknown>): Promise<void> | ReportJsonExpanded | ReportJsonSimple | string
export function generateReportPayload(
  reporter: string,
  _reports: UnlighthouseRouteReport[],
  config?: ReporterConfig,
  loadLighthouseResult?: (report: UnlighthouseRouteReport) => Promise<unknown>,
): Promise<void> | ReportJsonExpanded | ReportJsonSimple | string {
  const reports = _reports
    // D-029: matrix scans emit two rows per path; secondary sort by device
    // keeps `desktop` ahead of `mobile` for the same path so the CSV / JSON
    // ordering is deterministic across runs.
    .sort((a, b) => a.route.path.localeCompare(b.route.path) || (a.device ?? '').localeCompare(b.device ?? ''))
    .filter(hasLighthouseReport)

  if (reporter.startsWith('json')) {
    if (reporter === 'jsonSimple' || reporter === 'json')
      return reportJsonSimple(reports)
    if (reporter === 'jsonExpanded')
      return reportJsonExpanded(reports)
  }
  if (reporter.startsWith('csv')) {
    if (reporter === 'csvSimple' || reporter === 'csv')
      return reportCSVSimple(reports)
    if (reporter === 'csvExpanded')
      return reportCSVExpanded(reports, config ?? {})
  }
  if (reporter === 'ndjson')
    return reportNdjson(reports)
  if (reporter === 'agentSummary')
    return reportAgentSummary(reports)
  if (reporter === 'lighthouseServer') {
    // Lazy: @lhci/utils is an optional peer; only load when this reporter is chosen.
    return import('./lighthouseServer').then(m => m.reportLighthouseServer(reports, config ?? {}, loadLighthouseResult))
  }

  throw new Error(`Unsupported reporter: ${reporter}.`)
}

export async function outputReport(reporter: string, config: Partial<ResolvedUserConfig>, payload: unknown) {
  if (!config.outputPath)
    throw new Error('Cannot output report without an outputPath.')

  if (reporter.startsWith('json')) {
    const path = join(config.outputPath, 'ci-result.json')
    await writeFile(path, `${JSON.stringify(payload, null, 2)}\n`)
    return path
  }
  if (reporter.startsWith('csv')) {
    if (typeof payload !== 'string')
      throw new TypeError(`CSV reporter "${reporter}" returned a non-string payload.`)
    const path = join(config.outputPath, 'ci-result.csv')
    await writeFile(path, payload)
    return path
  }
  if (reporter === 'ndjson' || reporter === 'agentSummary') {
    if (typeof payload !== 'string')
      throw new TypeError(`Reporter "${reporter}" returned a non-string payload.`)
    const path = join(config.outputPath, reporter === 'ndjson'
      ? 'ci-result.ndjson'
      : 'ci-result.md')
    await writeFile(path, payload)
    return path
  }
  throw new Error(`Unsupported reporter: ${reporter}.`)
}
