import type { Category, ScanId } from '@unlighthouse/contracts'
import type { Site } from '~/features/sites/registry'
import type { ScanRow } from '~/features/sites/scan-pairs'
import type { CategoryDrop } from '~/features/sites/site-drops'
import { computed, watch } from 'vue'
import { scanLinkPath } from '~/features/scan/scan-links'
import { isActiveScanStatus } from '~/features/sites/landing'
import { categoryDrops, comparableScans } from '~/features/sites/site-drops'
import { originOf as parseOrigin } from '~/features/sites/site-url'
import { useScanStore } from '~/stores/scan'
import { siteSlug } from '~/utils/site'

export { filterSiteRows, siteGroupOptions } from './home-filters'

// Sites home (D-047): `/` is the only site list, the registered registry
// (`sites.list`) merged with every origin `history.list` has scanned that
// isn't in the registry. Orphan scans stay reachable (deleted sites keep
// their history via `onDelete: 'set null'`; `scan.import` can reference an
// unknown site) without a second page.

interface SiteHomeRowData {
  /** Registry id for registered rows, the scan origin otherwise. */
  key: string
  name: string
  slug: string
  url: string
  group: string | null
  cats: Partial<Record<Category, number>>
  drops: CategoryDrop[]
  /** The latest full scan and the one its issues are compared with. */
  issueScans: { scanId: ScanId, baseScanId?: ScanId } | null
  lastAt: string | null
  /** State of the newest scan when it has no results to show. */
  pending: 'running' | 'paused' | 'failed' | 'empty' | null
  latestScanId: string | null
}

export type SiteHomeRow = SiteHomeRowData & (
  | { registered: true, site: Site }
  | { registered: false, site: null }
)

type SiteHomeInput
  = | { registered: true, site: Site, name: string, url: string, group: string | null }
    | { registered: false, site: null, name: string, url: string, group: string | null }

function originOf(url: string): string {
  return parseOrigin(url) ?? url
}

function completedScans(scans: ScanRow[]): ScanRow[] {
  // A running scan writes a partial summary. Keep the last full result until it ends.
  return scans.filter(scan => !isActiveScanStatus(scan.status) && scan.status !== 'paused' && (scan.summary?.completed ?? 0) > 0)
}

function pendingState(scan: ScanRow | null): SiteHomeRowData['pending'] {
  if (scan?.status === 'paused')
    return 'paused'
  if (scan?.status === 'error')
    return 'failed'
  if (isActiveScanStatus(scan?.status))
    return 'running'
  return scan?.status === 'complete' && !scan.summary?.completed
    ? 'empty'
    : null
}

function buildRow(input: SiteHomeInput, scans: ScanRow[]): SiteHomeRow {
  const completed = completedScans(scans)
  // A cancelled scan holds part of the site. Use it only when nothing finished.
  const latest = completed.find(scan => scan.status === 'complete') ?? completed[0] ?? null
  const newest = scans[0] ?? null
  const comparable = comparableScans(scans)
  const data: SiteHomeRowData = {
    key: input.site?.id ?? originOf(input.url),
    name: input.name,
    slug: siteSlug(input.url),
    url: input.url,
    group: input.group,
    cats: latest?.summary?.scoresByCategory ?? {},
    drops: categoryDrops(scans),
    issueScans: comparable[0]
      ? { scanId: comparable[0].scanId, baseScanId: comparable[1]?.scanId }
      : null,
    lastAt: (pendingState(newest)
      ? newest
      : latest)?.startedAt ?? null,
    pending: pendingState(newest),
    latestScanId: (pendingState(newest)
      ? newest
      : latest ?? newest)?.scanId ?? null,
  }
  return input.registered
    ? { ...data, registered: true, site: input.site }
    : { ...data, registered: false, site: null }
}

/** The most scans one count request accepts. */
const MAX_COUNTED_SCANS = 200

export function useSitesHome({ withIssues = false }: { withIssues?: boolean } = {}) {
  const store = useScanStore()

  const { data: histResp, status: historyStatus, error: historyError, refresh: refreshHistory } = useApiQuery(
    'history.list',
    () => ({ page: 1, pageSize: 200 }),
  )
  const { data: sitesData, error: sitesError, refresh: refreshSites } = useApiQuery('sites.list', () => ({}))

  // This page can stay open through a whole scan, so follow the live one.
  watch(() => [store.scanId, store.status] as const, ([id], [previousId]) => {
    if (id || previousId)
      void refreshHistory()
  })

  const allScans = computed(() => histResp.value?.items ?? [])

  const byOrigin = computed(() => {
    const grouped = new Map<string, ScanRow[]>()
    for (const scan of allScans.value) {
      const origin = originOf(scan.site)
      const scans = grouped.get(origin) ?? []
      scans.push(scan)
      grouped.set(origin, scans)
    }
    for (const scans of grouped.values())
      scans.sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    return grouped
  })

  const registeredSites = computed(() => sitesData.value?.sites ?? [])
  const registeredOrigins = computed(() => new Set(registeredSites.value.map(site => originOf(site.url))))

  const rows = computed<SiteHomeRow[]>(() => {
    const registered = registeredSites.value.map(site =>
      buildRow(
        {
          registered: true,
          site,
          name: site.name || siteSlug(site.url),
          url: site.url,
          group: site.group,
        },
        byOrigin.value.get(originOf(site.url)) ?? [],
      ),
    )

    const unregistered = [
      ...byOrigin.value.keys(),
    ]
      .filter(origin => !registeredOrigins.value.has(origin))
      .map(origin => buildRow(
        {
          registered: false,
          site: null,
          name: siteSlug(origin),
          url: origin,
          group: null,
        },
        byOrigin.value.get(origin) ?? [],
      ))
      // Most-recently-scanned orphan origin first. The registry itself
      // (curated, so it keeps its own order) always leads the list.
      .sort((a, b) => (b.lastAt ?? '').localeCompare(a.lastAt ?? ''))

    return [
      ...registered,
      ...unregistered,
    ]
  })

  // Counts arrive after the list, and the list never waits for them.
  const issueScans = computed(() => rows.value.flatMap(row => row.issueScans ?? []).slice(0, MAX_COUNTED_SCANS))
  const { data: issueCounts } = useApiQuery('pack.issueCounts', () => ({ scans: issueScans.value }), {
    enabled: computed(() => withIssues && issueScans.value.length > 0),
  })
  const countByScan = computed(() => new Map(issueCounts.value?.counts.map(count => [count.scanId, count])))
  function issuesOf(row: SiteHomeRow) {
    return row.issueScans
      ? countByScan.value.get(row.issueScans.scanId) ?? null
      : null
  }

  const isLoading = computed(() => historyStatus.value === 'pending' && !rows.value.length)
  const droppedRows = computed(() => rows.value.filter(row => row.drops.length))
  const steadyRows = computed(() => rows.value.filter(row => !row.drops.length))

  /** Percent of the live scan when it belongs to this site. */
  function livePercent(row: SiteHomeRow): number | null {
    return (store.isActive || store.status === 'paused') && store.site && originOf(store.site) === originOf(row.url)
      ? store.percent
      : null
  }

  function siteLink(row: SiteHomeRow): string {
    const encodedSlug = encodeURIComponent(row.slug)
    return row.latestScanId
      ? scanLinkPath(encodedSlug, row.latestScanId)
      : `/sites/${encodedSlug}`
  }

  return {
    isLoading,
    historyError,
    sitesError,
    refreshHistory,
    refreshSites,
    rows,
    droppedRows,
    steadyRows,
    issuesOf,
    livePercent,
    siteLink,
  }
}
