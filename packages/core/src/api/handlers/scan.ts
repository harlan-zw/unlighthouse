// scan.* handlers — wired to UnlighthouseCore session + Storage.

import type { CommandOutput } from '@unlighthouse/contracts/commands'
import type {
  Category,
  Device,
  ExtractedMetrics,
  ScanId,
} from '@unlighthouse/contracts/types/atoms'
import type { FetchConfig } from '../../util/fetch'
import type { Handler, HandlerCtx } from './types'
import {
  ScanCancel,
  ScanCategories,
  ScanCurrent,
  ScanDelete,
  ScanImport,
  ScanMetaCmd,
  ScanPause,
  ScanPreview,
  ScanRescanAll,
  ScanResults,
  ScanResume,
  ScanStart,
  ScanStatusCmd,
  ScanSummaryCmd,
} from '@unlighthouse/contracts/commands'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import { isAuditEligible, isAuditPassed, normaliseDeviceMatrix } from '@unlighthouse/contracts/types/atoms'
import { overviewPack } from '../../packs/overview'
import { loadRouteContract } from '../../report/route-contracts'
import { createScanPreviewIo, resolveScanPreview } from '../../scan/preview'
import { readGitMeta } from '../../util/git-meta'
import { applyRouteRegexFallback, routeFilterForStorage } from './route-results'

function notFound(scanId: string): never {
  throw new UnlighthouseError({
    code: 'SCAN_NOT_FOUND',
    message: `No scan found for scanId=${scanId}`,
  })
}

export const scanStart: Handler<typeof ScanStart> = {
  command: ScanStart,
  async run(input, ctx) {
    if (ctx.core.session())
      throw new UnlighthouseError({ code: 'ACTIVE_SCAN_CONFLICT', message: 'A scan is already in flight' })
    // Auto-fill ciBuild from the local git checkout when the caller didn't
    // pass one. Without this, every local CLI / MCP scan persists ciBranch
    // = null, and compare.run can't tell a re-run on the same commit apart
    // from a regression on a new commit. Real CI environments pass an
    // explicit `ciBuild` block and bypass this entirely.
    const ciBuild = input.ciBuild ?? deriveCiBuild()
    const session = ctx.core.run({
      overrides: {
        site: input.site,
        mode: input.mode,
        device: input.device,
        sampleSize: input.sampleSize,
        maxRoutes: input.maxRoutes,
        categories: input.categories,
        auditor: input.auditor,
        ciBuild,
      },
    })
    return ScanStart.output.parse({
      scanId: session.scanId,
      site: input.site,
      mode: input.mode ?? 'site',
      startedAt: new Date().toISOString(),
    })
  },
}

function sameConfiguredOrigin(configuredSite: string | undefined, targetSite: string): boolean {
  if (!configuredSite)
    return false
  try {
    return new URL(configuredSite).origin === new URL(targetSite).origin
  }
  catch {
    return false
  }
}

function previewFetchConfig(config: FetchConfig & { site?: string }, targetSite: string): FetchConfig {
  if (sameConfiguredOrigin(config.site, targetSite))
    return config
  return {
    ...config,
    auth: false,
    cookies: false,
    extraHeaders: false,
  }
}

export const scanPreview: Handler<typeof ScanPreview> = {
  command: ScanPreview,
  async run(input, ctx) {
    const result = await resolveScanPreview(
      { site: input.site, mode: input.mode ?? 'site' },
      createScanPreviewIo(previewFetchConfig(ctx.config, input.site)),
    )
    return ScanPreview.output.parse(result)
  },
}

function deriveCiBuild(): { branch?: string, hash?: string, message?: string } | undefined {
  const meta = readGitMeta()
  if (meta.branch == null && meta.commit == null && meta.message == null)
    return undefined
  return {
    ...(meta.branch
      ? { branch: meta.branch }
      : {}),
    ...(meta.commit
      ? { hash: meta.commit }
      : {}),
    ...(meta.message
      ? { message: meta.message }
      : {}),
  }
}

