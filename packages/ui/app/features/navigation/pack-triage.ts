import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router'
import type { UiNavLink } from '#layers/design-system/app/shared/nav'
import type { ScanRow } from '../sites/scan-pairs'
import { deviceLabelForScan } from '../sites/scan-pairs'

export interface PackSummaryItem {
  name: string
  status: 'issues' | 'clean' | 'no-data'
  issueCount: number
  criticalCount: number
}

export interface PackNavInput {
  name: string
  tab: string
  icon: string
  to: string
  active: () => boolean
}

export interface PartitionedPackLinks {
  primary: UiNavLink[]
  other: UiNavLink[]
}

export function partitionPackLinks(
  packs: ReadonlyArray<PackNavInput>,
  summaries: ReadonlyArray<PackSummaryItem> | null | undefined,
  activePackName?: string,
): PartitionedPackLinks {
  if (!summaries) {
    return {
      primary: packs.map(pack => ({
        label: pack.tab,
        to: pack.to,
        icon: pack.icon,
        active: pack.active,
      })),
      other: [],
    }
  }

  const summaryMap = new Map(summaries.map(summary => [summary.name, summary]))
  const primary: UiNavLink[] = []
  const other: UiNavLink[] = []

  for (const pack of packs) {
    const summary = summaryMap.get(pack.name)
    const isActivePack = Boolean(activePackName && pack.name === activePackName)
    const issueCount = summary?.issueCount ?? 0

    const link: UiNavLink = {
      label: pack.tab,
      to: pack.to,
      icon: pack.icon,
      active: pack.active,
      ...(issueCount > 0
        ? {
            badge: String(issueCount),
            badgeColor: 'neutral',
          }
        : {}),
    }

    if (!summary || summary.status === 'issues' || issueCount > 0 || isActivePack)
      primary.push(link)
    else
      other.push(link)
  }

  return { primary, other }
}

export function scanSwitchDestination(
  route: { path: string, query?: LocationQueryRaw },
  siteId: string,
  targetScanId: string,
): RouteLocationRaw {
  const encodedSite = encodeURIComponent(siteId)
  const device = route.query?.device === 'mobile' || route.query?.device === 'desktop'
    ? route.query.device
    : undefined

  if (/^\/sites\/[^/]+\/compare\/?$/.test(route.path)) {
    return {
      path: `/sites/${encodedSite}/compare`,
      query: {
        current: targetScanId,
        ...(device
          ? { device }
          : {}),
      },
    }
  }

  const base = `/sites/${encodedSite}/scans/${encodeURIComponent(targetScanId)}`
  const query = device
    ? { device }
    : undefined

  const match = route.path.match(/^\/sites\/[^/]+\/scans\/[^/]+(?:\/(.*))?$/)
  const section = (match?.[1] || '').replace(/\/$/, '')

  let path = base
  if (section === 'routes' || /^packs\/[^/]+$/.test(section))
    path = `${base}/${section}`
  else if (section.startsWith('route/'))
    path = `${base}/routes`

  return query
    ? { path, query }
    : { path }
}

export function formatScanSwitcherLabel(
  scan: ScanRow,
  formatDate: (iso: string) => string,
): string {
  const parts: string[] = [
    formatDate(scan.startedAt),
  ]
  if (scan.ciBranch)
    parts.push(scan.ciBranch)
  parts.push(deviceLabelForScan(scan))
  const score = scan.summary?.scoreAverage != null
    ? String(Math.round(scan.summary.scoreAverage * 100))
    : scan.status === 'complete'
      ? '-'
      : scan.status
  parts.push(score)
  return parts.join(' · ')
}

/** Keep the section when moving to another site. Scan and route IDs stay behind. */
export function siteSwitchDestination(
  route: { path: string, query?: LocationQueryRaw },
  siteId: string,
  latestScanId: string | null,
): RouteLocationRaw {
  const encodedSite = encodeURIComponent(siteId)
  if (!latestScanId || /^\/sites\/[^/]+\/?$/.test(route.path))
    return { path: `/sites/${encodedSite}` }
  return scanSwitchDestination(route, siteId, latestScanId)
}
