<script setup lang="ts">
import type { SidebarSiteNode } from '~/features/navigation/sidebar-tree'
import {
  buildSidebarSites,
  filterSidebarSites,
  formatSidebarRunTime,
  isSiteExpanded,
} from '~/features/navigation/sidebar-tree'
import { routeParamString } from '~/features/scan/route-context'
import { restrainedScore100Color } from '~/features/scan/score-restraint'
import { useScanStore } from '~/stores/scan'

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const store = useScanStore()
const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()
const { fmtRelTime } = createFormatters()

const siteId = computed(() => routeParamString(route.params.siteId))
const activeScanId = computed(() => routeParamString(route.params.scanId))

const {
  data: sitesData,
  error: sitesError,
  status: sitesStatus,
  refresh: refreshSites,
} = useApiQuery('sites.list', () => ({}))

const {
  data: historyData,
  error: historyError,
  status: historyStatus,
  refresh: refreshHistory,
} = useApiQuery('history.list', () => ({ page: 1, pageSize: 100 }))

watch(
  () => [store.scanId, store.status, store.isFinished] as const,
  ([id, status, finished], [prevId, prevStatus, prevFinished]) => {
    if (id && (id !== prevId || (finished && !prevFinished) || (status !== prevStatus && status === 'paused')))
      void refreshHistory()
  },
)

const sidebarSites = computed(() => buildSidebarSites({
  sites: sitesData.value?.sites ?? [],
  scans: historyData.value?.items ?? [],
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
}))

const searchQuery = ref('')
const showSearch = computed(() => sidebarSites.value.length > 5)
watch(showSearch, (visible) => {
  if (!visible && searchQuery.value)
    searchQuery.value = ''
})

const filteredSites = computed(() => filterSidebarSites(sidebarSites.value, searchQuery.value))

const currentSiteUrl = computed(() => {
  if (!siteId.value)
    return undefined
  const match = sidebarSites.value.find(site => site.slug === siteId.value)
  return match?.url ?? `https://${siteId.value}`
})

const userToggled = ref<Record<string, boolean>>({})

function siteExpanded(site: SidebarSiteNode): boolean {
  return isSiteExpanded({
    slug: site.slug,
    hasRuns: site.runs.length > 0,
    activeSiteId: siteId.value,
    totalSites: sidebarSites.value.length,
    userToggled: userToggled.value,
  })
}

function toggleSite(slug: string) {
  const site = sidebarSites.value.find(item => item.slug === slug)
  if (!site)
    return
  userToggled.value = {
    ...userToggled.value,
    [slug]: !siteExpanded(site),
  }
}