export const scanStatus: Handler<typeof ScanStatusCmd> = {
  command: ScanStatusCmd,
  async run(input, ctx) {
    const session = ctx.core.session()
    if (session && session.scanId === input.scanId) {
      const stats = session.stats()
      const scan = await ctx.storage.scans.get(input.scanId)
      return ScanStatusCmd.output.parse({
        scanId: input.scanId,
        status: session.state(),
        discovered: stats.discovered,
        scanned: stats.scanned,
        failed: stats.failed,
        ...(stats.skipped !== undefined
          ? { skipped: stats.skipped }
          : {}),
        total: stats.total,
        pausable: session.capabilities.pausable,
        startedAt: scan?.startedAt ?? new Date().toISOString(),
        completedAt: scan?.completedAt ?? null,
      })
    }
    const scan = await ctx.storage.scans.get(input.scanId)
    if (!scan)
      notFound(input.scanId)
    const summary = scan.summary
    return ScanStatusCmd.output.parse({
      scanId: scan.scanId,
      status: scan.status,
      discovered: summary?.routes ?? 0,
      scanned: summary?.completed ?? 0,
      failed: summary?.failed ?? 0,
      total: summary?.routes ?? 0,
      pausable: false,
      startedAt: scan.startedAt,
      completedAt: scan.completedAt,
    })
  },
}

export const scanCancel: Handler<typeof ScanCancel> = {
  command: ScanCancel,
  async run(input, ctx) {
    const session = ctx.core.session()
    if (!session || session.scanId !== input.scanId)
      notFound(input.scanId)
    await session.cancel(input.reason)
    return ScanCancel.output.parse({
      scanId: input.scanId,
      status: 'cancelled',
      cancelledAt: new Date().toISOString(),
    })
  },
}

export const scanPause: Handler<typeof ScanPause> = {
  command: ScanPause,
  async run(input, ctx) {
    const session = ctx.core.session()
    if (!session || session.scanId !== input.scanId)
      notFound(input.scanId)
    if (!session.capabilities.pausable)
      throw new UnlighthouseError({ code: 'NOT_SUPPORTED', message: 'Active crawler is not pausable' })
    await session.pause()
    return ScanPause.output.parse({
      scanId: input.scanId,
      status: session.state(),
    })
  },
}

export const scanResume: Handler<typeof ScanResume> = {
  command: ScanResume,
  async run(input, ctx) {
    const session = ctx.core.session()
    if (!session || session.scanId !== input.scanId)
      notFound(input.scanId)
    if (!session.capabilities.pausable)
      throw new UnlighthouseError({ code: 'NOT_SUPPORTED', message: 'Active crawler is not pausable' })
    await session.resume()
    return ScanResume.output.parse({
      scanId: input.scanId,
      status: session.state(),
    })
  },
}

export const scanDelete: Handler<typeof ScanDelete> = {
  command: ScanDelete,
  async run(input, ctx) {
    const existing = await ctx.storage.scans.get(input.scanId)
    if (!existing)
      notFound(input.scanId)
    const session = ctx.core.session()
    if (session?.scanId === input.scanId) {
      throw new UnlighthouseError({
        code: 'ACTIVE_SCAN_CONFLICT',
        message: 'Cancel the active scan before deleting it.',
      })
    }
    await ctx.storage.scans.delete(input.scanId)
    return ScanDelete.output.parse({ scanId: input.scanId, deleted: true })
  },
}

