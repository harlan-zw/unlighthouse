import type {
  CrawlStats,
  DeviceMatrix,
  Logger,
  ReconciledReport,
  Scan,
  ScanId,
  ScanMode,
  ScanStatus,
  ScanSummary,
  Storage,
} from '@unlighthouse/contracts'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { PackRegistry } from '../packs/index'
import type { LighthouseResult } from '../report/types'
import type { EmitFn } from './route-audit'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { normaliseDeviceMatrix, parseUrl } from '@unlighthouse/contracts/types/atoms'
import { deriveSiteId, deriveSiteName, siteOrigin } from '../util/site'
import { aggregateScores, finalizeScan, nowIso, toStructuredError } from './route-audit'

export interface ScanLifecycleContext {
  scanId: ScanId
  site: string
  devices: DeviceMatrix
  mode: ScanMode
  startedAt: string
  startedAtMs: number
  ciBuild?: {
    branch?: string
    hash?: string
    message?: string
  }
}

export interface CreateScanLifecycleOptions {
  storage: Storage
  config: UnlighthouseConfig
  emit: EmitFn
  scan: ScanLifecycleContext
  logger?: Logger
  packs?: PackRegistry
}

export interface ScanCompleteCache {
  prefetchedContracts?: ReadonlyMap<string, ReconciledReport>
  prefetchedLhrs?: ReadonlyMap<string, LighthouseResult>
}

export interface ScanLifecycle {
  /** Create the site/scan rows and emit the initial lifecycle events. Idempotent by scanId. */
  create: () => Promise<void>
  discovering: () => Promise<void>
  scanning: (discovered: number) => Promise<void>
  progress: (stats: CrawlStats, status?: 'scanning' | 'paused') => Promise<ScanSummary>
  pause: () => Promise<void>
  resume: () => Promise<void>
  cancel: (reason?: string) => Promise<void>
  routeFailed: (url: string, error: unknown) => Promise<void>
  complete: (stats: Pick<CrawlStats, 'discovered' | 'scanned' | 'failed' | 'skipped'>, cache?: ScanCompleteCache) => Promise<ScanSummary>
  fail: (error: unknown) => Promise<void>
}

const TERMINAL_STATUSES = new Set<ScanStatus>(['complete', 'cancelled', 'error'])

export async function aggregatePersistedScanSummary(storage: Storage, scan: Scan): Promise<ScanSummary> {
  const audited = await storage.routes.listForScan(scan.scanId, { page: 1, pageSize: 10_000 })
  const devices = normaliseDeviceMatrix(scan.summary?.devices ?? scan.device)
  const scoresByDevice: NonNullable<ScanSummary['scoresByDevice']> = {}
  for (const device of devices) {
    const deviceRoutes = audited.items.filter(route => route.device === device)
    if (deviceRoutes.length)
      scoresByDevice[device] = aggregateScores(deviceRoutes)
  }

  const failed = scan.summary?.failed ?? 0
  const endedAt = scan.completedAt
    ? new Date(scan.completedAt).getTime()
    : Date.now()
  return {
    routes: Math.max(scan.summary?.routes ?? 0, audited.total + failed),
    completed: audited.total,
    failed,
    ...aggregateScores(audited.items),
    durationMs: Math.max(0, endedAt - new Date(scan.startedAt).getTime()),
    devices,
    scoresByDevice,
  }
}

/**
 * Own the runtime-neutral scan lifecycle shared by the local crawler and
 * durable schedulers. Crawling, audit delegation, and scheduling stay with the
 * caller; scan/site rows and lifecycle hook emissions stay consistent here.
 */
