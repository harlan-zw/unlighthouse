import type { Device } from '@unlighthouse/contracts'
import type { ScanRow } from '../sites/scan-pairs'
import { siteSlug } from '../../utils/site'

export interface WorkspaceActiveScan {
  scanId: string | null
  site: string | null
  status: string
  device?: Device | null
  startedAt?: string | null
  percent: number
  isActive: boolean
  isFinished: boolean
}

export interface WorkspaceTab {
  id: 'overview' | 'routes' | 'checks' | 'history' | 'compare'
  label: string
  to: string
  count?: number
  isActive: (path: string) => boolean
}

export function normalizeWorkspacePath(path: string): string {
  return path.length > 1
    ? path.replace(/\/+$/, '')
    : path
}

export function resolveWorkspaceScanId(params: {
  routeScanId?: string
  queryCurrent?: string
  slug: string
  scans: readonly ScanRow[]
  activeScan?: WorkspaceActiveScan | null
}): string | undefined {
  if (params.routeScanId)
    return params.routeScanId
  if (params.queryCurrent)
    return params.queryCurrent

  const active = params.activeScan
  if (active?.scanId && (active.isActive || active.status === 'paused') && active.site && siteSlug(active.site) === params.slug)
    return active.scanId

  const siteScans = params.scans
    .filter(scan => siteSlug(scan.site) === params.slug)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))

  const activeHistoryScan = siteScans.find(scan =>
    scan.status === 'starting' || scan.status === 'discovering' || scan.status === 'scanning' || scan.status === 'paused',
  )
  if (activeHistoryScan)
    return activeHistoryScan.scanId

  const latestCompleted = siteScans.find(scan => scan.status === 'complete')
  return latestCompleted?.scanId ?? siteScans[0]?.scanId
}

export function buildWorkspaceTabs(params: {
  slug: string
  resolvedScanId?: string
  activeDevice?: 'mobile' | 'desktop'
  routesCount?: number | null
  isStatic?: boolean
}): WorkspaceTab[] {
  const encodedSlug = encodeURIComponent(params.slug)
  const siteBase = `/sites/${encodedSlug}`
  const deviceQuery = params.activeDevice
    ? `?device=${params.activeDevice}`
    : ''

  const tabs: WorkspaceTab[] = []

  if (params.resolvedScanId) {
    const scanBase = `${siteBase}/scans/${encodeURIComponent(params.resolvedScanId)}`
    tabs.push(
      {
        id: 'overview',
        label: 'Overview',
        to: `${scanBase}${deviceQuery}`,
        isActive: path => /^\/sites\/[^/]+\/scans\/[^/]+(?:\/overview)?$/.test(normalizeWorkspacePath(path)),
      },
      {
        id: 'routes',
        label: 'Routes',
        to: `${scanBase}/routes${deviceQuery}`,
        count: params.routesCount ?? undefined,
        isActive: (path) => {
          const normalized = normalizeWorkspacePath(path)
          return /^\/sites\/[^/]+\/scans\/[^/]+\/(?:routes$|route\/)/.test(normalized)
        },
      },
      {
        id: 'checks',
        label: 'Checks',
        to: `${scanBase}/packs/cwv${deviceQuery}`,
        isActive: path => normalizeWorkspacePath(path).includes('/packs/'),
      },
    )
  }

  tabs.push({
    id: 'history',
    label: 'History',
    to: siteBase,
    isActive: (path) => {
      const normalized = normalizeWorkspacePath(path)
      return normalized === siteBase || normalized === `/sites/${params.slug}`
    },
  })

  if (!params.isStatic) {
    const compareParams = new URLSearchParams()
    if (params.resolvedScanId)
      compareParams.set('current', params.resolvedScanId)
    if (params.activeDevice)
      compareParams.set('device', params.activeDevice)
    const qs = compareParams.toString()

    tabs.push({
      id: 'compare',
      label: 'Compare',
      to: qs
        ? `${siteBase}/compare?${qs}`
        : `${siteBase}/compare`,
      isActive: path => /^\/sites\/[^/]+\/compare$/.test(normalizeWorkspacePath(path)),
    })
  }

  return tabs
}
