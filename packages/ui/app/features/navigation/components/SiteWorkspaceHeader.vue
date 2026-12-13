<script setup lang="ts">
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import ScanSwitcher from '~/features/navigation/components/ScanSwitcher.vue'
import { buildWorkspaceTabs, resolveWorkspaceScanId } from '~/features/navigation/workspace-header'
import ScanActions from '~/features/scan/components/ScanActions.vue'
import { routeParamString } from '~/features/scan/route-context'
import { originOf } from '~/features/sites/site-url'
import { useScanStore } from '~/stores/scan'
import { siteSlug } from '~/utils/site'

const route = useRoute()
const store = useScanStore()
const isStatic = useIsStatic()

const slug = computed(() => routeParamString(route.params.siteId) ?? '')
const encodedSlug = computed(() => encodeURIComponent(slug.value))
const routeScanId = computed(() => routeParamString(route.params.scanId))
const queryCurrent = computed(() => routeParamString(route.query.current))
const activeDevice = computed(() =>
  route.query.device === 'mobile' || route.query.device === 'desktop'
    ? route.query.device
    : undefined,
)

const { data: sitesData } = useApiQuery('sites.list', () => ({}))
const registeredSite = computed(() =>
  (sitesData.value?.sites ?? []).find(site => siteSlug(site.url) === slug.value) ?? null,
)

const { data: historyData, refresh: refreshHistory } = useApiQuery(
  'history.list',
  () => ({ page: 1, pageSize: 100 }),
)

const hasGlobalSiteMatch = computed(() =>
  (historyData.value?.items ?? []).some(item => siteSlug(item.site) === slug.value),
)

const { data: fallbackSiteHistory, refresh: refreshFallbackHistory } = useApiQuery(
  'history.list',
  () => ({ site: registeredSite.value?.url, page: 1, pageSize: 5 }),
  {
    key: () => `workspace-header:history:${slug.value}:${registeredSite.value?.url ?? ''}`,
    enabled: computed(() =>
      Boolean(slug.value && registeredSite.value?.url && historyData.value && !hasGlobalSiteMatch.value),
    ),
  },
)

const allScans = computed(() =>
  hasGlobalSiteMatch.value
    ? (historyData.value?.items ?? [])
    : (fallbackSiteHistory.value?.items ?? historyData.value?.items ?? []),
)

const resolvedScanId = computed(() => {
  if (!slug.value)
    return undefined
  return resolveWorkspaceScanId({
    routeScanId: routeScanId.value,
    queryCurrent: queryCurrent.value,
    slug: slug.value,
    scans: allScans.value,
    activeScan: {
      scanId: store.scanId,
      site: store.site,
      status: store.status,
      device: store.device,
      startedAt: store.startedAt,
      percent: store.percent,
      isActive: store.isActive,
      isFinished: store.isFinished,
    },
  })
})

const { data: scanMetaData, refresh: refreshScanMeta } = useApiQuery(
  'scan.meta',
  () => ({
    scanId: parseScanId(resolvedScanId.value || 'unavailable'),
  }),
  {
    enabled: computed(() => Boolean(resolvedScanId.value)),
  },
)

watch(() => [store.scanId, store.isFinished] as const, ([id, finished]) => {
  if (finished && id) {
    void refreshHistory()
    if (fallbackSiteHistory.value)
      void refreshFallbackHistory()
    if (id === resolvedScanId.value)
      void refreshScanMeta()
  }
})

const resolvedScanRow = computed(() =>
  resolvedScanId.value
    ? allScans.value.find(item => item.scanId === resolvedScanId.value) ?? null
    : null,
)

const historyMatchedOrigin = computed(() => {
  const match = allScans.value.find(item => siteSlug(item.site) === slug.value)
  return match
    ? originOf(match.site)
    : null
})

const siteUrl = computed(() =>
  scanMetaData.value?.site
  || registeredSite.value?.url
  || historyMatchedOrigin.value
  || (slug.value
    ? `https://${slug.value}`
    : ''),
)

const siteName = computed(() => registeredSite.value?.name || slug.value)