// scan.import — CI runner ingestion. Writes the pre-computed scan +
// per-route metrics + optional pack runs verbatim into storage. No
// overwrite: existing scanId throws SCAN_ALREADY_EXISTS (call scan.delete
// first if you intend to replace).
export const scanImport: Handler<typeof ScanImport> = {
  command: ScanImport,
  async run(input, ctx) {
    const { scan, routes, packRuns } = input

    if (packRuns?.length) {
      for (const run of packRuns) {
        if (run.scanId !== scan.scanId) {
          throw new UnlighthouseError({
            code: ErrorCodes.INPUT_INVALID,
            message: `Imported packRun scanId (${run.scanId}) must match scan.scanId (${scan.scanId}).`,
          })
        }
        if (run.reportBlobKey != null) {
          throw new UnlighthouseError({
            code: ErrorCodes.INPUT_INVALID,
            message: 'Imported packRun must not set reportBlobKey; inline the report payload instead.',
          })
        }
      }
    }

    const existing = await ctx.storage.scans.get(scan.scanId)
    if (existing) {
      throw new UnlighthouseError({
        code: 'SCAN_ALREADY_EXISTS',
        message: `Scan ${scan.scanId} already exists. Delete it first with scan.delete to replace.`,
      })
    }

    let created = false
    try {
      await ctx.storage.scans.create({
        scanId: scan.scanId,
        siteId: scan.siteId,
        site: scan.site,
        mode: scan.mode,
        device: scan.device,
        status: scan.status,
        startedAt: scan.startedAt,
        completedAt: scan.completedAt,
        ciBranch: scan.ciBranch,
        ciCommit: scan.ciCommit,
        ciCommitMessage: scan.ciCommitMessage,
        summary: scan.summary,
      })
      created = true

      // routes.putBatch is keyed on (scanId, device) — fan out per-device.
      const byDevice = new Map<Device, ExtractedMetrics[]>()
      for (const row of routes) {
        const { device, ...metrics } = row
        const arr = byDevice.get(device) ?? []
        arr.push(metrics)
        byDevice.set(device, arr)
      }
      for (const [device, rows] of byDevice)
        await ctx.storage.routes.putBatch(scan.scanId, device, rows)

      let importedPackRuns = 0
      if (packRuns?.length) {
        for (const run of packRuns) {
          await ctx.storage.packRuns.put(run)
          importedPackRuns++
        }
      }

      return ScanImport.output.parse({
        scanId: scan.scanId,
        imported: true,
        routes: routes.length,
        packRuns: importedPackRuns,
      })
    }
    catch (error) {
      if (!created)
        throw error
      let cleanupError: unknown
      await ctx.storage.scans.delete(scan.scanId).catch((cause) => { cleanupError = cause })
      if (cleanupError !== undefined)
        throw new AggregateError([error, cleanupError], `Import ${scan.scanId} and rollback both failed`)
      throw error
    }
  },
}

export const scanMeta: Handler<typeof ScanMetaCmd> = {
  command: ScanMetaCmd,
  async run(input, ctx) {
    const scanId = input.scanId ?? ctx.core.session()?.scanId
    if (!scanId)
      notFound(input.scanId ?? '')
    const scan = await ctx.storage.scans.get(scanId)
    if (!scan)
      notFound(scanId)
    return ScanMetaCmd.output.parse({
      scanId: scan.scanId,
      site: scan.site,
      device: scan.device,
      status: scan.status,
      throttle: ctx.config.scanner?.throttle ?? true,
      startedAt: scan.startedAt,
      completedAt: scan.completedAt,
      summary: scan.summary,
      ciBranch: scan.ciBranch,
      ciCommit: scan.ciCommit,
      ciCommitMessage: scan.ciCommitMessage,
    })
  },
}

export const scanCurrent: Handler<typeof ScanCurrent> = {
  command: ScanCurrent,
  async run(_input, ctx) {
    return ScanCurrent.output.parse({ scanId: ctx.core.session()?.scanId ?? null })
  },
}

export const scanRescanAll: Handler<typeof ScanRescanAll> = {
  command: ScanRescanAll,
  async run(input, ctx) {
    const scan = await ctx.storage.scans.get(input.scanId)
    if (!scan)
      notFound(input.scanId)
    if (ctx.core.session())
      throw new UnlighthouseError({ code: 'ACTIVE_SCAN_CONFLICT', message: 'A scan is already in flight' })
    const session = ctx.core.run({
      overrides: {
        site: scan.site,
        mode: scan.mode,
        device: normaliseDeviceMatrix(scan.summary?.devices ?? scan.device),
      },
    })
    return ScanRescanAll.output.parse({ scanId: session.scanId, queued: 0 })
  },
}

