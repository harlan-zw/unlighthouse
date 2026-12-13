import type { Device, Scan } from '@unlighthouse/contracts'
import type { Site } from '../sites/registry'
import type { ScanRow } from '../sites/scan-pairs'
import { siteSlug } from '../../utils/site'
import { scanLinkPath } from '../scan/scan-links'
import { devicesForScan, hasMultipleDevicesForScans } from '../sites/scan-pairs'
import { originOf } from '../sites/site-url'

export interface SidebarActiveScan {
  scanId: string | null
  site: string | null
  status: string
  device?: Device | null
  startedAt?: string | null
  percent: number
  isActive: boolean
  isFinished: boolean
}

export interface SidebarRunNode {
  scanId: string
  to: string
  startedAt: string
  status: Scan['status'] | 'idle'
  isLive: boolean
  isPaused: boolean
  isFailed: boolean
  livePercent: number | null
  device: Device
  multiDevice: boolean
  score: number | null
}

export interface SidebarSiteNode {
  key: string
  slug: string
  encodedSlug: string
  name: string
  url: string
  group: string | null
  registered: boolean
  to: string
  latestScore: number | null
  hasMultipleDevices: boolean
  runs: SidebarRunNode[]
  totalRuns: number
  hasMoreRuns: boolean
  hasLiveRun: boolean
}

export interface BuildSidebarSitesInput {
  sites: readonly Site[]
  scans: readonly ScanRow[]
  activeScan?: SidebarActiveScan | null
  maxRuns?: number
}

const DEFAULT_MAX_RUNS = 5

function siteOriginKey(url: string): string {
  return originOf(url) ?? siteSlug(url)
}

function isLiveStatus(status: string | undefined): boolean {
  return status === 'starting' || status === 'discovering' || status === 'scanning'
}

function resolveLatestScore(scans: readonly ScanRow[]): number | null {
  const completed = scans.find(
    scan => scan.status === 'complete' && scan.summary && (scan.summary.completed ?? 0) > 0 && scan.summary.scoreAverage != null,
  )
  const fallback = completed ?? scans.find(scan => scan.summary?.scoreAverage != null)
  const avg = fallback?.summary?.scoreAverage
  return avg != null
    ? Math.round(avg * 100)
    : null
}

function toRunNode(
  scan: ScanRow,
  encodedSlug: string,
  activeScan: SidebarActiveScan | null | undefined,
): SidebarRunNode {
  const devices = devicesForScan(scan)
  const matchesActive = Boolean(activeScan?.scanId && activeScan.scanId === scan.scanId)
  const status = (matchesActive && activeScan?.status
    ? activeScan.status
    : scan.status) as SidebarRunNode['status']

  const isLive = matchesActive
    ? Boolean(activeScan?.isActive)
    : isLiveStatus(status)
  const isPaused = status === 'paused'
  const isFailed = status === 'error'
  const score = scan.summary?.scoreAverage != null
    ? Math.round(scan.summary.scoreAverage * 100)
    : null

  return {
    scanId: scan.scanId,
    to: scanLinkPath(encodedSlug, encodeURIComponent(scan.scanId)),
    startedAt: scan.startedAt,
    status,
    isLive,
    isPaused,
    isFailed,
    livePercent: isLive || isPaused
      ? (matchesActive
          ? activeScan?.percent ?? 0
          : 0)
      : null,
    device: scan.device,
    multiDevice: devices.length > 1,
    score,
  }
}

function buildSiteNode(
  input: {
    key: string
    name: string
    url: string
    group: string | null
    registered: boolean
  },
  siteScans: ScanRow[],
  activeScan: SidebarActiveScan | null | undefined,
  maxRuns: number,
): SidebarSiteNode {
  const slug = siteSlug(input.url)
  const encodedSlug = encodeURIComponent(slug)
  const sorted = [...siteScans].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const seenScanIds = new Set<string>()
  const deduped = sorted.filter((scan) => {
    if (seenScanIds.has(scan.scanId))
      return false
    seenScanIds.add(scan.scanId)
    return true
  })

  const runNodes = deduped.map(scan => toRunNode(scan, encodedSlug, activeScan))

  const activeBelongsHere = Boolean(
    activeScan?.scanId
    && (activeScan.isActive || activeScan.status === 'paused')
    && activeScan.site
    && siteOriginKey(activeScan.site) === siteOriginKey(input.url),
  )

  if (activeBelongsHere && activeScan?.scanId && !runNodes.some(run => run.scanId === activeScan.scanId)) {
    runNodes.unshift({
      scanId: activeScan.scanId,
      to: scanLinkPath(encodedSlug, encodeURIComponent(activeScan.scanId)),
      startedAt: activeScan.startedAt || new Date().toISOString(),
      status: (activeScan.status || 'scanning') as SidebarRunNode['status'],
      isLive: activeScan.isActive,
      isPaused: activeScan.status === 'paused',
      isFailed: false,
      livePercent: activeScan.percent,
      device: activeScan.device ?? 'mobile',
      multiDevice: false,
      score: null,
    })
  }

  // Keep any live or paused run at the top so active progress is always visible.
  runNodes.sort((a, b) => {
    const aActive = a.isLive || a.isPaused
      ? 1
      : 0
    const bActive = b.isLive || b.isPaused
      ? 1
      : 0
    if (aActive !== bActive)
      return bActive - aActive
    return b.startedAt.localeCompare(a.startedAt)
  })

  const totalRuns = runNodes.length
  const runs = runNodes.slice(0, maxRuns)
  const seenDevices = new Set(runNodes.flatMap(run => run.multiDevice
    ? ['mobile', 'desktop']
    : [run.device]))
  const hasMultipleDevices = hasMultipleDevicesForScans(deduped) || seenDevices.size > 1

  return {
    key: input.key,
    slug,
    encodedSlug,
    name: input.name,
    url: input.url,
    group: input.group,
    registered: input.registered,
    to: `/sites/${encodedSlug}`,
    latestScore: resolveLatestScore(deduped),
    hasMultipleDevices,
    runs,
    totalRuns,
    hasMoreRuns: totalRuns > maxRuns,
    hasLiveRun: runs.some(run => run.isLive || run.isPaused),
  }
}

