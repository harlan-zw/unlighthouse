import type { CompareReport, CompareRouteRow, Device, ScanId } from '@unlighthouse/contracts'
import type { UnlighthouseClient } from '@unlighthouse/contracts/client'
import type { ApiError } from '~/composables/useApiError'
import type { CompareDetailReport, ThresholdPresetKey } from '~/features/compare/presentation'
import type { CompareDeviceFilter, CompareScanOption, CompareStatusFilter } from '~/features/compare/state'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { useClipboard, watchDebounced } from '@vueuse/core'
import { computed, reactive, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { normalizeApiError } from '~/composables/useApiError'
import {
  compareRowKey,
  filterComparableCwvP75Rows,
  THRESHOLD_PRESETS,
  thresholdPayload,
} from '~/features/compare/presentation'
import {
  areCompareQueriesEqual,
  COMPARE_THRESHOLD_KEYS,
  comparePairCompatibility,
  emptyThresholdMap,
  isBaseNewerThanCurrent,
  isEligibleCompareScan,
  isValidAutoBaseCandidate,
  mergeCompareScanOptions,
  parseCompareQueryState,
  parseCompareSelectedQuery,
  parseCompareThresholdsQuery,
  pickFallbackBaseScan,
  resolveCompatibleDeviceFilter,
  serializeCompareQuery,
  sortCompareScansNewestFirst,
} from '~/features/compare/state'
import { optionalScanId, routeParamString } from '~/features/scan/route-context'
import { originOf } from '~/features/sites/site-url'
import { siteSlug } from '~/utils/site'

export type { CompareDetailReport, CompareRouteRow, ThresholdPresetKey }
export type { AutoBaseCandidate, CompareDeviceFilter, CompareScanOption, CompareStatusFilter } from '~/features/compare/state'
export { isEligibleCompareScan, isValidAutoBaseCandidate, mergeCompareScanOptions, pickFallbackBaseScan } from '~/features/compare/state'

type FindPreviousInput = Parameters<UnlighthouseClient['compare.findPrevious']>[0] & {
  beforeStartedAt?: string
  currentScanId?: ScanId
  allowCrossBranch?: boolean
}

type CompareDetailInput = Parameters<UnlighthouseClient['compare.detail']>[0] & {
  device?: Device
}

// The cwv pack's base/current payloads are `unknown` in the contract (each pack
// owns its shape); narrow to the fields this view reads.
interface CwvPackMetric {
  metric: string
  p75: number | null
  verdict: string | null
  source?: string
  coverage?: { analysed: number }
}
interface CwvPackData {
  metrics?: CwvPackMetric[]
}

export interface CwvP75Row {
  metric: string
  baseP75: number | null
  currentP75: number | null
  delta: number | null
  label: string
  verdict: string | null
  baseSource: string
  currentSource: string
  baseCount: number | null
  currentCount: number | null
}

export type CompareRequestState
  = | { _tag: 'idle' }
    | { _tag: 'loading', hasPreviousReport: boolean }
    | { _tag: 'ready' }
    | { _tag: 'partial', error: ApiError }
    | { _tag: 'error', error: ApiError }

type CompareResult<T>
  = | { _tag: 'ok', data: T }
    | { _tag: 'err', error: ApiError }

function serializeThresholdsKey(thresholds: Record<string, string>): string {
  return COMPARE_THRESHOLD_KEYS.map(k => `${k}=${(thresholds[k] ?? '').trim()}`).join('&')
}

function copyThresholdMap(target: Record<string, string>, source: Record<string, string>) {
  for (const key of COMPARE_THRESHOLD_KEYS)
    target[key] = source[key] ?? ''
}

export function useCompareWorkflow() {
  const route = useRoute()
  const router = useRouter()
  const api = useApi()
  const requestUrl = useRequestURL()
  const { copy } = useClipboard({ legacy: true })

  const siteId = computed(() => routeParamString(route.params.siteId) ?? '')

  const initialQuery = parseCompareQueryState(route.query)
  const currentScanId = ref<ScanId | undefined>(optionalScanId(route.query.current))
  const baseScanId = ref<ScanId | undefined>(optionalScanId(route.query.base))
  const statusFilter = ref<CompareStatusFilter>(initialQuery.status)
  const deviceFilter = ref<CompareDeviceFilter>(initialQuery.device)
  const searchInput = ref(initialQuery.q)
  const urlFilter = ref(initialQuery.q)
  const page = ref(initialQuery.page)
  const sortKey = ref(initialQuery.sort)
  const selectedRowKey = ref<string | null>(parseCompareSelectedQuery(route.query))

  const appliedThresholds = reactive<Record<string, string>>(parseCompareThresholdsQuery(route.query))
  const draftThresholds = reactive<Record<string, string>>({ ...appliedThresholds })

  function buildCompareQuery() {
    return serializeCompareQuery(route.query, {
      currentScanId: currentScanId.value,
      baseScanId: baseScanId.value,
      status: statusFilter.value,
      device: deviceFilter.value,
      q: urlFilter.value,
      page: page.value,
      sort: sortKey.value,
      selected: selectedRowKey.value,
      thresholds: appliedThresholds,
    })
  }

  // Inbound route sync (browser Back/Forward). Only assigns refs when values
  // actually changed so outbound sync never loops.
  watch(() => route.query, (query) => {
    const parsed = parseCompareQueryState(query)
    const nextCurrent = optionalScanId(query.current)
    const nextBase = optionalScanId(query.base)
    const pairChanged = nextCurrent !== currentScanId.value || nextBase !== baseScanId.value
    if (nextCurrent !== currentScanId.value)
      currentScanId.value = nextCurrent
    if (nextBase !== baseScanId.value)
      baseScanId.value = nextBase
    if (pairChanged) {
      report.value = null
      packReport.value = null
      packError.value = null
    }
    if (parsed.status !== statusFilter.value)
      statusFilter.value = parsed.status
    if (parsed.device !== deviceFilter.value)
      deviceFilter.value = parsed.device
    if (parsed.q !== urlFilter.value) {
      urlFilter.value = parsed.q
      searchInput.value = parsed.q
    }
    if (parsed.page !== page.value)
      page.value = parsed.page
    if (parsed.sort !== sortKey.value)
      sortKey.value = parsed.sort
    const nextSelected = parseCompareSelectedQuery(query)
    if (nextSelected !== selectedRowKey.value)
      selectedRowKey.value = nextSelected
    const parsedThresholds = parseCompareThresholdsQuery(query)
    if (serializeThresholdsKey(parsedThresholds) !== serializeThresholdsKey(appliedThresholds)) {
      copyThresholdMap(appliedThresholds, parsedThresholds)
      copyThresholdMap(draftThresholds, parsedThresholds)
    }
  })

  // Metadata queries for pinned scan IDs.
  const { data: currentMeta, error: currentMetaError, status: currentMetaStatus, refresh: refreshCurrentMeta } = useApiQuery(
    'scan.meta',
    () => ({ scanId: currentScanId.value }),
    {
      enabled: () => Boolean(currentScanId.value),
    },
  )

  const { data: baseMeta, error: baseMetaError, status: baseMetaStatus, refresh: refreshBaseMeta } = useApiQuery(
    'scan.meta',
    () => ({ scanId: baseScanId.value }),
    {
      enabled: () => Boolean(baseScanId.value),
    },
  )

  // Site registry lookup (cached across SidebarShell/AppSidebar) to resolve the
  // canonical `site` origin URL for site-scoped history queries.
  const { data: sitesData, error: sitesError, status: sitesStatus } = useApiQuery('sites.list', () => ({}))
  const registeredSite = computed(() =>
    (sitesData.value?.sites ?? []).find(site => siteSlug(site.url) === siteId.value) ?? null,
  )

  const knownSiteFromMetaOrRegistry = computed(() =>
    currentMeta.value?.site
    || baseMeta.value?.site
    || registeredSite.value?.url
    || null,
  )

  // Fallback discovery query ONLY for unregistered sites visited without ?current/?base.
  const { data: discoveryHistory, error: discoveryError, status: discoveryStatus, refresh: refreshDiscovery } = useApiQuery(
    'history.list',
    () => ({ page: 1, pageSize: 200 }),
    {
      key: () => `compare-discovery:${siteId.value}`,
      enabled: () => !knownSiteFromMetaOrRegistry.value && (Boolean(sitesData.value) || Boolean(sitesError.value)) && !registeredSite.value,
    },
  )

  const discoveredSiteUrl = computed(() => {
    const match = (discoveryHistory.value?.items ?? []).find(s => siteSlug(s.site) === siteId.value)
    return match?.site ?? null
  })

  const resolvedSiteUrl = computed(() =>
    knownSiteFromMetaOrRegistry.value
    || discoveredSiteUrl.value
    || null,
  )

  // Site-scoped history query once the site's URL is known (avoids truncation by
  // unrelated sites' scans).
  const { data: siteHistory, error: siteHistoryError, status: siteHistoryStatus, refresh: refreshSiteHistory } = useApiQuery(
    'history.list',
    () => ({
      site: resolvedSiteUrl.value ?? undefined,
      page: 1,
      pageSize: 200,
    }),
    {
      key: () => `compare-history:${resolvedSiteUrl.value ?? ''}`,
      enabled: () => Boolean(resolvedSiteUrl.value),
    },
  )

  const historyError = computed(() => {
    if (resolvedSiteUrl.value)
      return siteHistoryError.value ?? null
    return discoveryError.value ?? (!knownSiteFromMetaOrRegistry.value
      ? sitesError.value
      : null)
  })

  const historyPending = computed(() => {
    if (historyError.value)
      return false
    if (resolvedSiteUrl.value)
      return siteHistoryStatus.value === 'pending' && !siteHistory.value
    if (currentScanId.value && currentMetaStatus.value === 'pending')
      return true
    if (baseScanId.value && baseMetaStatus.value === 'pending')
      return true
    if (sitesStatus.value === 'pending' && !sitesData.value)
      return true
    if (!knownSiteFromMetaOrRegistry.value && !registeredSite.value && discoveryStatus.value === 'pending')
      return true
    return false
  })

  function refreshHistory() {
    if (resolvedSiteUrl.value)
      return refreshSiteHistory()
    return refreshDiscovery()
  }

  const currentOrigin = computed(() => {
    const site = resolvedSiteUrl.value
    return site
      ? (originOf(site) ?? site)
      : null
  })

  const poolScans = computed<CompareScanOption[]>(() => {
    const items = siteHistory.value?.items ?? discoveryHistory.value?.items ?? []
    if (!items.length || !currentOrigin.value)
      return []
    return items
      .filter(s =>
        isEligibleCompareScan(s)
        && originOf(s.site) === currentOrigin.value,
      )
      .sort(sortCompareScansNewestFirst)
  })

  // Auto-pick the newest completed scan with audited routes when ?current is absent.
  watch([poolScans, currentScanId], ([pool, current]) => {
    if (current || !pool.length)
      return
    const latest = pool[0]
    if (latest)
      currentScanId.value = latest.scanId
  }, { immediate: true })

  // Merge pinned baseMeta / currentMeta into the picker items when absent from
  // the 200-item history window so URL links never display blank selectors.
  const otherScans = computed(() =>
    mergeCompareScanOptions(poolScans.value, baseMeta.value, currentScanId.value),
  )
  const currentScans = computed(() =>
    mergeCompareScanOptions(poolScans.value, currentMeta.value, baseScanId.value),
  )

  const { data: autoBase, status: autoBaseStatus } = useNuxtAsyncQuery<ScanId | null>(
    async () => {
      const meta = currentMeta.value
      const current = currentScanId.value
      if (!meta || !current)
        return null
      const query: FindPreviousInput = {
        site: meta.site,
        device: meta.device,
        branch: meta.ciBranch ?? undefined,
        excludeScanId: current,
        currentScanId: current,
        beforeStartedAt: meta.startedAt,
        allowCrossBranch: true,
      }
      const res = await api['compare.findPrevious'](query).catch((err) => {
        logOperationalWarn('ui.optional_api_read_failed', err, { command: 'compare.findPrevious', feature: 'compare-workflow' }, console)
        return null
      })
      const candidateId = res?.scanId ?? null
      if (!candidateId || candidateId === current)
        return null

      const inPool = (siteHistory.value?.items ?? discoveryHistory.value?.items ?? [])
        .find(s => s.scanId === candidateId)
      if (inPool) {
        return isValidAutoBaseCandidate(meta, inPool)
          ? candidateId
          : null
      }

      const candidateMeta = await api['scan.meta']({ scanId: candidateId }).catch((err) => {
        logOperationalWarn('ui.optional_api_read_failed', err, { command: 'scan.meta', feature: 'compare-workflow-autobase' }, console)
        return null
      })
      if (!candidateMeta)
        return null
      return isValidAutoBaseCandidate(meta, candidateMeta)
        ? candidateId
        : null
    },
    {
      key: () => `compare-auto:${currentScanId.value ?? ''}:${currentMeta.value?.startedAt ?? ''}`,
      enabled: () => Boolean(currentMeta.value) && !baseScanId.value && !currentMetaError.value,
    },
  )

  watch([
    autoBase,
    autoBaseStatus,
    currentMeta,
    otherScans,
  ], ([id, status, meta, candidates]) => {
    if (baseScanId.value)
      return
    if (id) {
      baseScanId.value = id
      return
    }
    if ((status === 'success' || status === 'error') && meta && currentScanId.value && candidates.length) {
      const fallback = pickFallbackBaseScan(
        {
          scanId: currentScanId.value,
          site: meta.site,
          device: meta.device,
          status: meta.status,
          summary: meta.summary,
          startedAt: meta.startedAt,
        },
        candidates,
      )
      if (fallback)
        baseScanId.value = fallback
    }
  }, { immediate: true })

  // True until initial auto-resolution finishes, preventing a 3-stage empty flash.
  const isResolvingPair = computed(() => {
    if (historyError.value || currentMetaError.value || baseMetaError.value)
      return false
    if (!currentScanId.value)
      return historyPending.value
    if (!baseScanId.value) {
      if (currentMetaStatus.value === 'pending' || !currentMeta.value)
        return true
      if (historyPending.value)
        return true
      if (autoBaseStatus.value === 'pending' || autoBaseStatus.value === 'idle')
        return true
      if (autoBase.value)
        return true
    }
    return false
  })

  const pairCompatibility = computed(() => comparePairCompatibility({
    baseScanId: baseScanId.value,
    currentScanId: currentScanId.value,
    base: baseMeta.value,
    current: currentMeta.value,
  }))

  const effectiveDeviceFilter = computed<CompareDeviceFilter>(() =>
    resolveCompatibleDeviceFilter(deviceFilter.value, pairCompatibility.value),
  )

  // Clean incompatible ?device= from URL once compatibility resolves.
  watch(pairCompatibility, (compat) => {
    if (compat._tag === 'ready' && deviceFilter.value && !compat.sharedDevices.includes(deviceFilter.value)) {
      deviceFilter.value = ''
      page.value = 1
    }
  }, { immediate: true })

  const baseIsNewerThanCurrent = computed(() =>
    isBaseNewerThanCurrent(baseMeta.value?.startedAt, currentMeta.value?.startedAt),
  )

  const activeThresholdCount = computed(() =>
    Object.values(appliedThresholds).filter(v => v.trim() !== '').length,
  )

  const activeThresholdPreset = computed<ThresholdPresetKey | null>(() => {
    for (const key of ['strict', 'standard', 'relaxed'] as const) {
      const preset = THRESHOLD_PRESETS[key]
      if (COMPARE_THRESHOLD_KEYS.every(k => (draftThresholds[k] ?? '').trim() === (preset[k] ?? '')))
        return key
    }
    return null
  })

  function applyThresholdPreset(preset: ThresholdPresetKey) {
    const values = THRESHOLD_PRESETS[preset]
    copyThresholdMap(draftThresholds, values)
    copyThresholdMap(appliedThresholds, values)
    page.value = 1
  }

  function applyDraftThresholds() {
    copyThresholdMap(appliedThresholds, draftThresholds)
    page.value = 1
  }

  function resetThresholds() {
    const cleared = emptyThresholdMap()
    copyThresholdMap(draftThresholds, cleared)
    copyThresholdMap(appliedThresholds, cleared)
    page.value = 1
  }

  function syncDraftThresholds() {
    copyThresholdMap(draftThresholds, appliedThresholds)
  }

  function updateDraftThreshold(key: string, value: string) {
    draftThresholds[key] = value
  }

  const report = ref<CompareDetailReport | null>(null)
  const packReport = ref<CompareReport | null>(null)
  const requestState = ref<CompareRequestState>({ _tag: 'idle' })
  const packError = ref<ApiError | null>(null)
  const copyingMarkdown = ref(false)
  const copyingLink = ref(false)
  const showPackDetails = ref(false)
  const comparing = computed(() => requestState.value._tag === 'loading')
  const compareError = computed(() => requestState.value._tag === 'error'
    ? requestState.value.error
    : null)

  const currentThresholdPayload = () => thresholdPayload(appliedThresholds)

  async function copyAsMarkdown() {
    const base = baseScanId.value
    const current = currentScanId.value
    if (!base || !current)
      return
    copyingMarkdown.value = true
    await api['compare.markdown']({
      baseScanId: base,
      currentScanId: current,
      thresholds: currentThresholdPayload(),
    })
      .then(async (res) => {
        await copy(res.markdown)
        toast.success(res.hasRegressions ? 'Markdown copied: regressions present' : 'Comparison markdown copied')
      })
      .catch((err) => {
        toast.error('Copy markdown failed', { description: `${err instanceof Error
          ? err.message
          : String(err)}. Allow clipboard access and retry.` })
      })
      .finally(() => {
        copyingMarkdown.value = false
      })
  }

  async function copyLink() {
    copyingLink.value = true
    const href = new URL(router.resolve({
      path: route.path,
      query: buildCompareQuery(),
    }).href, requestUrl.origin).toString()
    await copy(href)
      .then(() => toast.success('Comparison link copied'))
      .catch((err) => {
        toast.error('Copy link failed', { description: `${err instanceof Error
          ? err.message
          : String(err)}. Allow clipboard access and retry.` })
      })
      .finally(() => {
        copyingLink.value = false
      })
  }

  async function fetchPage(): Promise<CompareResult<CompareDetailReport>> {
    const base = baseScanId.value
    const current = currentScanId.value
    if (!base || !current) {
      return {
        _tag: 'err',
        error: normalizeApiError(new Error('Select both a base and current scan before comparing.')),
      }
    }
    const device = effectiveDeviceFilter.value || undefined
    const detailInput: CompareDetailInput = {
      baseScanId: base,
      currentScanId: current,
      device,
      page: page.value,
      pageSize: 100,
      sort: sortKey.value,
      filter: {
        url: urlFilter.value || undefined,
        status: statusFilter.value,
        device,
      },
      thresholds: currentThresholdPayload(),
    }
    return api['compare.detail'](detailInput)
      .then(data => ({ _tag: 'ok' as const, data }))
      .catch(error => ({
        _tag: 'err' as const,
        error: normalizeApiError(error),
      }))
  }

  async function fetchPacks(): Promise<CompareResult<CompareReport>> {
    const base = baseScanId.value
    const current = currentScanId.value
    if (!base || !current) {
      return {
        _tag: 'err',
        error: normalizeApiError(new Error('Select both a base and current scan before comparing.')),
      }
    }
    return api['compare.run']({
      baseScanId: base,
      currentScanId: current,
      thresholds: currentThresholdPayload(),
    })
      .then(data => ({ _tag: 'ok' as const, data }))
      .catch((error) => {
        logOperationalWarn('ui.optional_api_read_failed', error, { command: 'compare.run', feature: 'compare-workflow-packs' }, console)
        return {
          _tag: 'err' as const,
          error: normalizeApiError(error),
        }
      })
  }

  const cwvPackDiff = computed(() => {
    if (!packReport.value?.packDiffs)
      return null
    return packReport.value.packDiffs.find(p => p.packName === 'cwv') ?? null
  })

  const cwvP75Rows = computed<CwvP75Row[]>(() => {
    const diff = cwvPackDiff.value
    if (!diff)
      return []
    const baseMetrics = (diff.base as CwvPackData | null)?.metrics ?? []
    const currentMetrics = (diff.current as CwvPackData | null)?.metrics ?? []
    const byMetric = new Map<string, { base?: CwvPackMetric, current?: CwvPackMetric }>()
    for (const m of baseMetrics) {
      byMetric.set(m.metric, {
        ...(byMetric.get(m.metric) || {}),
        base: m,
      })
    }
    for (const m of currentMetrics) {
      byMetric.set(m.metric, {
        ...(byMetric.get(m.metric) || {}),
        current: m,
      })
    }
    const order = ['lcp', 'cls', 'inp']
    return filterComparableCwvP75Rows(order
      .filter(m => byMetric.has(m))
      .map((m) => {
        const { base, current } = byMetric.get(m)!
        const baseP75 = base?.p75 ?? null
        const currentP75 = current?.p75 ?? null
        const delta = baseP75 != null && currentP75 != null
          ? currentP75 - baseP75
          : null
        return {
          metric: m,
          label: m.toUpperCase(),
          baseP75,
          currentP75,
          delta,
          verdict: current?.verdict ?? base?.verdict ?? null,
          baseSource: base?.source ?? 'unavailable',
          currentSource: current?.source ?? 'unavailable',
          baseCount: base?.coverage?.analysed ?? null,
          currentCount: current?.coverage?.analysed ?? null,
        }
      }))
  })

  const otherPackChanges = computed(() => {
    if (!packReport.value?.packDiffs)
      return []
    return packReport.value.packDiffs.filter(p => p.packName !== 'cwv' && p.packName !== 'overview' && p.hasChanges)
  })

  let requestVersion = 0
  async function runComparison(includePacks: boolean) {
    if (pairCompatibility.value._tag !== 'ready')
      return

    const version = ++requestVersion
    requestState.value = { _tag: 'loading', hasPreviousReport: report.value !== null }
    const [detailResult, packResult] = await Promise.all([
      fetchPage(),
      includePacks
        ? fetchPacks()
        : Promise.resolve(null),
    ])
    if (version !== requestVersion)
      return

    if (detailResult._tag === 'err') {
      requestState.value = { _tag: 'error', error: detailResult.error }
      return
    }

    report.value = detailResult.data
    const visibleRows = detailResult.data.routes.items
    const selectedStillVisible = visibleRows.some(row => compareRowKey(row) === selectedRowKey.value)
    if (!selectedStillVisible) {
      selectedRowKey.value = visibleRows[0]
        ? compareRowKey(visibleRows[0])
        : null
    }

    if (packResult?._tag === 'ok') {
      packReport.value = packResult.data
      packError.value = null
    }
    else if (packResult?._tag === 'err') {
      packError.value = packResult.error
    }

    requestState.value = packError.value
      ? { _tag: 'partial', error: packError.value }
      : { _tag: 'ready' }
  }

  // Debounce text input and reset page=1 atomically so URL sync never races.
  watchDebounced(searchInput, (next) => {
    if (next === urlFilter.value)
      return
    urlFilter.value = next
    page.value = 1
  }, { debounce: 300, maxWait: 600 })

  // Single post-flush URL sync.
  watch([
    currentScanId,
    baseScanId,
    statusFilter,
    effectiveDeviceFilter,
    urlFilter,
    page,
    sortKey,
    selectedRowKey,
    () => serializeThresholdsKey(appliedThresholds),
  ], () => {
    const nextQuery = buildCompareQuery()
    if (!areCompareQueriesEqual(route.query, nextQuery))
      void router.replace({ query: nextQuery })
  }, { flush: 'post' })

  // Single post-flush settled request trigger.
  let lastPackKey = ''
  watch([
    () => pairCompatibility.value._tag === 'ready',
    baseScanId,
    currentScanId,
    page,
    sortKey,
    urlFilter,
    statusFilter,
    effectiveDeviceFilter,
    () => serializeThresholdsKey(appliedThresholds),
  ], ([ready, base, current, _p, _sort, _q, _st, _dev, thresholdKey]) => {
    if (!ready || !base || !current) {
      requestState.value = { _tag: 'idle' }
      return
    }
    const packKey = `${base}|${current}|${thresholdKey}`
    const includePacks = packKey !== lastPackKey || (packReport.value === null && packError.value === null)
    lastPackKey = packKey
    void runComparison(includePacks)
  }, { immediate: true, flush: 'post' })

  function selectBaseScan(id: ScanId | undefined) {
    if (id === baseScanId.value)
      return
    baseScanId.value = id
    report.value = null
    packReport.value = null
    packError.value = null
    selectedRowKey.value = null
    page.value = 1
  }

  function selectCurrentScan(id: ScanId | undefined) {
    if (id === currentScanId.value)
      return
    currentScanId.value = id
    report.value = null
    packReport.value = null
    packError.value = null
    selectedRowKey.value = null
    page.value = 1
  }

  function swapDirection() {
    if (!baseScanId.value || !currentScanId.value)
      return
    const oldCurrent = currentScanId.value
    currentScanId.value = baseScanId.value
    baseScanId.value = oldCurrent
    report.value = null
    packReport.value = null
    packError.value = null
    selectedRowKey.value = null
    page.value = 1
  }

  function retryComparison() {
    void runComparison(true)
  }

  async function retryPacks() {
    const result = await fetchPacks()
    if (result._tag === 'err') {
      packError.value = result.error
      requestState.value = { _tag: 'partial', error: result.error }
      return
    }
    packReport.value = result.data
    packError.value = null
    requestState.value = { _tag: 'ready' }
  }

  function onFilterInput(val: string) {
    searchInput.value = val
  }

  function setStatusFilter(next: CompareStatusFilter) {
    if (statusFilter.value === next)
      return
    statusFilter.value = next
    page.value = 1
  }

  function toggleStatusFilter(target: CompareStatusFilter) {
    if (target === 'all') {
      setStatusFilter('all')
    }
    else {
      setStatusFilter(statusFilter.value === target
        ? 'all'
        : target)
    }
  }

  function setDeviceFilter(next: CompareDeviceFilter) {
    if (deviceFilter.value === next)
      return
    deviceFilter.value = next
    page.value = 1
  }

  function setSortKey(next: string) {
    if (sortKey.value === next)
      return
    sortKey.value = next
    page.value = 1
  }

  function setPage(next: number) {
    page.value = Math.max(1, next)
  }

  function clearFilters() {
    statusFilter.value = 'all'
    deviceFilter.value = ''
    searchInput.value = ''
    urlFilter.value = ''
    sortKey.value = 'delta-perf-desc'
    page.value = 1
  }

  const sharedDevices = computed<Device[]>(() =>
    pairCompatibility.value._tag === 'ready'
      ? pairCompatibility.value.sharedDevices
      : [],
  )

  const hasMultipleDevices = computed(() => sharedDevices.value.length > 1)

  const selectedRowIndex = computed(() => {
    if (!selectedRowKey.value || !report.value)
      return -1
    return report.value.routes.items.findIndex(r => compareRowKey(r) === selectedRowKey.value)
  })

  const selectedRow = computed(() => {
    const idx = selectedRowIndex.value
    if (idx < 0 || !report.value)
      return null
    return report.value.routes.items[idx] ?? null
  })

  const hasPrevRow = computed(() => selectedRowIndex.value > 0)
  const hasNextRow = computed(() => {
    const len = report.value?.routes.items.length ?? 0
    return selectedRowIndex.value >= 0 && selectedRowIndex.value < len - 1
  })

  function stepSelectedRow(dir: -1 | 1) {
    const items = report.value?.routes.items
    if (!items?.length || selectedRowIndex.value < 0)
      return
    const next = items[selectedRowIndex.value + dir]
    if (next)
      selectedRowKey.value = compareRowKey(next)
  }

  const totalPages = computed(() => {
    if (!report.value)
      return 1
    return Math.max(1, Math.ceil(report.value.routes.total / report.value.routes.pageSize))
  })

  const verdict = computed(() => {
    if (!report.value)
      return null
    const s = report.value.summary
    if (s.regressedRoutes > 0) {
      return {
        semantic: 'error' as const,
        text: `${s.regressedRoutes} route${s.regressedRoutes === 1
          ? ''
          : 's'} regressed`,
      }
    }
    if (s.improvedRoutes > 0) {
      return {
        semantic: 'success' as const,
        text: `${s.improvedRoutes} route${s.improvedRoutes === 1
          ? ''
          : 's'} improved`,
      }
    }
    if (s.addedRoutes > 0 || s.removedRoutes > 0) {
      return {
        semantic: 'info' as const,
        text: 'Route set changed',
      }
    }
    return {
      semantic: 'neutral' as const,
      text: 'No significant change',
    }
  })

  function shortId(id: string | null | undefined): string {
    return id
      ? id.slice(0, 8)
      : ''
  }

  return {
    siteId,
    resolvedSiteUrl,
    currentScanId,
    baseScanId,
    currentMeta,
    currentMetaError,
    currentMetaStatus,
    historyError,
    historyPending,
    refreshCurrentMeta,
    refreshHistory,
    baseMeta,
    baseMetaError,
    baseMetaStatus,
    refreshBaseMeta,
    otherScans,
    currentScans,
    isResolvingPair,
    comparing,
    requestState,
    compareError,
    packError,
    pairCompatibility,
    baseIsNewerThanCurrent,
    statusFilter,
    deviceFilter: effectiveDeviceFilter,
    sharedDevices,
    searchInput,
    urlFilter,
    page,
    sortKey,
    selectedRowKey,
    selectedRow,
    hasPrevRow,
    hasNextRow,
    stepSelectedRow,
    appliedThresholds,
    draftThresholds,
    activeThresholdCount,
    activeThresholdPreset,
    applyThresholdPreset,
    applyDraftThresholds,
    resetThresholds,
    syncDraftThresholds,
    updateDraftThreshold,
    report,
    copyingMarkdown,
    copyingLink,
    showPackDetails,
    copyAsMarkdown,
    copyLink,
    cwvP75Rows,
    otherPackChanges,
    selectBaseScan,
    selectCurrentScan,
    retryComparison,
    retryPacks,
    swapDirection,
    onFilterInput,
    setStatusFilter,
    toggleStatusFilter,
    setDeviceFilter,
    setSortKey,
    setPage,
    clearFilters,
    hasMultipleDevices,
    totalPages,
    verdict,
    shortId,
  }
}