const agentSiteQuery = computed(() => {
  if (siteId.value && currentSiteUrl.value)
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

function liveRunLabel(run: { isPaused: boolean, status: string }): string {
  if (run.isPaused)
    return 'Paused'
  if (run.status === 'discovering')
    return 'Discovering'
  if (run.status === 'starting')
    return 'Starting'
  return 'Scanning'
}

function onNavigate() {
  emit('navigate')
}

function handleRunScan() {
  onNavigate()
  openRunScan(currentSiteUrl.value)
}

function retryLoad() {
  void refreshSites()
  void refreshHistory()
}
</script>

<template>
  <div class="flex h-full min-h-0 flex-col gap-3 lg:[&_nav]:space-y-0 lg:[&_nav_a]:py-1 lg:[&_nav_a]:text-[13px]">
    <!-- Top quick actions -->
    <div v-if="!isStatic || sidebarSites.length > 1 || showSearch" class="shrink-0 space-y-2">
      <div v-if="!isStatic || sidebarSites.length > 1" class="flex items-center gap-2">
        <div v-if="!isStatic" class="min-w-0 flex-1">
          <UiButton
            purpose="secondary"
            size="xs"
            icon="radar"
            block
            class="min-h-11 lg:min-h-8 justify-center"
            @click="handleRunScan"
          >
            Run scan
          </UiButton>
        </div>
        <NuxtLink
          v-if="sidebarSites.length > 1"
          to="/?all=1"
          :aria-current="route.path === '/' ? 'page' : undefined"
          class="inline-flex min-h-11 lg:min-h-8 shrink-0 items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
          :class="[
            isStatic ? 'w-full' : '',
            route.path === '/'
              ? 'bg-elevated text-highlighted font-medium'
              : 'text-muted hover:text-highlighted hover:bg-elevated',
          ]"
          @click="onNavigate"
        >
          <UiIcon name="layout" class="size-3.5 shrink-0" aria-hidden="true" />
          <span>All sites</span>
        </NuxtLink>
      </div>

      <UiInput
        v-if="showSearch"
        v-model="searchQuery"
        name="sidebar-site-search"
        type="search"
        icon="search"
        size="xs"
        placeholder="Search sites"
        aria-label="Search sites"
        autocomplete="off"
        :ui="{ base: 'min-h-11 lg:min-h-8' }"
      />
    </div>

    <!-- Scrollable Sites & recent runs -->
    <div class="flex min-h-0 flex-1 flex-col gap-1">
      <span class="shrink-0 px-1 text-xs font-medium text-dimmed dark:text-muted">Sites</span>

      <div class="min-h-0 flex-1 overflow-y-auto overflow-x-hidden scroll-overlay space-y-1 pr-0.5">
        <div v-if="(sitesError || historyError) && !sidebarSites.length" class="space-y-2 px-1 py-1 text-sm text-error" role="alert">
          <p class="text-xs">
            Can't reach the scan host
          </p>
          <UiButton purpose="quiet" size="xs" icon="refresh" @click="retryLoad">
            Retry
          </UiButton>
        </div>

        <div v-else-if="(sitesStatus === 'pending' || historyStatus === 'pending') && !sidebarSites.length" class="space-y-2 px-1 py-1">
          <UiSkeleton class="h-8 w-full" />
          <UiSkeleton class="h-8 w-full" />
        </div>

        <NuxtLink
          v-else-if="!sidebarSites.length"
          to="/"
          class="flex min-h-11 lg:min-h-8 items-center rounded-md px-2 text-sm text-muted hover:bg-elevated hover:text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
          @click="onNavigate"
        >
          Add site
        </NuxtLink>

        <div v-else-if="!filteredSites.length" class="space-y-1 px-1 py-2">
          <p class="text-xs text-muted">
            No matching sites
          </p>
          <UiButton purpose="quiet" size="xs" @click="searchQuery = ''">
            Clear filter
          </UiButton>
        </div>

        <nav v-else aria-label="Sites and recent runs" class="space-y-1">
          <div v-for="site in filteredSites" :key="site.key" class="space-y-0.5">
            <div class="flex items-center gap-1">
              <button
                v-if="site.runs.length"
                type="button"
                class="flex size-11 lg:size-6 shrink-0 items-center justify-center rounded-md text-dimmed transition-colors hover:bg-elevated hover:text-default cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :aria-expanded="siteExpanded(site)"
                :aria-label="siteExpanded(site) ? `Collapse runs for ${site.name}` : `Expand runs for ${site.name}`"
                @click="toggleSite(site.slug)"
              >
                <UiIcon
                  name="chevron-right"
                  class="size-3.5 transition-transform duration-150"
                  :class="siteExpanded(site) ? 'rotate-90' : ''"
                  aria-hidden="true"
                />
              </button>
              <span v-else class="size-11 lg:size-6 shrink-0" aria-hidden="true" />

              <NuxtLink
                :to="site.to"
                :aria-current="siteId === site.slug && !activeScanId ? 'page' : undefined"
                class="flex min-h-11 lg:min-h-7 min-w-0 flex-1 items-center gap-2 rounded-md px-1.5 py-1 text-sm lg:text-[13px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="siteId === site.slug && !activeScanId
                  ? 'bg-elevated text-highlighted font-medium'
                  : siteId === site.slug
                    ? 'text-highlighted font-medium hover:bg-elevated'
                    : 'text-default hover:text-highlighted hover:bg-elevated'"
                @click="onNavigate"
              >
                <UiFavicon :domain="site.slug" :size="14" decorative class="shrink-0" />
                <span class="min-w-0 flex-1 truncate">{{ site.name }}</span>
                <span
                  v-if="site.latestScore != null"
                  class="ml-auto shrink-0 text-xs tabular-nums"
                  :class="restrainedScore100Color(site.latestScore, 'text-default')"
                >
                  {{ site.latestScore }}
                </span>
              </NuxtLink>
            </div>

            <div
              v-if="site.runs.length && siteExpanded(site)"
              class="ml-5 lg:ml-3 border-l border-default pl-2 py-0.5 space-y-0.5"
            >
              <NuxtLink
                v-for="run in site.runs"
                :key="run.scanId"
                :to="run.to"
                :aria-current="activeScanId === run.scanId ? 'page' : undefined"
                class="flex min-h-11 lg:min-h-7 items-center gap-1.5 rounded-md px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                :class="activeScanId === run.scanId
                  ? 'bg-elevated text-highlighted font-medium'
                  : 'text-muted hover:text-default hover:bg-elevated/60'"
                @click="onNavigate"
              >
                <template v-if="run.isLive || run.isPaused">
                  <span class="relative flex size-1.5 shrink-0" aria-hidden="true">
                    <span
                      v-if="run.isLive"
                      class="absolute inline-flex size-full motion-safe:animate-ping rounded-full bg-success opacity-75"
                    />
                    <span
                      class="relative inline-flex size-1.5 rounded-full"
                      :class="run.isPaused ? 'bg-warning' : 'bg-success'"
                    />
                  </span>
                  <span class="min-w-0 flex-1 truncate">
                    {{ liveRunLabel(run) }}
                  </span>
                  <span v-if="run.livePercent != null" class="ml-auto shrink-0 tabular-nums text-highlighted">
                    {{ run.livePercent }}%
                  </span>
                </template>

                <template v-else>
                  <span class="min-w-0 flex-1 truncate">
                    {{ formatSidebarRunTime(run.startedAt, fmtRelTime) }}
                  </span>
                  <UiIcon
                    v-if="site.hasMultipleDevices"
                    :name="run.multiDevice ? 'layers' : run.device === 'desktop' ? 'monitor' : 'smartphone'"
                    class="size-3 shrink-0 text-dimmed"
                    :aria-label="run.multiDevice ? 'Mobile and desktop' : run.device"
                  />
                  <span
                    v-if="run.isFailed"
                    class="ml-auto inline-flex shrink-0 items-center gap-1 text-[11px] text-error"
                  >
                    <span class="size-1.5 rounded-full bg-error" aria-hidden="true" />
                    Failed
                  </span>
                  <span
                    v-else-if="run.score != null"
                    class="ml-auto shrink-0 tabular-nums"
                    :class="restrainedScore100Color(run.score, 'text-default')"
                  >
                    {{ run.score }}
                  </span>
                  <span
                    v-else-if="run.status === 'cancelled'"
                    class="ml-auto shrink-0 text-[11px] text-dimmed"
                  >
                    Cancelled
                  </span>
                </template>
              </NuxtLink>

              <NuxtLink
                v-if="site.hasMoreRuns"
                :to="site.to"
                class="flex min-h-11 lg:min-h-6 items-center rounded-md px-2 py-1 text-xs text-dimmed hover:text-highlighted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                @click="onNavigate"
              >
                All {{ site.totalRuns }} scans
              </NuxtLink>
            </div>
          </div>
        </nav>
      </div>
    </div>

    <!-- Bottom footer rail -->
    <div v-if="railLinks.length" class="-mx-5 mt-auto shrink-0 border-t border-default px-5 pt-2 pb-1 lg:-mx-3 lg:px-3 lg:pt-2 lg:pb-0">
      <UiNavList :links="railLinks" variant="sidebar" label="Workspace tools" @click="onNavigate" />
    </div>
  </div>
</template>
