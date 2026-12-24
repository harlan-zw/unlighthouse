<script setup lang="ts">
import NewScanModal from '~/features/scan/components/NewScanModal.vue'
import { routeParamString } from '~/features/scan/route-context'
import { originOf, resolveSiteUrl } from '~/features/sites/site-url'
import { useScanStore } from '~/stores/scan'

const route = useRoute()
const colorMode = useColorMode()
const { unlighthouseVersion } = useRuntimeConfig().public
const isStatic = useIsStatic()
const { healthy } = useBackendHealth()
const { openRunScan } = useRunScanModal()
const store = useScanStore()
const { data: sitesData } = useApiQuery('sites.list', () => ({}))
const { data: historyData } = useApiQuery('history.list', () => ({ page: 1, pageSize: 200 }))

// The home screen carries the scan bar, and only one scan can run at a time.
const isHome = computed(() => route.path === '/')
const showRunScan = computed(() => !isStatic && !isHome.value && route.path !== '/scan/new' && !store.isActive)
const siteUrl = computed(() => {
  const siteId = routeParamString(route.params.siteId)
  return siteId
    // A removed site is only in history, which holds the scheme it was scanned with.
    ? resolveSiteUrl(siteId, [
        ...(sitesData.value?.sites ?? []),
        ...(historyData.value?.items ?? []).map(scan => ({ url: originOf(scan.site) ?? scan.site })),
      ])
    : undefined
})
const agentsLink = computed(() => siteUrl.value
  ? {
      path: '/agents',
      query: { site: siteUrl.value },
    }
  : '/agents')
const isDark = computed(() => colorMode.value === 'dark')

function toggleColorMode() {
  colorMode.preference = isDark.value
    ? 'light'
    : 'dark'
}
</script>

<template>
  <div class="min-h-dvh bg-default">
    <a
      href="#main-content"
      class="sr-only focus-visible:not-sr-only focus-visible:fixed focus-visible:top-3 focus-visible:left-3 focus-visible:z-50 focus-visible:rounded-full focus-visible:bg-inverted focus-visible:px-4 focus-visible:py-2 focus-visible:text-sm focus-visible:text-inverted"
    >Skip to content</a>
    <!-- One width for every page, so the header never moves between them. -->
    <div class="mx-auto max-w-[88rem] px-4 sm:px-8">
      <header class="flex items-center justify-between gap-3" :class="isHome ? 'min-h-20' : 'min-h-16'">
        <NuxtLink
          to="/?all=1"
          aria-label="Unlighthouse home"
          class="flex min-h-11 items-center rounded-full focus-visible:outline-2 focus-visible:outline-offset-4 focus-visible:outline-(--ui-text-highlighted)"
        >
          <Brand :compact="!isHome" />
        </NuxtLink>
        <div class="flex items-center gap-1" :class="showRunScan ? '' : '-mr-2.5'">
          <span v-if="isStatic" class="px-2 text-sm text-muted">Offline report</span>
          <span v-else-if="healthy === false" class="flex items-center gap-2 px-2 text-sm text-error" role="status">
            <UiHealthDot health="issues" size="xs" />
            Disconnected
          </span>
          <UiButton
            v-if="!isStatic"
            purpose="quiet"
            :to="agentsLink"
            class="min-h-11 lg:min-h-9"
            :aria-current="route.path === '/agents' ? 'page' : undefined"
          >
            Agents
          </UiButton>
          <UiButton
            purpose="quiet"
            class="min-h-11 min-w-11 justify-center lg:min-h-9 lg:min-w-9"
            :icon="isDark ? 'light' : 'dark'"
            :aria-label="isDark ? 'Switch to light mode' : 'Switch to dark mode'"
            @click="toggleColorMode"
          />
          <UiButton v-if="showRunScan" purpose="cta" size="sm" intensity="subtle" class="ml-1 min-h-11 px-4 lg:min-h-9" @click="openRunScan(siteUrl)">
            Run scan
          </UiButton>
        </div>
      </header>
      <main id="main-content" tabindex="-1" class="pb-16 outline-none">
        <slot />
      </main>
      <footer v-if="isHome" class="flex items-center gap-4 pb-8 text-sm text-muted">
        <span>v{{ unlighthouseVersion }}</span>
        <a
          href="https://github.com/harlan-zw/unlighthouse"
          target="_blank"
          rel="noopener noreferrer"
          class="inline-flex min-h-11 items-center rounded-full hover:text-highlighted focus-visible:outline-2 focus-visible:outline-(--ui-text-highlighted)"
        >GitHub</a>
      </footer>
    </div>
    <NewScanModal v-if="!isStatic" />
  </div>
</template>
