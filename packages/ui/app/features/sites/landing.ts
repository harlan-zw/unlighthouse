import type { ScanRow } from './scan-pairs'
import { siteSlug } from '../../utils/site'
import { scanLinkPath } from '../scan/scan-links'
import { originOf } from './site-url'

const ACTIVE_SCAN_STATUSES = new Set([
  'starting',
  'discovering',
  'scanning',
  'auditing',
])

export interface ActiveScanCandidate {
  scanId: string
  site: string | null
}

export interface RootLandingInput {
  showAll: boolean
  isStatic: boolean
  sites: ReadonlyArray<{ url: string }>
  scans: ReadonlyArray<ScanRow>
  activeScan?: ActiveScanCandidate | null
}

export function isActiveScanStatus(status: string | null | undefined): boolean {
  return Boolean(status && ACTIVE_SCAN_STATUSES.has(status))
}

export function findActiveHistoryScan(scans: ReadonlyArray<ScanRow>): ActiveScanCandidate | null {
  const active = [...scans]
    .filter(scan => isActiveScanStatus(scan.status))
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))[0]
  return active
    ? { scanId: active.scanId, site: active.site }
    : null
}

export function resolveRootLanding(input: RootLandingInput): string | null {
  if (input.showAll)
    return null

  const active = input.activeScan ?? findActiveHistoryScan(input.scans)
  if (active?.scanId && active.site)
    return scanLinkPath(encodeURIComponent(siteSlug(active.site)), active.scanId)

  if (input.sites.length === 0 && input.scans.length === 0)
    return input.isStatic ? null : '/onboarding'

  const origins = new Set<string>()
  for (const site of input.sites)
    origins.add(originOf(site.url) ?? site.url)
  for (const scan of input.scans)
    origins.add(originOf(scan.site) ?? scan.site)

  if (origins.size !== 1)
    return null

  const rawUrl = input.sites[0]?.url ?? input.scans[0]?.site
  if (!rawUrl)
    return null

  const slug = encodeURIComponent(siteSlug(rawUrl))
  const sorted = [...input.scans].sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const completedWithResults = sorted.find(scan => scan.status === 'complete' && (scan.summary?.completed ?? 0) > 0)
  const completed = completedWithResults ?? sorted.find(scan => scan.status === 'complete')
  const targetScan = completed ?? sorted[0] ?? null

  return targetScan
    ? scanLinkPath(slug, targetScan.scanId)
    : `/sites/${slug}`
}
