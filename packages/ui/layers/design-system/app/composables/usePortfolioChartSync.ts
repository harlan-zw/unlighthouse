import type { ComputedRef, InjectionKey, Ref } from 'vue'
import { computed, inject, onScopeDispose, provide, ref, shallowRef } from 'vue'

export interface PortfolioBrushWindow {
  sourceId: string
  startDate: string
  endDate: string
}

export interface PortfolioChartSync {
  /** Currently hovered/scrubbed ISO reporting day (`YYYY-MM-DD`) across the fleet. */
  scrubDate: Ref<string | null>
  /** Chart instance ID that originated the current scrub. */
  scrubSourceId: Ref<string | null>
  /** Active drag-to-zoom date window mirrored across sibling cards. */
  brushWindow: Ref<PortfolioBrushWindow | null>
  /** Series key currently hovered/focused in the toolbar legend to isolate across cards. */
  isolatedSeries: Ref<string | null>
  /** Site ID currently spotlighted from the expanded All sites share breakdown. */
  highlightedSiteId: Ref<string | null>
  /** True while any chart in the fleet is performing an in-place SWR refetch. */
  refreshing: ComputedRef<boolean>
  setScrub: (date: string | null, sourceId: string) => void
  clearScrub: (sourceId?: string) => void
  setBrushWindow: (window: PortfolioBrushWindow | null) => void
  clearBrushWindow: (sourceId?: string) => void
  setIsolatedSeries: (key: string | null) => void
  setHighlightedSite: (siteId: string | null) => void
  setRefreshing: (sourceId: string, active: boolean) => void
}

const PORTFOLIO_CHART_SYNC_KEY: InjectionKey<PortfolioChartSync> = Symbol('portfolio-chart-sync')

/**
 * Provides fleet-wide synchronized chart interaction state (cross-card hover
 * crosshair, brush preview, legend hover-to-isolate, All-sites card spotlight,
 * and aggregated toolbar SWR progress hairline).
 */
export function providePortfolioChartSync(): PortfolioChartSync {
  const scrubDate = ref<string | null>(null)
  const scrubSourceId = ref<string | null>(null)
  const brushWindow = shallowRef<PortfolioBrushWindow | null>(null)
  const isolatedSeries = ref<string | null>(null)
  const highlightedSiteId = ref<string | null>(null)
  const refreshingSources = ref<Set<string>>(new Set())

  const refreshing = computed(() => refreshingSources.value.size > 0)

  function setScrub(date: string | null, sourceId: string) {
    if (date === null) {
      clearScrub(sourceId)
      return
    }
    scrubDate.value = date
    scrubSourceId.value = sourceId
  }

  function clearScrub(sourceId?: string) {
    if (sourceId && scrubSourceId.value !== sourceId)
      return
    scrubDate.value = null
    scrubSourceId.value = null
  }

  function setBrushWindow(window: PortfolioBrushWindow | null) {
    brushWindow.value = window
  }

  function clearBrushWindow(sourceId?: string) {
    if (sourceId && brushWindow.value?.sourceId !== sourceId)
      return
    brushWindow.value = null
  }

  function setIsolatedSeries(key: string | null) {
    isolatedSeries.value = key
  }

  function setHighlightedSite(siteId: string | null) {
    highlightedSiteId.value = siteId
  }

  function setRefreshing(sourceId: string, active: boolean) {
    const has = refreshingSources.value.has(sourceId)
    if (active === has)
      return
    const next = new Set(refreshingSources.value)
    if (active)
      next.add(sourceId)
    else
      next.delete(sourceId)
    refreshingSources.value = next
  }

  const sync: PortfolioChartSync = {
    scrubDate,
    scrubSourceId,
    brushWindow,
    isolatedSeries,
    highlightedSiteId,
    refreshing,
    setScrub,
    clearScrub,
    setBrushWindow,
    clearBrushWindow,
    setIsolatedSeries,
    setHighlightedSite,
    setRefreshing,
  }

  provide(PORTFOLIO_CHART_SYNC_KEY, sync)
  return sync
}

/**
 * Consumes fleet-wide chart synchronization when mounted inside a portfolio
 * page that called `providePortfolioChartSync()`. Returns `null` on standalone
 * single-site charts so primitives work identically everywhere.
 */
export function usePortfolioChartSync(): PortfolioChartSync | null {
  return inject(PORTFOLIO_CHART_SYNC_KEY, null)
}

/**
 * Registers a chart's SWR refreshing flag with the enclosing portfolio toolbar,
 * automatically cleaning up on unmount.
 */
export function usePortfolioChartRefreshing(sourceId: string): (active: boolean) => void {
  const sync = usePortfolioChartSync()
  if (!sync)
    return () => {}
  onScopeDispose(() => {
    sync.setRefreshing(sourceId, false)
  })
  return (active: boolean) => sync.setRefreshing(sourceId, active)
}
