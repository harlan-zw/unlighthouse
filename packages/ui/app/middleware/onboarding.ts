import type { CommandOutput, CommandRegistry } from '@unlighthouse/contracts/commands'
import { findActiveHistoryScan, resolveRootLanding } from '~/features/sites/landing'
import { useScanStore } from '~/stores/scan'

type SitesListOutput = CommandOutput<CommandRegistry['sites.list']>
type HistoryListOutput = CommandOutput<CommandRegistry['history.list']>
type CachedQuery<T> = { _tag: 'ok', data: T } | { _tag: 'err', error: unknown }

const SITES_QUERY_KEY = 'sites.list:[]'
const HISTORY_QUERY_KEY = 'history.list:[["page",1],["pageSize",200]]'
const QUERY_STALE_MS = 30_000

// Handles root `/` auto-landing:
// - `?all=1` stays on `/`
// - active scan lands on that scan
// - 0 sites and 0 scans (live) goes to /onboarding
// - 1 merged origin auto-lands on its latest scan (or site overview)
export default defineNuxtRouteMiddleware(async (to) => {
  // SPA only (ssr: false); skip the server pass entirely.
  if (import.meta.server)
    return

  const showAll = to.query.all === '1' || (Array.isArray(to.query.all) && to.query.all.includes('1'))
  if (showAll)
    return

  const store = useScanStore()
  const isStatic = useIsStatic()
  if (store.isActive && store.scanId && store.site) {
    const activeTarget = resolveRootLanding({
      showAll: false,
      isStatic,
      sites: [],
      scans: [],
      activeScan: { scanId: store.scanId, site: store.site },
    })
    if (activeTarget)
      return navigateTo(activeTarget, { replace: true })
  }

  const api = useApi()
  const cache = useQueryCache()
  const now = Date.now()
  const cachedSites = (cache.lastFetched.get(SITES_QUERY_KEY) ?? 0) > now - QUERY_STALE_MS
    ? getQueryData<CachedQuery<SitesListOutput>>(SITES_QUERY_KEY)
    : undefined
  const cachedHistory = (cache.lastFetched.get(HISTORY_QUERY_KEY) ?? 0) > now - QUERY_STALE_MS
    ? getQueryData<CachedQuery<HistoryListOutput>>(HISTORY_QUERY_KEY)
    : undefined

  try {
    const [sitesRes, historyRes] = await Promise.all([
      cachedSites?._tag === 'ok'
        ? Promise.resolve(cachedSites.data)
        : api['sites.list']({}).then((data) => {
            setQueryData<CachedQuery<SitesListOutput>>(SITES_QUERY_KEY, { _tag: 'ok', data })
            return data
          }),
      cachedHistory?._tag === 'ok'
        ? Promise.resolve(cachedHistory.data)
        : api['history.list']({ page: 1, pageSize: 200 }).then((data) => {
            setQueryData<CachedQuery<HistoryListOutput>>(HISTORY_QUERY_KEY, { _tag: 'ok', data })
            return data
          }),
    ])
    const activeScan = (store.isActive && store.scanId && store.site)
      ? { scanId: store.scanId, site: store.site }
      : findActiveHistoryScan(historyRes.items)
    const target = resolveRootLanding({
      showAll: false,
      isStatic,
      sites: sitesRes.sites,
      scans: historyRes.items,
      activeScan,
    })
    if (target)
      return navigateTo(target, { replace: true })
  }
  catch (_err) {
    // Backend unreachable: render `/` and surface its own error state.
  }
})