export const scanResults: Handler<typeof ScanResults> = {
  command: ScanResults,
  async run(input, ctx) {
    const scan = await ctx.storage.scans.get(input.scanId)
    if (!scan)
      notFound(input.scanId)
    // Filter / sort / device / pagination all pushed to storage. The drizzle
    // adapter turns these into real SQL (WHERE + ORDER BY + LIMIT + OFFSET),
    // so a 10k-route scan filtered down to 50 returns 50 rows from the db
    // — not 10k rows over the wire followed by a JS filter.
    //
    // The wire field `filter.urlPattern` is documented as a regex source;
    // storage push-down only handles literal substring (LIKE %pattern%).
    // We still apply the RegExp on the returned page for non-literal
    // patterns — see filterRouteRegex below. Same with sorts the adapter
    // doesn't recognise.
    const filterForStorage = routeFilterForStorage(input.filter)

    const page = await ctx.storage.routes.listForScan(input.scanId, {
      page: input.page,
      pageSize: input.pageSize,
      device: input.device,
      filter: filterForStorage,
      sort: input.sort,
    })

    // Apply the regex filter (if any) on the returned page. This still
    // pages correctly because the storage LIMIT/OFFSET respects the
    // substring filter that came with it.
    const items = applyRouteRegexFallback(page.items, input.filter?.urlPattern, filterForStorage)

    return ScanResults.output.parse({
      items,
      total: page.total,
      page: input.page,
      pageSize: input.pageSize,
    })
  },
}

// D-028 layered output, tier 1: powered by the built-in `overview` pack.
// Kept thin — all aggregation lives in the pack so third-party tools can
// reproduce or extend it.
export const scanSummary: Handler<typeof ScanSummaryCmd> = {
  command: ScanSummaryCmd,
  async run(input, ctx) {
    const scan = await ctx.storage.scans.get(input.scanId)
    if (!scan)
      notFound(input.scanId)
    const all = await ctx.storage.routes.listForScan(input.scanId, { page: 1, pageSize: 10_000 })

    // Honor `input.device` when present — without this filter the overview
    // pack reconciles across both devices and mobile/desktop toggles in the
    // dashboard would all render the same numbers. Empty filter result is
    // valid (e.g. caller asked for "desktop" on a mobile-only scan); the
    // pack returns null averages + zero distribution rather than throwing.
    const items = input.device
      ? all.items.filter(r => r.device === input.device)
      : all.items

    const report = await overviewPack.reconciler({
      scanId: input.scanId,
      routes: items,
      logger: undefined,
    })
    const categories = await collectCategorySummaries(ctx, input.scanId, input.device)
    const categoryScoreDisplayModes = { ...report.categoryScoreDisplayModes }
    const categoryFractions: CommandOutput<typeof ScanSummaryCmd>['categoryFractions'] = {}
    for (const category of categories) {
      if (!isSummaryCategory(category.id))
        continue
      categoryScoreDisplayModes[category.id] = category.categoryScoreDisplayMode ?? 'gauge'
      categoryFractions[category.id] = {
        passing: category.passingCount,
        total: category.passingCount + category.failingCount,
      }
    }

    // The wire schema in commands/scan.ts intentionally mirrors OverviewReport
    // plus the scan's site (which isn't on the pack output — packs don't
    // reach into scan metadata). Add it here.
    return ScanSummaryCmd.output.parse({
      ...report,
      categoryScoreDisplayModes,
      categoryFractions,
      site: scan.site,
      device: input.device ?? scan.device,
    })
  },
}

