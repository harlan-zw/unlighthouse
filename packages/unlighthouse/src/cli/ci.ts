import type { ResolvedUserConfig } from '@unlighthouse/contracts'
import type { ScanRoute } from '@unlighthouse/contracts/types/atoms'
import type { LighthouseReportCategory } from '../index.ts'
import type { CiOptions, UnlighthouseRouteReport } from './types'
import { setMaxListeners } from 'node:events'
import { writeFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import { readGitMeta } from '@unlighthouse/core'
import { compareScans, formatComparisonMarkdown, getComparisonSummary } from '@unlighthouse/core/comparison'
import { decompressLhr, loadRouteContract } from '@unlighthouse/core/report'
import { createConsola } from 'consola'
import { createUnlighthouseHost } from '../index.ts'
import { generateReportPayload, outputReport } from '../reporters'
import { selectExpandedMetrics } from '../reporters/jsonExpanded'
import { runAssertions } from './assertions'
import { createCiBaseCli } from './cac-base'
import { parseDevices, pickCiOptions, resolveCiReporter, validateHost, validateOptions } from './util'

const REPORT_READ_CONCURRENCY = 8

export interface CiEntryOptions {
  /** Full process-style argv, including node and script entries. */
  argv?: string[]
  /** Environment captured at the executable boundary. */
  env?: NodeJS.ProcessEnv
}

/** Build the CI parser without parsing arguments or starting a scan. */
export function createCiCli() {
  return createCiBaseCli()
    .option('--budget <budget>', 'Minimum score (1-100) required for each page to pass.')
    .option('--build-static', 'Build a static offline dashboard report.')
    .option('--reporter <reporter>', 'Report format: csvExpanded, csv, json, jsonExpanded, or false to disable.')
    .option('--lhci-host <host>', 'Lighthouse CI server URL.')
    .option('--lhci-build-token <token>', 'Lighthouse CI server build token.')
    .option('--no-assert', 'Disable CI assertions. Enabled by default in CI mode.')
    .option('--compare [target]', 'Compare against a prior scan: latest (default), <scanId>, or <branch>. Exits non-zero on regression.')
    .option('--compare-output <path>', 'Write the --compare Markdown summary to this file path.')
}

function reportRouteFor(row: { path: string, url: string }): UnlighthouseRouteReport['route'] {
  return {
    id: row.path,
    path: row.path,
    url: row.url,
    $url: new URL(row.url),
    definition: {
      name: row.path,
      path: row.path,
    },
  }
}

function resolveCiBuild({ ci, root }: ResolvedUserConfig, env: NodeJS.ProcessEnv) {
  const build = ci?.build
  const git = readGitMeta(root)
  return {
    branch: build?.branch || env.GITHUB_HEAD_REF || env.GITHUB_REF_NAME || env.CI_COMMIT_REF_NAME || git.branch || undefined,
    hash: build?.commit || env.GITHUB_SHA || env.CI_COMMIT_SHA || git.commit || undefined,
    message: build?.commitMessage || git.message || undefined,
  }
}

/** Run CI and return the desired process exit code. Importing this module is inert. */
export async function runCi(entry: CiEntryOptions = {}): Promise<number> {
  const env = entry.env ?? process.env
  // cac exposes parsed options as `any`; constrain that upstream boundary once
  // so the runner stays on the owned CiOptions contract.
  const options = createCiCli().parse(entry.argv ?? process.argv).options as CiOptions
  if (options.help || options.version)
    return 0

  const start = new Date()
  setMaxListeners(0)

  const logger = createConsola().withTag('unlighthouse')
  if (options.debug)
    logger.level = 4

  const unlighthouse = await createUnlighthouseHost({
    userConfig: {
      ...pickCiOptions(options, env),
    },
    behavior: { ws: null, label: 'ci' },
    env,
    onResolvedConfig: config => validateHost(config, logger),
  })

  try {
    validateOptions(unlighthouse.resolvedConfig)

    // D-029: forward parsed `--device` matrix into the run overrides so CI
    // runs can exercise mobile + desktop under a single scan id.
    const deviceOverride = parseDevices(options)
    // Await the session's completion contract directly. A pending hook promise
    // does not keep Node alive, so a failed scan could previously let the CI
    // process exit 0 without producing its report.
    const session = await unlighthouse.start({
      ...(deviceOverride?.length
        ? { device: deviceOverride }
        : {}),
      ciBuild: resolveCiBuild(unlighthouse.resolvedConfig, env),
    })
    const { scanId } = session
    const { summary } = await session.done
    const completedCount = summary.completed
    const seconds = Math.round((Date.now() - start.getTime()) / 1000)

    // A CI run with no usable route results cannot satisfy budgets or produce a
    // meaningful report. Treat it as a failed run instead of writing an empty
    // artifact and exiting successfully (which masks crawler/auditor failures).
    if (completedCount === 0) {
      logger.error(`Unlighthouse finished with no successful routes (${summary.failed} failed) after ${seconds}s.`)
      return 1
    }

    const auditFailed = summary.failed > 0
    if (auditFailed)
      logger.error(`Some audits failed for ${unlighthouse.resolvedConfig.site}. ${completedCount} succeeded and ${summary.failed} failed in ${seconds}s.`)
    else
      logger.success(`Unlighthouse has finished scanning ${unlighthouse.resolvedConfig.site}: ${completedCount} routes in ${seconds}s.`)

    const reporter = resolveCiReporter(options.reporter, unlighthouse.resolvedConfig.ci?.reporter)
    const configuredBudget = unlighthouse.resolvedConfig.ci?.budget
    let budgetFailed = false
    if (reporter || configuredBudget !== undefined) {
      const { items } = await unlighthouse.handlerCtx.storage.routes.listForScan(scanId, { pageSize: 10_000 })
      // D-029: when `--device` narrows the run to a subset, also narrow the
      // export so consumers only see the rows they asked for. Matrix scans
      // (no narrowing, or narrowing to multiple devices) export every (url,
      // device) row — one CSV/JSON row each.
      const exportDeviceFilter = deviceOverride && deviceOverride.length > 0
        ? new Set(deviceOverride)
        : null
      const filtered = exportDeviceFilter
        ? items.filter(r => exportDeviceFilter.has(r.device))
        : items
      const hydrate = async (r: ScanRoute) => {
        const contract = await loadRouteContract(unlighthouse.handlerCtx.storage.blobs, r)
        if (!contract)
          return null
        for (const [category, result] of Object.entries(contract.categories)) {
          const budget = typeof configuredBudget === 'number'
            ? configuredBudget
            : configuredBudget?.[category as keyof typeof configuredBudget]
          if (typeof result.score !== 'number' || !Number.isFinite(result.score)
            || typeof budget !== 'number' || !Number.isFinite(budget)) {
            continue
          }
          // 0.57 * 100 is 56.99999999999999, which would fail a budget of 57.
          const score = Math.round(result.score * 10_000) / 100
          if (score < budget) {
            budgetFailed = true
            logger.error(`${r.path} scored ${score} for ${category}. Required score: ${budget}.`)
          }
        }
        if (!reporter)
          return null
        const categoriesArr: LighthouseReportCategory[] = Object.entries(contract.categories).map(([key, c]) => ({
          key,
          id: key,
          title: ({
            'performance': 'Performance',
            'accessibility': 'Accessibility',
            'best-practices': 'Best Practices',
            'seo': 'SEO',
          } as Record<string, string>)[key] ?? key,
          score: c.score ?? null,
          categoryScoreDisplayMode: c.categoryScoreDisplayMode ?? 'gauge',
        }))
        const gaugeCategories = categoriesArr.filter(c => c.categoryScoreDisplayMode !== 'fraction')
        const scoreAverage = gaugeCategories.length
          ? gaugeCategories.reduce((s, c) => s + (c.score ?? 0), 0) / gaugeCategories.length
          : 0
        const emptyComputedAudit = {
          score: 0,
          displayValue: '',
          details: { items: [] },
        }
        const report: UnlighthouseRouteReport = {
          route: reportRouteFor(r),
          // D-029: each storage row is one (url, device) audit. Propagate the
          // device through to the reporters so multi-device matrix scans emit
          // distinct rows per form-factor instead of collapsing.
          device: r.device,
          report: {
            score: scoreAverage,
            categories: categoriesArr,
            audits: reporter === 'jsonExpanded'
              ? selectExpandedMetrics(contract.audits)
              : contract.audits,
            computed: {
              imageIssues: emptyComputedAudit,
              ariaIssues: emptyComputedAudit,
            },
          },
          tasks: {
            inspectHtmlTask: 'completed',
            runLighthouseTask: 'completed',
          },
          artifactPath: '',
          artifactUrl: '',
          reportId: r.path,
        }
        return report
      }
      // Bound the number of full report blobs in memory while parsing large scans.
      const reports: UnlighthouseRouteReport[] = []
      for (let start = 0; start < filtered.length; start += REPORT_READ_CONCURRENCY) {
        const batch = filtered.slice(start, start + REPORT_READ_CONCURRENCY)
        const hydrated = await Promise.all(batch.map(hydrate))
        for (const report of hydrated) {
          if (report)
            reports.push(report)
        }
      }
      if (reporter) {
        const lhrBlobKeys = new Map(filtered.map(row => [`${row.device}:${row.url}`, row.lhrBlobKey]))
        // Lighthouse server upload is a raw-LHR export, rather than a reconciled report export.
        const reporterConfig = reporter === 'csvExpanded'
          ? {
              ...unlighthouse.resolvedConfig.ci?.reporterConfig,
              columns: unlighthouse.resolvedConfig.ci?.reporterConfig?.columns ?? unlighthouse.resolvedConfig.client?.columns,
            }
          : unlighthouse.resolvedConfig.ci?.reporterConfig
        const payload = await generateReportPayload(reporter, reports, reporterConfig, async (report) => {
          const key = lhrBlobKeys.get(`${report.device}:${report.route.url}`)
          const blob = key
            ? await unlighthouse.handlerCtx.storage.blobs.get(key)
            : null
          if (!blob)
            throw new Error(`Missing Lighthouse report for ${report.route.url}.`)
          return decompressLhr(blob)
        })
        if (reporter !== 'lighthouseServer') {
          const path = await outputReport(reporter, unlighthouse.resolvedConfig, payload)
          if (path)
            logger.success(`Wrote ${reporter} report to ${path}`)
        }
      }
    }

    // #290/#275/#120: build an offline static report embedding a full snapshot
    // (every route incl. the homepage + contract blobs), served by createStaticClient.
    if (unlighthouse.resolvedConfig.ci?.buildStatic) {
      unlighthouse.runtimeSettings.currentScanId = scanId
      await unlighthouse.generateClient({ static: true })
      logger.success(`Built static report at ${unlighthouse.runtimeSettings.generatedClientPath}`)
    }

    const db = unlighthouse.handlerCtx.storage.db

    const assertionConfigs = unlighthouse.resolvedConfig.ci?.assertions
    const assertEnabled = options.assert !== false
    if (assertEnabled && assertionConfigs?.length && db) {
      const { passed } = await runAssertions(db, scanId, assertionConfigs, logger)
      if (!passed)
        return 1
    }

    if (options.compare !== undefined && options.compare !== false && db) {
      const target = typeof options.compare === 'string'
        ? options.compare
        : 'latest'
      const branch = target === 'latest'
        ? undefined
        : target
      let baseScanId: string | undefined

      const asScan = await unlighthouse.handlerCtx.storage.scans.get(parseScanId(target))
      if (asScan) {
        baseScanId = asScan.scanId
      }
      else {
        const device = unlighthouse.resolvedConfig.scanner?.device
        const previous = await unlighthouse.handlerCtx.storage.scans.findPrevious({
          site: unlighthouse.resolvedConfig.site,
          device: typeof device === 'string'
            ? device
            : 'mobile',
          excludeScanId: scanId,
          branch,
        })
        baseScanId = previous?.scanId
      }

      if (!baseScanId) {
        logOperationalWarn('cli.compare_baseline_missing', null, { target, scanId, branch }, logger)
      }
      else {
        const comparison = await compareScans(db, baseScanId, scanId, unlighthouse.resolvedConfig.ci?.comparison?.thresholds)
        logger.info(`Comparison vs scan ${baseScanId.slice(0, 8)}: ${comparison.improved} improved, ${comparison.regressed} regressed, ${comparison.unchanged} unchanged, ${comparison.newUrls} new urls, ${comparison.removedUrls} removed urls.`)

        if (options.compareOutput) {
          const full = await getComparisonSummary(db, comparison.id)
          if (full) {
            const markdown = formatComparisonMarkdown(full)
            const outPath = resolve(options.compareOutput)
            writeFileSync(outPath, markdown, 'utf8')
            logger.success(`Wrote comparison markdown to ${outPath}`)
          }
        }

        if (comparison.regressed > 0) {
          logger.error(`Comparison failed: ${comparison.regressed} route(s) regressed beyond threshold.`)
          return 1
        }
      }
    }

    return auditFailed || budgetFailed
      ? 1
      : 0
  }
  finally {
    await unlighthouse.close?.()
  }
}
