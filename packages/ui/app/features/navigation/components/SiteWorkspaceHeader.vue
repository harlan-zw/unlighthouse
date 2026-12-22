<script setup lang="ts">
import type { UiTabLink } from '#layers/design-system/app/components/element/UiTabs.vue'
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import ScanSwitcher from '~/features/navigation/components/ScanSwitcher.vue'
import SiteSwitcher from '~/features/navigation/components/SiteSwitcher.vue'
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
  () => ({ page: 1, pageSize: 200 }),
)

const hasGlobalSiteMatch = computed(() =>
  (historyData.value?.items ?? []).some(item => siteSlug(item.site) === slug.value),
)

const { data: fallbackSiteHistory, refresh: refreshFallbackHistory } = useApiQuery(
  'history.list',
  () => ({ site: registeredSite.value?.url, page: 1, pageSize: 20 }),
  {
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

// The overview shows the scan itself, so the header stays quiet there.
const onLiveOverview = computed(() => tabs.value.some(tab => tab.id === 'overview' && tab.isActive(route.path)))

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

const tabLinks = computed<UiTabLink[]>(() =>
  tabs.value.map(tab => ({
    label: tab.label,
    to: tab.to,
    active: tab.isActive,
  })),
)

const tabCountByLabel = computed(() => {
  const counts = new Map<string, number>()
  for (const tab of tabs.value) {
    if (tab.count != null)
      counts.set(tab.label, tab.count)
  }
  return counts
})
</script>

<template>
  <header v-if="slug" class="space-y-3 pt-2 sm:pt-4">
    <div class="flex flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 flex-wrap items-center gap-2">
        <NuxtLink
          :to="`/sites/${encodedSlug}`"
          class="inline-flex min-h-11 min-w-0 items-center gap-2.5 rounded-md text-highlighted focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--ui-text-highlighted) lg:min-h-9"
        >
          <UiFavicon :domain="slug" :size="20" decorative class="shrink-0" />
          <HostName :host="siteName" class="text-site min-w-0" />
        </NuxtLink>
        <SiteSwitcher :site-id="slug" :site-name="siteName" />

        <template v-if="resolvedScanId">
          <ScanSwitcher
            :site-id="slug"
            :site-url="siteUrl"
            :scan-id="resolvedScanId"
            :started-at="scanMetaData?.startedAt ?? resolvedScanRow?.startedAt ?? null"
          />
          <span v-if="deviceLabel === 'mobile' || deviceLabel === 'desktop'" class="text-sm text-muted">{{ deviceLabel === 'mobile' ? 'Mobile' : 'Desktop' }} only</span>
          <UiChip v-if="isThrottled" purpose="tag" size="xs">
            Throttled
          </UiChip>
        </template>
      </div>

      <div v-if="isLiveScan" class="flex flex-wrap items-center gap-2">
        <NuxtLink
          v-if="!onLiveOverview"
          :to="tabs[0]?.to ?? ''"
          class="inline-flex min-h-11 items-center gap-2 rounded-full border border-default px-3.5 text-sm text-highlighted transition-colors hover:border-accented lg:min-h-9"
        >
          <span role="status" aria-live="polite">{{ liveStatusLabel }}</span>
        </NuxtLink>
        <ScanActions />
      </div>
    </div>

    <UiTabs kind="page" :links="tabLinks" aria-label="Site workspace">
      <template #trailing="{ link }">
        <UiChip
          v-if="tabCountByLabel.has(link.label)"
          purpose="count"
          size="xs"
          tabular
        >
          {{ tabCountByLabel.get(link.label) }}
        </UiChip>
      </template>
    </UiTabs>
  </header>
</template>
