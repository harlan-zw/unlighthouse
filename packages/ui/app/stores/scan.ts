import type { ScanId } from '@unlighthouse/contracts'
import type { UnlighthouseClient } from '@unlighthouse/contracts/client'
import type { UnwrapNestedRefs } from 'vue'
import type { ActiveScanSnapshot } from '~/features/scan/progress-state'
import type { ScanEventBus } from '~/types/scan-events'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { reactive } from 'vue'
import { createScanProgressState } from '~/features/scan/progress-state'

type ScanStartOptions = Omit<Parameters<UnlighthouseClient['scan.start']>[0], 'site'>

function createScanStore() {
  const progress = createScanProgressState()
  const {
    scanId,
    status,
    site,
    device,
    startedAt,
    completedAt,
    error,
    pausable,
    discovered,
    scanned,
    failed,
    skipped,
    remaining,
    total,
    percent,
    logs,
    activeAudits,
    recentRoutes,
    scoreSum,
    scoreCount,
    avgPerfScore,
    passCount,
    needsWorkCount,
    poorCount,
    etaMs,
    isActive,
    isFinished,
    getElapsedMs,
  } = progress

  // The HTTP/static client is a singleton provided by the api.client plugin and
  // handed to the store once, at init() (the scan-init plugin runs at boot,
  // before any component can mount and fire an action). Capturing it here keeps
  // it off every action's signature — callers invoke verbs (store.pauseScan()),
  // not store.pauseScan(api).
  let apiRef: UnlighthouseClient | null = null
  function requireApi(): UnlighthouseClient {
    if (!apiRef)
      throw new Error('scan store: init() must run before any scan action')
    return apiRef
  }

  async function optionalApiRead<T>(command: string, promise: Promise<T>): Promise<T | null> {
    return promise.catch((err) => {
      logOperationalWarn('ui.optional_api_read_failed', err, { command }, console)
      return null
    })
  }

  function setupWsListeners(ws: ScanEventBus) {
    ws.on('scan:created', progress.applyCreated)
    ws.on('scan:started', progress.applyStarted)
    ws.on('scan:discovering', progress.applyDiscovering)
    ws.on('scan:scanning', progress.applyScanning)
    ws.on('scan:progress', progress.applyProgress)
    ws.on('audit:before', progress.applyAuditBefore)
    ws.on('audit:after', progress.applyAuditAfter)
    ws.on('scan:route-complete', progress.applyRouteComplete)
    ws.on('scan:route-failed', progress.applyRouteFailed)
    ws.on('scan:paused', progress.applyPaused)
    ws.on('scan:resumed', progress.applyResumed)
    ws.on('scan:complete', progress.applyComplete)
    ws.on('scan:cancelled', progress.applyCancelled)
    ws.on('scan:error', progress.applyError)
    ws.on('log', progress.applyLog)
  }

  async function init(api: UnlighthouseClient, ws: ScanEventBus) {
    apiRef = api
    setupWsListeners(ws)
    try {
      const res = await api['scan.current']({})
      if (res.scanId) {
        scanId.value = res.scanId
        const [statusRes, metaRes] = await Promise.all([
          optionalApiRead('scan.status', api['scan.status']({ scanId: res.scanId })),
          optionalApiRead('scan.meta', api['scan.meta']({ scanId: res.scanId })),
        ])
        if (metaRes) {
          site.value = metaRes.site
          device.value = metaRes.device
          startedAt.value = metaRes.startedAt
        }
        progress.applyStatusSnapshot(statusRes)
      }
    }
    catch (err) {
      logOperationalWarn('ui.scan_hydrate_failed', err, undefined, console)
    }
  }

  async function startScan(siteUrl: string, options?: ScanStartOptions) {
    const api = requireApi()
    const result = await api['scan.start']({
      site: siteUrl,
      device: options?.device,
      mode: options?.mode,
      sampleSize: options?.sampleSize,
      maxRoutes: options?.maxRoutes,
      categories: options?.categories,
      ciBuild: options?.ciBuild,
    })
    progress.prepareStartedScan(result.scanId, siteUrl, result.startedAt)
    return result
  }

  // --- Polling fallback (no-WS deploys, e.g. Cloudflare) -------------------
  // When the live-event socket is disabled (empty WS URL) there are no
  // `scan:*` events to drive the progress view, so the overview page polls
  // scan.status on an interval and mirrors the snapshot onto the same state
  // the WS reducers would set. WS deploys never start this loop, so the two
  // paths cannot fight.
  let pollHandle: ReturnType<typeof setInterval> | null = null

  async function pollTick() {
    const api = requireApi()
    const id = scanId.value
    if (!id)
      return
    const [s, sum, routes] = await Promise.all([
      optionalApiRead('scan.status', api['scan.status']({ scanId: id })),
      optionalApiRead('scan.summary', api['scan.summary']({ scanId: id })),
      optionalApiRead('query.routes', api['query.routes']({
        scanId: id,
        sort: 'capturedAt-desc',
        page: 1,
        pageSize: 50,
      })),
    ])
    // A tick that resolves after the user switched scans must not clobber the
    // new scan's state.
    if (scanId.value !== id)
      return
    progress.applyStatusSnapshot(s)
    progress.applySummarySnapshot(sum)
    progress.applyRoutesSnapshot(routes)
    if (isFinished.value)
      stopPolling()
  }

  function startPolling(intervalMs = 1500) {
    if (pollHandle)
      return
    void pollTick()
    pollHandle = setInterval(() => void pollTick(), intervalMs)
  }

  function stopPolling() {
    if (pollHandle) {
      clearInterval(pollHandle)
      pollHandle = null
    }
  }

  async function cancelScan() {
    if (!scanId.value)
      return
    const result = await requireApi()['scan.cancel']({ scanId: scanId.value })
    if (result.status === 'cancelled' && status.value !== 'cancelled')
      progress.applyCancelled({ scanId: result.scanId, reason: 'user' })
  }

  async function pauseScan() {
    if (!scanId.value)
      return
    const result = await requireApi()['scan.pause']({ scanId: scanId.value })
    if (result.status === 'paused' && status.value !== 'paused')
      progress.applyPaused()
  }

  async function resumeScan() {
    if (!scanId.value)
      return
    const result = await requireApi()['scan.resume']({ scanId: scanId.value })
    if (result.status === 'scanning' && status.value !== 'scanning')
      progress.applyResumed()
  }

  function hydrateActive(id: ScanId, snapshot: ActiveScanSnapshot | null) {
    progress.hydrateActive(id, snapshot)
  }

  return {
    scanId,
    status,
    site,
    device,
    startedAt,
    completedAt,
    error,
    pausable,
    discovered,
    scanned,
    failed,
    skipped,
    remaining,
    total,
    percent,
    logs,
    activeAudits,
    recentRoutes,
    scoreSum,
    scoreCount,
    avgPerfScore,
    passCount,
    needsWorkCount,
    poorCount,
    etaMs,
    isActive,
    isFinished,
    getElapsedMs,
    init,
    startScan,
    cancelScan,
    pauseScan,
    resumeScan,
    addLog: progress.addLog,
    hydrateActive,
    refreshProgress: pollTick,
    startPolling,
    stopPolling,
  }
}

type ScanStore = UnwrapNestedRefs<ReturnType<typeof createScanStore>>

let scanStore: ScanStore | null = null

export function useScanStore() {
  scanStore ??= reactive(createScanStore())
  return scanStore
}
