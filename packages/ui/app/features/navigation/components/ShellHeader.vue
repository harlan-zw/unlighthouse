<script setup lang="ts">
import { useUiAppShellNav } from '#layers/design-system/app/composables/useAppShellNav'
import { routeParamString } from '~/features/scan/route-context'
import { resolveSiteUrl } from '~/features/sites/site-url'
import { siteSlug } from '~/utils/site'

const nav = useUiAppShellNav()
const route = useRoute()
const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()

const siteId = computed(() => routeParamString(route.params.siteId))
const inSite = computed(() => Boolean(siteId.value))

const { data: sitesData } = useApiQuery('sites.list', () => ({}))
const sites = computed(() => sitesData.value?.sites ?? [])

const brandTo = computed(() => {
  if (sites.value.length > 1)
    return '/?all=1'
  if (sites.value.length === 1)
    return `/sites/${encodeURIComponent(siteSlug(sites.value[0]!.url))}`
  return siteId.value
    ? `/sites/${encodeURIComponent(siteId.value)}`
    : '/?all=1'
})

const currentSiteUrl = computed(() =>
  siteId.value
    ? resolveSiteUrl(siteId.value, sites.value)
    : undefined,
)

const section = computed(() => {
  if (route.path === '/agents')
    return 'Agents'
  if (route.path === '/scan/new')
    return 'Run scan'
  return 'Sites'
})
</script>

<template>
  <header class="z-20 flex min-h-12 shrink-0 items-center justify-between gap-2 border-b border-default bg-default px-3 sm:px-4 lg:hidden">
    <div class="flex min-w-0 items-center gap-2">
      <UiButton
        v-if="nav"
        purpose="quiet"
        icon="menu"
        class="-ml-1 min-h-11 min-w-11 justify-center lg:hidden"
        aria-label="Open navigation menu"
        @click="nav.openNav()"
      />
      <NuxtLink
        :to="brandTo"
        aria-label="Unlighthouse home"
        class="flex min-h-11 items-center rounded-md px-1 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
      >
        <Brand size="sm" />
      </NuxtLink>
      <template v-if="!inSite">
        <span class="text-dimmed shrink-0" aria-hidden="true">/</span>
        <span class="truncate text-sm font-semibold text-highlighted">{{ section }}</span>
      </template>
    </div>

    <div class="flex shrink-0 items-center gap-1">
      <NuxtLink
        v-if="inSite && sites.length > 1"
        to="/?all=1"
        class="inline-flex min-h-11 items-center rounded-md px-2 text-xs text-muted hover:text-highlighted transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
      >
        All sites
      </NuxtLink>
      <UiButton
        v-if="!isStatic"
        purpose="quiet"
        icon="radar"
        aria-label="Run scan"
        class="min-h-11 min-w-11 justify-center"
        @click="openRunScan(currentSiteUrl)"
      />
    </div>
  </header>
</template>
