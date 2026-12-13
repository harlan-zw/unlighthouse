import type { Device, ScanId } from '@unlighthouse/contracts'
import type { UnlighthouseClient } from '@unlighthouse/contracts/client'
import type { ScanEventPayloads, UiScanStatus } from '~/types/scan-events'
import { isDevice } from '@unlighthouse/contracts/types/atoms'
import { computed, ref } from 'vue'
import { scoreBand } from '../../utils/scoring'
import { extractRiplhRouteFields, normalizeExecutionLayer } from './riplh'

export interface LogEntry {
  id: number
  timestamp: number
  level: 'info' | 'warn' | 'error' | 'success'
  message: string
}

export interface ActiveAudit {
  key: string
  url: string
  device: Device | null
  auditor: string
  layer: string | null
  startedAt: number
}

export interface RecentRoute {
  url: string
  device: Device | null
  score: number | null
  timestamp: number
  status: 'complete' | 'failed'
  layer: string | null
  durationMs: number | null
  errorCode: string | null
  errorMessage: string | null
}

export type ScanStatusSnapshot = Awaited<ReturnType<UnlighthouseClient['scan.status']>>
export type ScanSummarySnapshot = Awaited<ReturnType<UnlighthouseClient['scan.summary']>>
export type RouteListSnapshot = Awaited<ReturnType<UnlighthouseClient['query.routes']>>
export type ActiveScanSnapshot = Partial<ScanStatusSnapshot> & { site?: string | null }

const MAX_RECENT_ROUTES = 50
const MAX_LOGS = 500