export function createScanLifecycle(options: CreateScanLifecycleOptions): ScanLifecycle {
  const { storage, emit, logger, scan } = options
  const { scanId, devices, startedAtMs } = scan

  async function currentStatus(): Promise<ScanStatus | null> {
    return (await storage.scans.get(scanId))?.status ?? null
  }

  async function setStatusIfActive(status: ScanStatus): Promise<boolean> {
    const current = await currentStatus()
    if (!current || current === status || current === 'paused' || TERMINAL_STATUSES.has(current))
      return false
    await storage.scans.update(scanId, { status })
    return true
  }

  async function create(): Promise<void> {
    if (await storage.scans.get(scanId))
      return

    const siteUrl = parseUrl(scan.site)
    let siteId: string | null = null
    try {
      siteId = deriveSiteId(scan.site)
      if (!await storage.sites.get(siteId)) {
        try {
          await storage.sites.create({
            id: siteId,
            name: deriveSiteName(scan.site),
            url: siteOrigin(scan.site),
            group: null,
            createdAt: nowIso(),
          })
        }
        catch (error) {
          logOperationalWarn('scan.site_create_failed', error, { scanId, siteId, site: scan.site }, logger)
          siteId = null
        }
      }
    }
    catch (error) {
      logOperationalWarn('scan.site_association_failed', error, { scanId, site: scan.site }, logger)
      siteId = null
    }

    await storage.scans.create({
      scanId,
      siteId,
      site: siteUrl,
      mode: scan.mode,
      device: devices[0],
      status: 'starting',
      startedAt: scan.startedAt,
      completedAt: null,
      ciBranch: scan.ciBuild?.branch ?? null,
      ciCommit: scan.ciBuild?.hash ?? null,
      ciCommitMessage: scan.ciBuild?.message ?? null,
    })
    await emit('scan:created', { scanId, site: siteUrl, startedAt: scan.startedAt })
    await emit('scan:started', { scanId })
  }

  async function discovering(): Promise<void> {
    if (await setStatusIfActive('discovering'))
      await emit('scan:discovering', { scanId })
  }

  async function scanning(discovered: number): Promise<void> {
    if (await setStatusIfActive('scanning'))
      await emit('scan:scanning', { scanId, discovered })
  }

  async function progress(
    stats: CrawlStats,
    status: 'scanning' | 'paused' = 'scanning',
  ): Promise<ScanSummary> {
    const summary: ScanSummary = {
      routes: stats.total,
      completed: stats.scanned,
      failed: stats.failed,
      scoreAverage: null,
      scoresByCategory: {},
      durationMs: Date.now() - startedAtMs,
      devices,
    }
    const current = await storage.scans.get(scanId)
    if (!current || TERMINAL_STATUSES.has(current.status))
      return current?.summary ?? summary

    const nextStatus = current.status === 'paused'
      ? 'paused'
      : status
    await storage.scans.update(scanId, { status: nextStatus, summary })
    await emit('scan:progress', {
      scanId,
      discovered: stats.discovered,
      scanned: stats.scanned,
      failed: stats.failed,
      ...(stats.skipped !== undefined
        ? { skipped: stats.skipped }
        : {}),
      total: stats.total,
    })
    return summary
  }

  async function pause(): Promise<void> {
    if (await setStatusIfActive('paused'))
      await emit('scan:paused', { scanId })
  }

  async function resume(): Promise<void> {
    if (await currentStatus() !== 'paused')
      return
    await storage.scans.update(scanId, { status: 'scanning' })
    await emit('scan:resumed', { scanId })
  }

  async function cancel(reason?: string): Promise<void> {
    const current = await storage.scans.get(scanId)
    if (!current || TERMINAL_STATUSES.has(current.status))
      return
    const summary = await aggregatePersistedScanSummary(storage, current)
    await storage.scans.update(scanId, {
      status: 'cancelled',
      completedAt: nowIso(),
      summary,
    })
    await emit('scan:cancelled', { scanId, reason })
  }

  async function routeFailed(url: string, error: unknown): Promise<void> {
    await emit('scan:route-failed', {
      scanId,
      url: parseUrl(url),
      error: toStructuredError(error),
    })
  }

  async function complete(
    stats: Pick<CrawlStats, 'discovered' | 'scanned' | 'failed' | 'skipped'>,
    cache?: ScanCompleteCache,
  ): Promise<ScanSummary> {
    return finalizeScan(
      {
        storage,
        config: options.config,
        logger,
        emit,
        packs: options.packs,
      },
      {
        scanId,
        devices,
        startedAtMs,
        stats,
        prefetchedContracts: cache?.prefetchedContracts,
        prefetchedLhrs: cache?.prefetchedLhrs,
      },
    )
  }

  async function fail(error: unknown): Promise<void> {
    const current = await currentStatus().catch((probeError) => {
      logOperationalWarn('scan.lifecycle_probe_failed', probeError, { scanId }, logger)
      return null
    })
    if (current && TERMINAL_STATUSES.has(current))
      return
    await storage.scans.update(scanId, {
      status: 'error',
      completedAt: nowIso(),
    }).catch((updateError) => {
      logOperationalWarn('scan.lifecycle_error_persist_failed', updateError, { scanId }, logger)
    })
    await emit('scan:error', {
      scanId,
      error: toStructuredError(error),
    })
  }

  return {
    create,
    discovering,
    scanning,
    progress,
    pause,
    resume,
    cancel,
    routeFailed,
    complete,
    fail,
  }
}