const deviceLabel = computed<'mobile' | 'desktop' | 'both' | null>(() => {
  const summaryDevices = scanMetaData.value?.summary?.devices ?? resolvedScanRow.value?.summary?.devices
  if ((summaryDevices?.length ?? 0) > 1)
    return 'both'
  return scanMetaData.value?.device ?? resolvedScanRow.value?.device ?? null
})

const isThrottled = computed(() => scanMetaData.value?.throttle === true)
const routesCount = computed(() =>
  scanMetaData.value?.summary?.routes ?? resolvedScanRow.value?.summary?.routes ?? null,
)

const isLiveScan = computed(() =>
  !isStatic
  && Boolean(resolvedScanId.value && store.scanId === resolvedScanId.value && (store.isActive || store.status === 'paused')),
)

const liveStatusLabel = computed(() => {
  if (store.status === 'paused')
    return `Paused ${store.percent}%`
  if (store.status === 'discovering')
    return `Discovering ${store.percent}%`
  if (store.status === 'starting')
    return 'Starting'
  return `Scanning ${store.percent}%`
})

const tabs = computed(() => {
  if (!slug.value)
    return []
  return buildWorkspaceTabs({
    slug: slug.value,
    resolvedScanId: resolvedScanId.value,
    activeDevice: activeDevice.value,
    routesCount: routesCount.value,
    isStatic,
  })
})
</script>

<template>
  <header v-if="slug" class="space-y-2">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <NuxtLink
          :to="`/sites/${encodedSlug}`"
          class="inline-flex min-h-11 lg:min-h-0 min-w-0 items-center gap-2 rounded-md px-1 py-1 text-sm font-semibold text-highlighted hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
        >
          <UiFavicon :domain="slug" :size="16" decorative class="shrink-0" />
          <span class="truncate">{{ siteName }}</span>
        </NuxtLink>

        <template v-if="resolvedScanId">
          <span class="text-dimmed shrink-0" aria-hidden="true">/</span>
          <ScanSwitcher
            :site-id="slug"
            :site-url="siteUrl"
            :scan-id="resolvedScanId"
            :started-at="scanMetaData?.startedAt ?? resolvedScanRow?.startedAt ?? null"
          />
          <UiChip
            v-if="deviceLabel"
            purpose="count"
            size="xs"
            :icon="deviceLabel === 'desktop' ? 'monitor' : deviceLabel === 'both' ? 'layers' : 'smartphone'"
          >
            {{ deviceLabel }}
          </UiChip>
          <UiChip v-if="isThrottled" purpose="tag" size="xs">
            Throttled
          </UiChip>
        </template>
      </div>

      <div v-if="isLiveScan" class="flex flex-wrap items-center gap-2">
        <span
          role="status"
          aria-live="polite"
          class="inline-flex items-center gap-1.5 rounded-md border border-default bg-elevated px-2 py-1 text-xs font-medium text-highlighted tabular-nums"
        >
          <span class="relative flex size-2 shrink-0" aria-hidden="true">
            <span
              v-if="store.isActive"
              class="absolute inline-flex size-full motion-safe:animate-ping rounded-full bg-success opacity-75"
            />
            <span
              class="relative inline-flex size-2 rounded-full"
              :class="store.status === 'paused' ? 'bg-warning' : 'bg-success'"
            />
          </span>
          <span>{{ liveStatusLabel }}</span>
        </span>
        <ScanActions />
      </div>
    </div>

    <div class="border-b border-default">
      <nav
        aria-label="Site workspace"
        class="-mb-px flex items-center gap-1 overflow-x-auto"
      >
        <NuxtLink
          v-for="tab in tabs"
          :key="tab.id"
          :to="tab.to"
          :aria-current="tab.isActive(route.path) ? 'page' : undefined"
          class="inline-flex items-center gap-1.5 border-b-2 min-h-11 lg:min-h-0 py-2 px-3 text-sm whitespace-nowrap shrink-0 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented rounded-t-md"
          :class="tab.isActive(route.path)
            ? 'border-inverted text-highlighted font-medium'
            : 'border-transparent text-muted hover:text-default'"
        >
          <span>{{ tab.label }}</span>
          <UiChip v-if="tab.count != null" purpose="count" size="xs" tabular>
            {{ tab.count }}
          </UiChip>
        </NuxtLink>
      </nav>
    </div>
  </header>
</template>
