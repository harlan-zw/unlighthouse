<script setup lang="ts">
import { ICON_ROLES } from '#layers/design-system/shared/icons'
import SidebarNavSection from '~/features/navigation/components/SidebarNavSection.vue'
import SidebarSiteBar from '~/features/navigation/components/SidebarSiteBar.vue'
import { scanLinkPath } from '~/features/scan/scan-links'
import { originOf } from '~/features/sites/site-url'
import { siteSlug } from '~/utils/site'

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const isStatic = useIsStatic()
const siteId = computed(() => route.params.siteId as string | undefined)
const scanId = computed(() => route.params.scanId as string | undefined)
const inSite = computed(() => Boolean(siteId.value))
const inScan = computed(() => Boolean(scanId.value && siteId.value))

const { data: sitesData, error: sitesError, status: sitesStatus, refresh: refreshSites } = useApiQuery('sites.list', () => ({}))
const sites = computed(() => sitesData.value?.sites ?? [])
const currentSite = computed(() => sites.value.find(site => siteSlug(site.url) === siteId.value))

// Registered sites query their own latest scan; unregistered/http origins fall back to history matches.
const { data: latestScanData } = useApiQuery(
  'history.list',
  () => currentSite.value
    ? { site: currentSite.value.url, page: 1, pageSize: 1 }
    : { page: 1, pageSize: 200 },
  {
    enabled: computed(() => inSite.value && (!inScan.value || !currentSite.value)),
  },
)
const matchingHistoryScan = computed(() => (latestScanData.value?.items ?? []).find(item => siteSlug(item.site) === siteId.value))
const currentSiteUrl = computed(() => currentSite.value?.url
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
    to: '/',
    icon: 'layout',
    active: (path: string) => path === '/',
  },
  ...(!isStatic
    ? [
        { label: 'Run scan', to: '/scan/new', icon: 'add' },
      ]
    : []),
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
        {
          label: 'Run scan',
          to: `/scan/new?url=${encodeURIComponent(currentSiteUrl.value)}`,
          icon: 'add',
        },
      ]
    : []),
])

const topScanLinks = computed(() => [
  {
    label: 'Overview',
    to: scanLinkPath(encodedSiteId.value, scanId.value || ''),
    icon: 'layout',
    active: () => scanSeg.value === 'overview',
  },
  {
    label: 'Routes',
    to: `${scanBase.value}/routes`,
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
const packLinks = computed(() => [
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
    label: pack.ui.tab,
    to: `${scanBase.value}/packs/${pack.name}`,
    icon: pack.ui.icon && pack.ui.icon in ICON_ROLES
      ? pack.ui.icon
      : 'archive',
    active: () => route.params.pack === pack.name,
  })))

const compareLinks = computed(() => isStatic
  ? []
  : [
      {
        label: 'Compare scans',
        to: `/sites/${encodedSiteId.value}/compare?current=${scanId.value}`,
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

const railLinks = computed(() => [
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
</script>

<template>
  <!-- Matches nuxtseo.com ProSidebar density + pinned/section/bottom-rail structure -->
  <div class="flex min-h-full flex-col gap-3 lg:[&_nav]:space-y-0 lg:[&_nav_a]:py-1 lg:[&_nav_a]:text-[13px]">
    <template v-if="inSite">
      <div class="shrink-0">
        <SidebarSiteBar @navigate="onNavigate" />
        <UiNavList v-if="!inScan" :links="siteOnlyLinks" variant="sidebar" tone="default" label="Site navigation" @click="onNavigate" />
      </div>

      <template v-if="inScan">
        <div class="shrink-0 space-y-1.5">
          <div class="flex items-center justify-between px-1">
            <span class="text-xs font-medium text-dimmed dark:text-muted">Scan</span>
            <span class="font-mono text-[11px] text-dimmed">{{ scanId?.slice(0, 8) }}</span>
          </div>
          <UiNavList :links="topScanLinks" variant="sidebar" tone="default" label="Scan navigation" @click="onNavigate" />
        </div>

        <SidebarNavSection
          v-if="packLinks.length"
          group-id="packs"
          label="Packs"
          :links="packLinks"
          @navigate="onNavigate"
        />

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
      <UiNavList :links="nav" variant="sidebar" tone="default" class="shrink-0" label="Primary navigation" @click="onNavigate" />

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

    <div class="-mx-5 mt-auto shrink-0 border-t border-default px-5 pt-3 pb-2 lg:-mx-3 lg:px-3 lg:pt-2 lg:pb-1">
      <UiNavList :links="railLinks" variant="sidebar" label="Workspace tools" @click="onNavigate" />
    </div>
  </div>
</template>
