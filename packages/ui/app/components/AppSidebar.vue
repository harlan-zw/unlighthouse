<script setup lang="ts">
import { parseScanId } from '@unlighthouse/contracts/types/atoms'
import { ICON_ROLES } from '#layers/design-system/shared/icons'
import ScanSwitcher from '~/features/navigation/components/ScanSwitcher.vue'
import SidebarNavSection from '~/features/navigation/components/SidebarNavSection.vue'
import SidebarSiteBar from '~/features/navigation/components/SidebarSiteBar.vue'
import { partitionPackLinks } from '~/features/navigation/pack-triage'
import { scanLinkPath } from '~/features/scan/scan-links'
import { originOf } from '~/features/sites/site-url'
import { useScanStore } from '~/stores/scan'
import { siteSlug } from '~/utils/site'

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const store = useScanStore()
const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()
const siteId = computed(() => route.params.siteId as string | undefined)
const scanId = computed(() => route.params.scanId as string | undefined)
const inSite = computed(() => Boolean(siteId.value))
const inScan = computed(() => Boolean(scanId.value && siteId.value))

const activeDevice = computed(() => route.query.device === 'mobile' || route.query.device === 'desktop'
  ? route.query.device
  : undefined)
const deviceQuery = computed(() => activeDevice.value
  ? `?device=${activeDevice.value}`
  : '')

const { data: sitesData, error: sitesError, status: sitesStatus, refresh: refreshSites } = useApiQuery('sites.list', () => ({}))
const sites = computed(() => sitesData.value?.sites ?? [])
const currentSite = computed(() => sites.value.find(site => siteSlug(site.url) === siteId.value))

const { data: scanMetaData } = useApiQuery(
  'scan.meta',
  () => ({
    scanId: parseScanId(scanId.value || 'unavailable'),
  }),
  {
    enabled: computed(() => inScan.value && Boolean(scanId.value)),
  },
)

// Registered sites query their own latest scan; unregistered/http origins fall back to history matches.
const { data: latestScanData } = useApiQuery(
  'history.list',
  () => currentSite.value
    ? { site: currentSite.value.url, page: 1, pageSize: 1 }
    : { page: 1, pageSize: 200 },
  {
    key: () => `sidebar:history.list:${siteId.value ?? ''}:${currentSite.value?.url ?? ''}`,
    enabled: computed(() => inSite.value && (!inScan.value || !currentSite.value)),
  },
)
const matchingHistoryScan = computed(() => (latestScanData.value?.items ?? []).find(item => siteSlug(item.site) === siteId.value))
const currentSiteUrl = computed(() => scanMetaData.value?.site
  || currentSite.value?.url
  || (matchingHistoryScan.value
    ? originOf(matchingHistoryScan.value.site)
    : undefined)
  || (siteId.value
    ? `https://${siteId.value}`
    : ''))
const latestSiteScanId = computed(() => matchingHistoryScan.value?.scanId)

const nav = computed(() => [
  {
    label: 'Sites',
    to: '/?all=1',
    icon: 'layout',
    active: (path: string) => path === '/',
  },
])

const siteLinks = computed(() => sites.value.map(site => ({
  label: site.name || siteSlug(site.url),
  to: `/sites/${encodeURIComponent(siteSlug(site.url))}`,
  domain: siteSlug(site.url),
  active: () => siteId.value === siteSlug(site.url),
})))

const encodedSiteId = computed(() => encodeURIComponent(siteId.value || ''))
const scanBase = computed(() => `/sites/${encodedSiteId.value}/scans/${scanId.value}`)
const scanSeg = computed(() => route.path.match(/\/scans\/[^/]+\/([^/]+)/)?.[1] || 'overview')

const siteOnlyLinks = computed(() => [
  {
    label: 'Scan history',
    to: `/sites/${encodedSiteId.value}`,
    icon: 'history',
    active: (path: string) => path.replace(/\/$/, '') === `/sites/${encodedSiteId.value}`,
  },
  ...(latestSiteScanId.value
    ? [
        {
          label: 'Latest scan',
          to: scanLinkPath(encodedSiteId.value, latestSiteScanId.value),
          icon: 'radar',
        },
      ]
    : []),
  ...(!isStatic
    ? [
        {
          label: 'Compare scans',
          to: `/sites/${encodedSiteId.value}/compare`,
          icon: 'compare',
        },
      ]
    : []),
])

