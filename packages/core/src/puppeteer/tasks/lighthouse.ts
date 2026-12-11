import type { Result } from 'lighthouse'
import type { LighthouseReport, PuppeteerTask, UnlighthouseRouteReport } from '../../types'
import { existsSync, readFileSync } from 'node:fs'
import { mkdir, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { computeMedianRun } from 'lighthouse/core/lib/median-run.js'
import { ReportGenerator } from 'lighthouse/report/generator/report-generator.js'
import { map, pick, sumBy } from 'lodash-es'
import { normalize, relative } from 'pathe'
import { withQuery } from 'ufo'
import { useLogger } from '../../logger'
import { useUnlighthouse } from '../../unlighthouse'
import { base64ToBuffer, ReportArtifacts } from '../../util'
import { resolveRequestHeaders } from '../../util/requestHeaders'
import { setupPage } from '../util'
import { runRiplhAudit } from './riplh'

export function normaliseLighthouseResult(route: UnlighthouseRouteReport, result: Result): LighthouseReport {
  const { resolvedConfig, runtimeSettings } = useUnlighthouse()

  const measuredCategories = Object.values(result.categories)
    .filter(c => typeof c.score !== 'undefined') as { score: number }[]

  const columnFields = Object.values(resolvedConfig.client.columns)
    .flat()
    .filter(c => !!c.key)
    .map(c => c.key?.replace('report.', '')) as string[]

  const imageIssues = [
    result.audits['unsized-images'],
    result.audits['preload-lcp-image'],
    result.audits['offscreen-images'],
    result.audits['modern-image-formats'],
    result.audits['uses-optimized-images'],
    result.audits['efficient-animated-content'],
    result.audits['uses-responsive-images'],
  ]
    .map(d => (d?.details as any)?.items || [])
    .flat()
  const ariaIssues = Object.values(result.audits)
    // @ts-expect-error untyped
    .filter(a => a && a.id.startsWith('aria-') && a.details?.items?.length > 0)
    // @ts-expect-error untyped
    .map(a => a.details?.items)
    .flat()
  // @ts-expect-error untyped
  if (result.audits['screenshot-thumbnails']?.details?.items) {
    // need to convert the base64 screenshot-thumbnails into their file name
    // @ts-expect-error untyped
    for (const k in result.audits['screenshot-thumbnails'].details.items)
      // @ts-expect-error untyped
      result.audits['screenshot-thumbnails'].details.items[k].data = relative(runtimeSettings.generatedClientPath, join(route.artifactPath, ReportArtifacts.screenshotThumbnailsDir, `${k}.jpeg`))
  }
  // map the json report to what values we actually need
  return {
    // @ts-expect-error type override
    categories: map(result.categories, (c, k) => {
      return {
        key: k,
        id: k,
        ...pick(c, ['title', 'score']),
      }
    }),
    ...pick(result, [
      'fetchTime',
      'audits.redirects',
      // core web vitals
      'audits.layout-shifts',
      'audits.largest-contentful-paint-element',
      'audits.largest-contentful-paint',
      'audits.cumulative-layout-shift',
      'audits.first-contentful-paint',
      'audits.total-blocking-time',
      'audits.max-potential-fid',
      'audits.interactive',
      ...columnFields,
    ]),
    computed: {
      imageIssues: {
        details: {
          items: imageIssues,
        },
        displayValue: imageIssues.length,
        score: imageIssues.length > 0 ? 0 : 1,
      },
      ariaIssues: {
        details: {
          items: ariaIssues,
        },
        displayValue: ariaIssues.length,
        score: ariaIssues.length > 0 ? 0 : 1,
      },
    },
    score: Math.round(sumBy(measuredCategories, 'score') / measuredCategories.length * 100) / 100,
  }
}

/**
 * Render the `lighthouse.html` and `lighthouse.json` artifacts from a single lighthouse result.
 *
 * The worker process writes both artifacts once per sample run, leaving the last run on disk. When
 * sampling, the dashboard column renders the median run instead, so the detailed report and the
 * column drift apart. Regenerating both artifacts from the same chosen result keeps them in sync. (#376)
 */
export function generateReportArtifacts(report: Result): { html: string, json: string } {
  return {
    html: ReportGenerator.generateReport(report, 'html') as string,
    json: ReportGenerator.generateReport(report, 'json') as string,
  }
}

export const runLighthouseTask: PuppeteerTask = async (props) => {
  const logger = useLogger()
  const { resolvedConfig, runtimeSettings } = useUnlighthouse()
  const { page, data: routeReport } = props

  // if the report doesn't exist, we're going to run a new lighthouse process to generate it
  const reportJsonPath = join(routeReport.artifactPath, ReportArtifacts.reportJson)
  if (resolvedConfig.cache && existsSync(reportJsonPath)) {
    try {
      const report = JSON.parse(readFileSync(reportJsonPath, 'utf-8')) as Result
      routeReport.report = normaliseLighthouseResult(routeReport, report)
      return routeReport
    }
    catch (e) {
      logger.warn(`Failed to read cached lighthouse report for path "${routeReport.route.path}".`, e)
    }
  }

  // allow changing behavior of the page
  const clonedRouteReport = { ...routeReport }
  // just modify the url for the unlighthouse request
  if (resolvedConfig.defaultQueryParams)
    clonedRouteReport.route.url = withQuery(clonedRouteReport.route.url, resolvedConfig.defaultQueryParams)

  if (resolvedConfig.scanner.engine === 'riplh') {
    const samples: Result[] = []
    for (let i = 0; i < resolvedConfig.scanner.samples; i++) {
      try {
        const res = await runRiplhAudit(routeReport, page, clonedRouteReport.route.url, generateReportArtifacts)
        samples.push(res)
      }
      catch (e: any) {
        logger.error('Failed to run riplh for route', e)
        routeReport.tasks.runLighthouseTask = 'failed'
        return routeReport
      }
    }
    let report: Result = samples[0]
    if (!report) {
      logger.error(`Task \`runLighthouseTask\` (riplh) has failed to run for path "${routeReport.route.path}".`)
      routeReport.tasks.runLighthouseTask = 'failed'
      return routeReport
    }
    if (samples.length > 1) {
      try {
        report = computeMedianRun(samples)
      }
      catch (e) {
        logger.warn('Error when computing median score, possibly audit failed.', e)
      }
      const { html, json } = generateReportArtifacts(report)
      await writeFile(join(routeReport.artifactPath, ReportArtifacts.reportHtml), html)
      await writeFile(reportJsonPath, json)
    }
    routeReport.report = normaliseLighthouseResult(routeReport, report)
    return routeReport
  }

  await setupPage(page)

  const port = new URL(page.browser().wsEndpoint()).port

  // Normalize the artifact path to use forward slashes for cross-platform compatibility
  const routeReportForArgs = {
    route: { url: clonedRouteReport.route.url },
    artifactPath: normalize(clonedRouteReport.artifactPath),
  }

  const args = [
    `--cache=${JSON.stringify(resolvedConfig.cache)}`,
    `--routeReport=${JSON.stringify(routeReportForArgs)}`,
    // cookies reach the Lighthouse page through the cookie jar, see setupPage
    `--lighthouseOptions=${JSON.stringify({
      ...resolvedConfig.lighthouseOptions,
      extraHeaders: { ...resolveRequestHeaders(resolvedConfig), ...resolvedConfig.lighthouseOptions.extraHeaders },
    })}`,
    `--port=${port}`,
  ]

  const samples = []
  for (let i = 0; i < resolvedConfig.scanner.samples; i++) {
    try {
      // Spawn a worker process
      const { x } = await import('tinyexec')
      const res = await x(
        // handles stubbing
        runtimeSettings.lighthouseProcessPath.endsWith('.ts') ? 'jiti' : 'node',
        [runtimeSettings.lighthouseProcessPath, ...args],
        {
          timeout: 6 * 60 * 1000,
          nodeOptions: { stdio: ['pipe', 'inherit', 'inherit'] },
        },
      )
      if (res)
        samples.push(JSON.parse(readFileSync(reportJsonPath, 'utf-8')))
    }
    catch (e: any) {
      logger.error('Failed to run lighthouse for route', e)
      return routeReport
    }
  }

  let report: Result = samples[0]

  if (!report) {
    logger.error(`Task \`runLighthouseTask\` has failed to run for path "${routeReport.route.path}".`)
    routeReport.tasks.runLighthouseTask = 'failed'
    return routeReport
  }

  if (report.categories.performance && !report.categories.performance.score) {
    logger.warn(`Lighthouse failed to run performance audits for "${routeReport.route.path}", adding back to queue${report.runtimeError ? `: ${report.runtimeError.message}` : '.'}`)
    routeReport.tasks.runLighthouseTask = 'failed-retry'
    return routeReport
  }

  if (samples.length > 1) {
    try {
      report = computeMedianRun(samples)
    }
    catch (e) {
      logger.warn('Error when computing median score, possibly audit failed.', e)
    }
    // the on-disk artifacts reflect the last sample run, but we display `report` (the median run);
    // regenerate them from `report` so the detailed report matches the dashboard column. (#376)
    const { html, json } = generateReportArtifacts(report)
    await writeFile(join(routeReport.artifactPath, ReportArtifacts.reportHtml), html)
    await writeFile(reportJsonPath, json)
  }

  // we need to export all base64 data to improve the stability of the client
  // @ts-expect-error untyped
  if (report.audits?.['final-screenshot']?.details?.data)
    // @ts-expect-error untyped
    await writeFile(join(routeReport.artifactPath, ReportArtifacts.screenshot), base64ToBuffer(report.audits['final-screenshot'].details.data))

  if (report.fullPageScreenshot?.screenshot.data)
    await writeFile(join(routeReport.artifactPath, ReportArtifacts.fullScreenScreenshot), base64ToBuffer(report.fullPageScreenshot.screenshot.data))

  // extract the screenshot-thumbnails into separate files
  const screenshotThumbnails = report.audits?.['screenshot-thumbnails']?.details
  await mkdir(join(routeReport.artifactPath, ReportArtifacts.screenshotThumbnailsDir), { recursive: true })
  // @ts-expect-error untyped
  if (screenshotThumbnails?.items && screenshotThumbnails.type === 'filmstrip') {
    for (const key in screenshotThumbnails.items) {
      const thumbnail = screenshotThumbnails.items[key]
      await writeFile(join(routeReport.artifactPath, ReportArtifacts.screenshotThumbnailsDir, `${key}.jpeg`), base64ToBuffer(thumbnail.data))
    }
  }

  routeReport.report = normaliseLighthouseResult(routeReport, report)
  return routeReport
}