export function createScanProgressState() {
  const scanId = ref<ScanId | null>(null)
  const status = ref<UiScanStatus>('idle')
  const site = ref<string | null>(null)
  const device = ref<Device | null>(null)
  const startedAt = ref<string | null>(null)
  const completedAt = ref<string | null>(null)
  const error = ref<string | null>(null)
  const pausable = ref(false)

  const discovered = ref(0)
  const scanned = ref(0)
  const failed = ref(0)
  const skipped = ref(0)
  const total = ref(0)
  // Backend `total` already excludes skipped routes (`(discovered - skipped) * devices`).
  const remaining = computed(() => Math.max(0, total.value - scanned.value - failed.value))
  const percent = computed(() => total.value > 0
    ? Math.round((scanned.value / total.value) * 100)
    : 0)

  const logs = ref<LogEntry[]>([])
  let logId = 0

  const activeAudits = ref<ActiveAudit[]>([])
  const recentRoutes = ref<RecentRoute[]>([])
  const lastAuditTiming = new Map<string, { durationMs: number, layer: string | null }>()

  const scoreSum = ref(0)
  const scoreCount = ref(0)
  const passCount = ref(0)
  const needsWorkCount = ref(0)
  const poorCount = ref(0)
  const hasLiveRouteStats = ref(false)
  const avgPerfScore = computed(() => scoreCount.value > 0
    ? scoreSum.value / scoreCount.value
    : null)

  const pausedAt = ref<number | null>(null)
  const pausedAccumulatedMs = ref(0)

  function getElapsedMs(now = Date.now()): number | null {
    if (!startedAt.value)
      return null
    const start = new Date(startedAt.value).getTime()
    if (Number.isNaN(start))
      return null
    const end = completedAt.value
      ? new Date(completedAt.value).getTime()
      : status.value === 'paused' && pausedAt.value !== null
        ? pausedAt.value
        : now
    return Math.max(0, end - start - pausedAccumulatedMs.value)
  }

  const etaMs = computed<number | null>(() => {
    if (status.value === 'paused' || !startedAt.value || scanned.value === 0 || total.value === 0)
      return null
    const rem = remaining.value
    if (rem <= 0)
      return 0
    const elapsed = getElapsedMs()
    if (elapsed == null)
      return null
    const perRoute = elapsed / scanned.value
    return Math.round(perRoute * rem)
  })

  const isActive = computed(() => ['starting', 'discovering', 'scanning'].includes(status.value))
  const isFinished = computed(() => ['complete', 'cancelled', 'error'].includes(status.value))

  function addLog(level: LogEntry['level'], message: string) {
    logs.value.push({
      id: ++logId,
      timestamp: Date.now(),
      level,
      message,
    })
    if (logs.value.length > MAX_LOGS)
      logs.value = logs.value.slice(-MAX_LOGS)
  }

  function formatError(errorValue: string | { code?: string, message?: string, retryable?: boolean } | undefined): string {
    if (!errorValue)
      return 'Unknown error'
    if (typeof errorValue === 'string')
      return errorValue
    const code = errorValue.code
      ? `[${errorValue.code}] `
      : ''
    const retry = errorValue.retryable ? ' Retryable.' : ''
    return `${code}${errorValue.message || 'Unknown error'}${retry}`
  }

  function clearActiveAudits() {
    activeAudits.value = []
    lastAuditTiming.clear()
  }

  function resetProgress() {
    discovered.value = 0
    scanned.value = 0
    failed.value = 0
    skipped.value = 0
    total.value = 0
    clearActiveAudits()
    recentRoutes.value = []
    logs.value = []
    scoreSum.value = 0
    scoreCount.value = 0
    passCount.value = 0
    needsWorkCount.value = 0
    poorCount.value = 0
    hasLiveRouteStats.value = false
    pausedAt.value = null
    pausedAccumulatedMs.value = 0
  }

  function applyCreated(data: ScanEventPayloads['scan:created']) {
    scanId.value = data.scanId
    site.value = data.site
    status.value = 'starting'
    startedAt.value = data.startedAt
    completedAt.value = null
    error.value = null
    resetProgress()
    addLog('info', `Scan created for ${data.site}`)
  }

  function applyStarted() {
    status.value = 'starting'
    addLog('info', 'Scan started')
  }

  function applyDiscovering() {
    status.value = 'discovering'
    addLog('info', 'Discovering routes...')
  }

  function applyScanning(data: ScanEventPayloads['scan:scanning']) {
    status.value = 'scanning'
    discovered.value = data?.discovered ?? discovered.value
    total.value = Math.max(total.value, discovered.value)
    addLog('info', `Scanning ${data?.discovered ?? 0} discovered routes`)
  }

  function applyProgress(data: ScanEventPayloads['scan:progress']) {
    const ext = data as typeof data & { skipped?: number | null }
    discovered.value = data.discovered ?? 0
    scanned.value = data.scanned ?? 0
    failed.value = data.failed ?? 0
    skipped.value = typeof ext.skipped === 'number'
      ? ext.skipped
      : 0
    total.value = data.total ?? 0
  }

  function applyAuditBefore(data: ScanEventPayloads['audit:before']) {
    const ext = data as typeof data & { layer?: string | null, device?: Device | string | null }
    const deviceVal = isDevice(ext.device)
      ? ext.device
      : null
    const key = `${data.url}::${deviceVal ?? ''}::${data.auditor}`
    const entry: ActiveAudit = {
      key,
      url: data.url,
      device: deviceVal,
      auditor: data.auditor,
      layer: ext.layer ?? null,
      startedAt: Date.now(),
    }
    activeAudits.value = [
      ...activeAudits.value.filter(a => a.key !== key),
      entry,
    ]
  }

  function applyAuditAfter(data: ScanEventPayloads['audit:after']) {
    const ext = data as typeof data & { layer?: string | null, device?: Device | string | null, error?: unknown }
    const deviceVal = isDevice(ext.device)
      ? ext.device
      : null
    const exactKey = `${data.url}::${deviceVal ?? ''}::${data.auditor}`
    let removed = false
    const next: ActiveAudit[] = []
    for (const a of activeAudits.value) {
      if (!removed && (a.key === exactKey || (deviceVal === null && a.url === data.url && a.auditor === data.auditor))) {
        removed = true
        continue
      }
      next.push(a)
    }
    if (!removed) {
      const idx = next.findIndex(a => a.url === data.url)
      if (idx !== -1)
        next.splice(idx, 1)
    }
    activeAudits.value = next

    const timing = {
      durationMs: data.durationMs,
      layer: ext.layer ?? null,
    }
    lastAuditTiming.set(`${data.url}::${deviceVal ?? ''}`, timing)
    lastAuditTiming.set(data.url, timing)

    recentRoutes.value = recentRoutes.value.map((r, idx) => {
      if (idx < 10 && r.url === data.url && (deviceVal === null || r.device === null || r.device === deviceVal)) {
        return {
          ...r,
          durationMs: r.durationMs ?? data.durationMs,
          layer: r.layer ?? ext.layer ?? null,
        }
      }
      return r
    })
  }

  function applyRouteComplete(data: ScanEventPayloads['scan:route-complete']) {
    const extData = data as typeof data & { device?: Device | string | null, layer?: string | null, durationMs?: number | null }
    const metricsRecord = data.metrics as Record<string, unknown> | undefined
    const metricsRiplh = extractRiplhRouteFields(data.metrics)
    const deviceVal = isDevice(extData.device)
      ? extData.device
      : isDevice(metricsRecord?.device)
        ? metricsRecord.device
        : null
    const timing = (deviceVal
      ? lastAuditTiming.get(`${data.url}::${deviceVal}`)
      : undefined)
    ?? lastAuditTiming.get(data.url)
    const layer = metricsRiplh.executionLayer ?? normalizeExecutionLayer(extData.layer) ?? extData.layer ?? timing?.layer ?? null
    const durationMs = metricsRiplh.timingMs ?? extData.durationMs ?? timing?.durationMs ?? null
    const score = data.metrics?.scorePerformance ?? null
    const parsedTs = data.metrics?.capturedAt
      ? Date.parse(data.metrics.capturedAt)
      : Number.NaN
    const timestamp = Number.isNaN(parsedTs)
      ? Date.now()
      : parsedTs

    const entry: RecentRoute = {
      url: data.url,
      device: deviceVal,
      score,
      timestamp,
      status: metricsRiplh.hasRuntimeError ? 'failed' : 'complete',
      layer,
      durationMs,
      errorCode: null,
      errorMessage: null,
    }
    recentRoutes.value = [
      entry,
      ...recentRoutes.value,
    ].slice(0, MAX_RECENT_ROUTES)

    hasLiveRouteStats.value = true
    if (typeof score === 'number') {
      scoreSum.value += score
      scoreCount.value++
      const band = scoreBand(score)
      if (band === 'good')
        passCount.value++
      else if (band === 'average')
        needsWorkCount.value++
      else poorCount.value++
    }
    addLog('success', `${data.url}`)
  }

  function applyRouteFailed(data: ScanEventPayloads['scan:route-failed']) {
    const extData = data as typeof data & { device?: Device | string | null, layer?: string | null, durationMs?: number | null }
    const deviceVal = isDevice(extData.device)
      ? extData.device
      : null
    activeAudits.value = activeAudits.value.filter(
      a => !(a.url === data.url && (deviceVal === null || a.device === null || a.device === deviceVal)),
    )
    const timing = (deviceVal
      ? lastAuditTiming.get(`${data.url}::${deviceVal}`)
      : undefined)
    ?? lastAuditTiming.get(data.url)
    const layer = normalizeExecutionLayer(extData.layer) ?? extData.layer ?? timing?.layer ?? null
    const durationMs = extData.durationMs ?? timing?.durationMs ?? null
    const errorCode = data.error?.code || 'FAILED'
    const errorMessage = data.error?.message || 'Route audit failed'

    const entry: RecentRoute = {
      url: data.url,
      device: deviceVal,
      score: null,
      timestamp: Date.now(),
      status: 'failed',
      layer,
      durationMs,
      errorCode,
      errorMessage,
    }
    recentRoutes.value = [
      entry,
      ...recentRoutes.value,
    ].slice(0, MAX_RECENT_ROUTES)

    addLog('error', `Failed: ${data.url}: ${formatError(data.error)}`)
  }

  function applyPaused() {
    if (status.value !== 'paused' && pausedAt.value === null)
      pausedAt.value = Date.now()
    status.value = 'paused'
    addLog('warn', 'Scan paused')
  }

  function applyResumed() {
    if (pausedAt.value !== null) {
      pausedAccumulatedMs.value += Math.max(0, Date.now() - pausedAt.value)
      pausedAt.value = null
    }
    status.value = 'scanning'
    addLog('info', 'Scan resumed')
  }

  function applyComplete(data: ScanEventPayloads['scan:complete']) {
    if (pausedAt.value !== null) {
      pausedAccumulatedMs.value += Math.max(0, Date.now() - pausedAt.value)
      pausedAt.value = null
    }
    status.value = 'complete'
    completedAt.value = new Date().toISOString()
    clearActiveAudits()
    addLog('success', `Scan complete: ${data?.summary?.completed ?? scanned.value} audited of ${data?.summary?.routes ?? total.value} URL/device entries`)
  }

  function applyCancelled(data: ScanEventPayloads['scan:cancelled']) {
    if (pausedAt.value !== null) {
      pausedAccumulatedMs.value += Math.max(0, Date.now() - pausedAt.value)
      pausedAt.value = null
    }
    status.value = 'cancelled'
    clearActiveAudits()
    addLog('warn', `Scan cancelled${data?.reason
      ? `: ${data.reason}`
      : ''}`)
  }

  function applyError(data: ScanEventPayloads['scan:error']) {
    if (pausedAt.value !== null) {
      pausedAccumulatedMs.value += Math.max(0, Date.now() - pausedAt.value)
      pausedAt.value = null
    }
    status.value = 'error'
    error.value = formatError(data?.error)
    clearActiveAudits()
    addLog('error', `Scan error: ${error.value}`)
  }

  function applyLog(data: ScanEventPayloads['log']) {
    const level = data.level === 'error'
      ? 'error'
      : data.level === 'warn'
        ? 'warn'
        : 'info'
    addLog(level, data.message)
  }

  function applyStatusSnapshot(s: Partial<ScanStatusSnapshot> | null) {
    if (!s)
      return
    const ext = s as typeof s & { skipped?: number | null }
    if (s.status) {
      if (s.status === 'paused' && pausedAt.value === null) {
        pausedAt.value = Date.now()
      }
      else if (s.status !== 'paused' && pausedAt.value !== null) {
        pausedAccumulatedMs.value += Math.max(0, Date.now() - pausedAt.value)
        pausedAt.value = null
      }
      status.value = s.status
      if (['complete', 'cancelled', 'error'].includes(s.status))
        clearActiveAudits()
    }
    discovered.value = s.discovered ?? discovered.value
    scanned.value = s.scanned ?? scanned.value
    failed.value = s.failed ?? failed.value
    if (typeof ext.skipped === 'number')
      skipped.value = ext.skipped
    total.value = s.total ?? total.value
    pausable.value = s.pausable ?? pausable.value
    if (s.startedAt)
      startedAt.value = s.startedAt
    if (s.completedAt)
      completedAt.value = s.completedAt
  }

  function applySummarySnapshot(sum: ScanSummarySnapshot | null) {
    if (!sum || hasLiveRouteStats.value)
      return
    const perf = sum.categoryAverages?.performance
    if (typeof perf === 'number') {
      const weight = sum.routesScanned > 0
        ? sum.routesScanned
        : 1
      scoreSum.value = perf * weight
      scoreCount.value = weight
    }
    const d = sum.distribution
    if (d) {
      passCount.value = d.passing ?? 0
      needsWorkCount.value = d.needsWork ?? 0
      poorCount.value = d.poor ?? 0
    }
  }

  function applyRoutesSnapshot(res: RouteListSnapshot | null) {
    const items = res?.items
    if (!Array.isArray(items))
      return

    const mapped: RecentRoute[] = [...items]
      .sort((a, b) => (Date.parse(b.capturedAt || '') || 0) - (Date.parse(a.capturedAt || '') || 0))
      .slice(0, MAX_RECENT_ROUTES)
      .map((r) => {
        const riplh = extractRiplhRouteFields(r)
        const parsedTs = r.capturedAt
          ? Date.parse(r.capturedAt)
          : Number.NaN
        return {
          url: r.url,
          device: isDevice(r.device)
            ? r.device
            : null,
          score: r.scorePerformance ?? null,
          timestamp: Number.isNaN(parsedTs)
            ? Date.now()
            : parsedTs,
          status: riplh.hasRuntimeError ? 'failed' : 'complete',
          layer: riplh.executionLayer ?? null,
          durationMs: riplh.timingMs ?? null,
          errorCode: riplh.hasRuntimeError ? 'RUNTIME_ERROR' : null,
          errorMessage: null,
        }
      })

    const seen = new Set(mapped.map(r => `${r.url}::${r.device ?? ''}`))
    const liveFailed = recentRoutes.value.filter(
      r => r.status === 'failed' && !seen.has(`${r.url}::${r.device ?? ''}`),
    )

    recentRoutes.value = [
      ...liveFailed,
      ...mapped,
    ]
      .sort((a, b) => b.timestamp - a.timestamp)
      .slice(0, MAX_RECENT_ROUTES)
  }

  function hydrateActive(id: ScanId, snapshot: ActiveScanSnapshot | null) {
    scanId.value = id
    if (snapshot?.site)
      site.value = snapshot.site
    applyStatusSnapshot(snapshot)
  }

  function prepareStartedScan(id: ScanId, siteUrl: string, startedAtValue: string) {
    scanId.value = id
    site.value = siteUrl
    status.value = 'starting'
    startedAt.value = startedAtValue
    completedAt.value = null
    error.value = null
    resetProgress()
    addLog('info', `Starting scan for ${siteUrl}`)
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
    addLog,
    resetProgress,
    applyCreated,
    applyStarted,
    applyDiscovering,
    applyScanning,
    applyProgress,
    applyAuditBefore,
    applyAuditAfter,
    applyRouteComplete,
    applyRouteFailed,
    applyPaused,
    applyResumed,
    applyComplete,
    applyCancelled,
    applyError,
    applyLog,
    applyStatusSnapshot,
    applySummarySnapshot,
    applyRoutesSnapshot,
    hydrateActive,
    prepareStartedScan,
  }
}