const topScanLinks = computed(() => [
  {
    label: 'Overview',
    to: `${scanLinkPath(encodedSiteId.value, scanId.value || '')}${deviceQuery.value}`,
    icon: 'layout',
    active: () => scanSeg.value === 'overview',
  },
  {
    label: 'Routes',
    to: `${scanBase.value}/routes${deviceQuery.value}`,
    icon: 'list',
    active: () => ['routes', 'route'].includes(scanSeg.value),
  },
])

const PACK_ORDER = [
  'cwv',
  'insights',
  'images',
  'js-bundle',
  'a11y-quick-wins',
  'seo-basics',
  'best-practices',
  'crux',
  'agentic-browsing',
]

const { data: packListData } = useApiQuery('pack.list', () => ({}), { enabled: inScan })

const { data: packSummariesResponse, refresh: refreshPackSummaries } = useApiQuery(
  'pack.summaries',
  () => ({
    scanId: parseScanId(scanId.value || 'unavailable'),
    device: activeDevice.value,
  }),
  {
    enabled: computed(() => inScan.value && Boolean(scanId.value)),
    staleTime: 30_000,
  },
)
const packSummariesData = computed(() => packSummariesResponse.value?.packs ?? null)

watch(() => [store.scanId, store.isFinished] as const, ([id, finished]) => {
  if (finished && id && id === scanId.value)
    void refreshPackSummaries()
})

const sortedPackInputs = computed(() => [
  ...(packListData.value?.packs ?? []),
]
  .filter(pack => pack.name !== 'overview')
  .sort((a, b) => {
    const ai = PACK_ORDER.indexOf(a.name)
    const bi = PACK_ORDER.indexOf(b.name)
    return ai !== -1 || bi !== -1
      ? (ai === -1
          ? PACK_ORDER.length
          : ai) - (bi === -1
          ? PACK_ORDER.length
          : bi)
      : a.name.localeCompare(b.name)
  })
  .map(pack => ({
    name: pack.name,
    tab: pack.ui.tab,
    to: `${scanBase.value}/packs/${pack.name}${deviceQuery.value}`,
    icon: pack.ui.icon && pack.ui.icon in ICON_ROLES
      ? pack.ui.icon
      : 'archive',
    active: () => route.params.pack === pack.name,
  })))

const partitionedPacks = computed(() => partitionPackLinks(
  sortedPackInputs.value,
  packSummariesData.value,
  route.params.pack as string | undefined,
))
const primaryPackLinks = computed(() => partitionedPacks.value.primary)
const otherPackLinks = computed(() => partitionedPacks.value.other)
const otherChecksOpen = ref(false)

const compareLinks = computed(() => isStatic
  ? []
  : [
      {
        label: 'Compare scans',
        to: activeDevice.value
          ? `/sites/${encodedSiteId.value}/compare?current=${scanId.value}&device=${activeDevice.value}`
          : `/sites/${encodedSiteId.value}/compare?current=${scanId.value}`,
        icon: 'compare',
      },
    ])

const agentSiteQuery = computed(() => {
  if (inSite.value && currentSiteUrl.value)
    return currentSiteUrl.value
  if (route.path === '/agents' && typeof route.query.site === 'string')
    return route.query.site
  return undefined
})

const railLinks = computed(() => isStatic
  ? []
  : [
      {
        label: 'Agents',
        to: agentSiteQuery.value
          ? `/agents?site=${encodeURIComponent(agentSiteQuery.value)}`
          : '/agents',
        icon: 'terminal',
        active: (path: string) => path === '/agents',
      },
    ])

function onNavigate() {
  emit('navigate')
}

function handleRunScan(url?: string) {
  onNavigate()
  openRunScan(url)
}
</script>