export function buildSidebarSites(input: BuildSidebarSitesInput): SidebarSiteNode[] {
  const maxRuns = input.maxRuns ?? DEFAULT_MAX_RUNS
  const byOrigin = new Map<string, ScanRow[]>()

  for (const scan of input.scans) {
    const origin = siteOriginKey(scan.site)
    const bucket = byOrigin.get(origin) ?? []
    bucket.push(scan)
    byOrigin.set(origin, bucket)
  }

  const registeredOrigins = new Set<string>()
  const registeredNodes: SidebarSiteNode[] = []

  for (const site of input.sites) {
    const origin = siteOriginKey(site.url)
    if (registeredOrigins.has(origin))
      continue
    registeredOrigins.add(origin)

    registeredNodes.push(
      buildSiteNode(
        {
          key: site.id,
          name: site.name || siteSlug(site.url),
          url: site.url,
          group: site.group,
          registered: true,
        },
        byOrigin.get(origin) ?? [],
        input.activeScan,
        maxRuns,
      ),
    )
  }

  const unregisteredOrigins = new Set<string>()
  for (const origin of byOrigin.keys()) {
    if (!registeredOrigins.has(origin))
      unregisteredOrigins.add(origin)
  }

  const activeScan = input.activeScan
  if (activeScan?.scanId && (activeScan.isActive || activeScan.status === 'paused') && activeScan.site) {
    const activeOrigin = siteOriginKey(activeScan.site)
    if (!registeredOrigins.has(activeOrigin))
      unregisteredOrigins.add(activeOrigin)
  }

  const unregisteredNodes = [...unregisteredOrigins]
    .map(origin => buildSiteNode(
      {
        key: origin,
        name: siteSlug(origin),
        url: origin,
        group: null,
        registered: false,
      },
      byOrigin.get(origin) ?? [],
      activeScan,
      maxRuns,
    ))
    .sort((a, b) => {
      if (a.hasLiveRun !== b.hasLiveRun) {
        return a.hasLiveRun
          ? -1
          : 1
      }
      const aTime = a.runs[0]?.startedAt ?? ''
      const bTime = b.runs[0]?.startedAt ?? ''
      return bTime.localeCompare(aTime)
    })

  return [
    ...registeredNodes,
    ...unregisteredNodes,
  ]
}

export function isSiteExpanded(params: {
  slug: string
  hasRuns: boolean
  activeSiteId?: string
  totalSites: number
  userToggled?: Record<string, boolean>
}): boolean {
  if (!params.hasRuns)
    return false
  const override = params.userToggled?.[params.slug]
  if (override !== undefined)
    return override
  if (params.activeSiteId && params.activeSiteId === params.slug)
    return true
  return params.totalSites === 1
}

export function filterSidebarSites(sites: readonly SidebarSiteNode[], query: string): SidebarSiteNode[] {
  const q = query.trim().toLowerCase()
  if (!q)
    return [...sites]
  return sites.filter(site =>
    site.name.toLowerCase().includes(q)
    || site.slug.toLowerCase().includes(q)
    || site.url.toLowerCase().includes(q),
  )
}

export function formatSidebarRunTime(
  iso: string,
  fmtRelTime: (value: string) => string,
  nowMs = Date.now(),
): string {
  const ms = Date.parse(iso)
  if (Number.isNaN(ms))
    return iso
  if (nowMs - ms < 86_400_000)
    return fmtRelTime(iso)
  const date = new Date(ms)
  const sameYear = date.getFullYear() === new Date(nowMs).getFullYear()
  return date.toLocaleDateString(undefined, sameYear
    ? { month: 'short', day: 'numeric' }
    : { month: 'short', day: 'numeric', year: 'numeric' })
}
