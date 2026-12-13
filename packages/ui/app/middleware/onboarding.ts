import { findActiveHistoryScan, resolveRootLanding } from '~/features/sites/landing'
import { useScanStore } from '~/stores/scan'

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
  try {
    const [sitesRes, historyRes] = await Promise.all([
      api['sites.list']({}),
      api['history.list']({ page: 1, pageSize: 200 }),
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