<template>
  <!-- Matches nuxtseo.com ProSidebar density + pinned/section/bottom-rail structure -->
  <div class="flex min-h-full flex-col gap-3 lg:[&_nav]:space-y-0 lg:[&_nav_a]:py-1 lg:[&_nav_a]:text-[13px]">
    <template v-if="inSite">
      <div class="shrink-0">
        <SidebarSiteBar @navigate="onNavigate" />
        <template v-if="!inScan">
          <UiNavList :links="siteOnlyLinks" variant="sidebar" tone="default" label="Site navigation" @click="onNavigate" />
          <button
            v-if="!isStatic"
            type="button"
            class="mt-0.5 flex w-full items-center gap-1.5 px-1 py-1 min-h-11 lg:min-h-0 rounded text-sm lg:text-[13px] text-default hover:text-highlighted hover:bg-elevated dark:text-toned dark:hover:text-highlighted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            @click="handleRunScan(currentSiteUrl || undefined)"
          >
            <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-default bg-default" aria-hidden="true">
              <UiIcon name="add" class="size-3.5" />
            </span>
            <span class="min-w-0 truncate">Run scan</span>
          </button>
        </template>
      </div>

      <template v-if="inScan">
        <div class="shrink-0 space-y-1.5">
          <div class="flex items-center justify-between gap-2 px-1">
            <span class="text-xs font-medium text-dimmed dark:text-muted">Scan</span>
            <ScanSwitcher
              v-if="siteId && scanId"
              :site-id="siteId"
              :site-url="currentSiteUrl"
              :scan-id="scanId"
              @navigate="onNavigate"
            />
          </div>
          <UiNavList :links="topScanLinks" variant="sidebar" tone="default" label="Scan navigation" @click="onNavigate" />
        </div>

        <SidebarNavSection
          v-if="primaryPackLinks.length"
          group-id="packs"
          label="Packs"
          :links="primaryPackLinks"
          @navigate="onNavigate"
        />

        <div v-if="otherPackLinks.length" class="space-y-1">
          <button
            type="button"
            class="flex min-h-11 items-center gap-1 w-full px-1 rounded text-sm font-medium text-dimmed hover:text-default transition-colors cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary dark:text-muted lg:min-h-0 lg:text-xs"
            :aria-expanded="otherChecksOpen"
            @click="otherChecksOpen = !otherChecksOpen"
          >
            <UiIcon
              name="chevron-right"
              class="size-3 shrink-0 transition-transform duration-150"
              :class="otherChecksOpen ? 'rotate-90' : ''"
              aria-hidden="true"
            />
            Other checks ({{ otherPackLinks.length }})
          </button>
          <UiNavList
            v-show="otherChecksOpen"
            variant="sidebar"
            tone="muted"
            :links="otherPackLinks"
            label="Other checks"
            active-mode="prefix"
            @click="onNavigate"
          />
        </div>

        <UiNavList
          v-if="compareLinks.length"
          :links="compareLinks"
          variant="sidebar"
          tone="default"
          label="Scan comparison"
          @click="onNavigate"
        />
      </template>
    </template>

    <template v-else>
      <div class="shrink-0 space-y-0.5">
        <UiNavList :links="nav" variant="sidebar" tone="default" label="Primary navigation" @click="onNavigate" />
        <button
          v-if="!isStatic"
          type="button"
          class="flex w-full items-center gap-1.5 px-1 py-1 min-h-11 lg:min-h-0 rounded text-sm lg:text-[13px] text-default hover:text-highlighted hover:bg-elevated dark:text-toned dark:hover:text-highlighted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          @click="handleRunScan()"
        >
          <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-default bg-default" aria-hidden="true">
            <UiIcon name="add" class="size-3.5" />
          </span>
          <span class="min-w-0 truncate">Run scan</span>
        </button>
      </div>

      <div class="space-y-1.5 border-t border-default pt-3">
        <span class="px-1 text-xs font-medium text-dimmed dark:text-muted">Sites</span>
        <div v-if="sitesError" class="space-y-2 px-1 text-sm text-error" role="alert">
          <p>Can't reach the scan host</p>
          <UiButton purpose="quiet" icon="refresh" @click="() => refreshSites()">
            Retry sites
          </UiButton>
        </div>
        <UiSkeleton v-else-if="sitesStatus === 'pending' && !sites.length" class="h-11 w-full" />
        <UiNavList v-else-if="siteLinks.length" :links="siteLinks" variant="sidebar" tone="default" label="Sites" @click="onNavigate">
          <template #icon="{ link }">
            <span class="inline-flex size-5 shrink-0 items-center justify-center rounded-md border border-default bg-default">
              <UiFavicon :domain="link.domain" :size="12" alt="" />
            </span>
          </template>
        </UiNavList>
        <NuxtLink v-else to="/" class="flex min-h-11 items-center px-1 text-sm text-muted hover:text-default" @click="onNavigate">
          Add site
        </NuxtLink>
      </div>
    </template>

    <div v-if="railLinks.length" class="-mx-5 mt-auto shrink-0 border-t border-default px-5 pt-3 pb-2 lg:-mx-3 lg:px-3 lg:pt-2 lg:pb-1">
      <UiNavList :links="railLinks" variant="sidebar" label="Workspace tools" @click="onNavigate" />
    </div>
  </div>
</template>