// Aggregate per-route category scores + audit pass/fail across the whole
// scan. Walks the reconciled contract blobs route-by-route rather than the
// raw LHRs so we never pay the gunzip cost on the hot path. Routes without
// a contract blob (e.g. import paths that didn't include LHR data) are
// skipped silently — they contribute 0 audits, not a null mean.
const CATEGORY_TITLES: Record<string, string> = {
  'performance': 'Performance',
  'accessibility': 'Accessibility',
  'seo': 'SEO',
  'best-practices': 'Best Practices',
  'pwa': 'PWA',
  'agentic-browsing': 'Agentic Browsing',
}

function titleForCategory(id: string): string {
  return CATEGORY_TITLES[id] ?? id.split('-').map(w => w[0]?.toUpperCase() + w.slice(1)).join(' ')
}

const SUMMARY_CATEGORIES = [
  'performance',
  'accessibility',
  'seo',
  'best-practices',
  'agentic-browsing',
] as const satisfies readonly Category[]
const SUMMARY_CATEGORY_SET: ReadonlySet<string> = new Set(SUMMARY_CATEGORIES)

function isSummaryCategory(id: string): id is Category {
  return SUMMARY_CATEGORY_SET.has(id)
}

interface CategoryAgg {
  scoreSum: number
  scoreCount: number
  categoryScoreDisplayMode: 'gauge' | 'fraction' | null
  passingCount: number
  failingCount: number
  auditIds: Set<string>
}

async function collectCategorySummaries(
  ctx: HandlerCtx,
  scanId: ScanId,
  device?: Device,
): Promise<CommandOutput<typeof ScanCategories>['categories']> {
  const cacheKey = device
    ? `${scanId}@${device}`
    : scanId
  const cached = ctx.staticCategories?.[cacheKey]
  if (cached)
    return cached

  const { items: routes } = await ctx.storage.routes.listForScan(scanId, { page: 1, pageSize: 10_000 })
  const filtered = device
    ? routes.filter(r => r.device === device)
    : routes

  const agg = new Map<string, CategoryAgg>()

  for (const route of filtered) {
    const contract = await loadRouteContract(ctx.storage.blobs, route)
    if (!contract)
      continue

    for (const [id, cat] of Object.entries(contract.categories ?? {})) {
      let bucket = agg.get(id)
      if (!bucket) {
        bucket = {
          scoreSum: 0,
          scoreCount: 0,
          categoryScoreDisplayMode: cat.categoryScoreDisplayMode ?? 'gauge',
          passingCount: 0,
          failingCount: 0,
          auditIds: new Set<string>(),
        }
        agg.set(id, bucket)
      }
      if (cat.categoryScoreDisplayMode)
        bucket.categoryScoreDisplayMode = cat.categoryScoreDisplayMode
      if (typeof cat.score === 'number') {
        bucket.scoreSum += cat.score
        bucket.scoreCount++
      }
      for (const ref of cat.auditRefs ?? []) {
        // Count eligible audit executions per URL/device. The denominator
        // uses the same population as passingCount and failingCount.
        const a = contract.audits?.[ref.id]
        if (!isAuditEligible(a, ref))
          continue
        bucket.auditIds.add(`${route.url}|${route.device}|${ref.id}`)
        if (isAuditPassed(a))
          bucket.passingCount++
        else
          bucket.failingCount++
      }
    }
  }

  return Array.from(agg.entries()).map(([id, b]) => ({
    id,
    title: titleForCategory(id),
    avgScore: b.scoreCount > 0
      ? b.scoreSum / b.scoreCount
      : null,
    categoryScoreDisplayMode: b.categoryScoreDisplayMode ?? 'gauge',
    auditCount: b.auditIds.size,
    passingCount: b.passingCount,
    failingCount: b.failingCount,
  }))
}

export const scanCategories: Handler<typeof ScanCategories> = {
  command: ScanCategories,
  async run(input, ctx) {
    const scan = await ctx.storage.scans.get(input.scanId)
    if (!scan)
      notFound(input.scanId)

    const categories = await collectCategorySummaries(ctx, input.scanId, input.device)
    return ScanCategories.output.parse({ categories })
  },
}
