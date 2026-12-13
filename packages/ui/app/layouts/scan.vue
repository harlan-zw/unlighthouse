<script setup lang="ts">
import RouteInspectSlideover from '~/features/scan/components/RouteInspectSlideover.vue'
import ScanActions from '~/features/scan/components/ScanActions.vue'
import { optionalScanId, useScanBase } from '~/features/scan/route-context'
import { useScanStore } from '~/stores/scan'

useScanSubscription()

const route = useRoute()
const store = useScanStore()
const { scanBase } = useScanBase()
const isStatic = useIsStatic()

const routeScanId = computed(() => optionalScanId(route.params.scanId))
const matchesCurrentScan = computed(() => Boolean(routeScanId.value && store.scanId === routeScanId.value))
const isActiveOrPaused = computed(() => matchesCurrentScan.value && (store.isActive || store.status === 'paused'))
const isOverview = computed(() => /^\/sites\/[^/]+\/scans\/[^/]+(?:\/overview)?$/.test(route.path.replace(/\/$/, '')))
const showLiveBar = computed(() => !isStatic && isActiveOrPaused.value && !isOverview.value)
const progressLabel = computed(() => store.total > 0
  ? `${store.scanned}/${store.total}`
  : `${store.scanned} audited`)
const overviewHref = computed(() => {
  const device = route.query.device === 'mobile' || route.query.device === 'desktop'
    ? `?device=${route.query.device}`
    : ''
  return `${scanBase.value}${device}`
})
</script>

<template>
  <div class="space-y-4">
    <div
      v-if="showLiveBar"
      role="status"
      aria-live="polite"
      class="flex flex-wrap items-center justify-between gap-2 rounded-lg border px-3 py-1.5 text-xs"
      :class="store.status === 'paused' ? 'border-warning/30 bg-warning/5' : 'border-info/30 bg-info/5'"
    >
      <NuxtLink :to="overviewHref" class="flex min-w-0 items-center gap-2 hover:underline">
        <span class="relative flex size-2 shrink-0">
          <span
            v-if="store.isActive"
            class="absolute inline-flex size-full motion-safe:animate-ping rounded-full bg-info opacity-75"
          />
          <span
            class="relative inline-flex size-2 rounded-full"
            :class="store.status === 'paused' ? 'bg-warning' : 'bg-info'"
          />
        </span>
        <span class="font-medium capitalize text-default">{{ store.status }}</span>
        <span class="text-muted">·</span>
        <span class="tabular-nums text-muted">{{ progressLabel }}</span>
        <span class="text-muted">·</span>
        <span class="font-medium tabular-nums text-default">{{ store.percent }}%</span>
      </NuxtLink>

      <ScanActions />
    </div>

    <slot />
    <RouteInspectSlideover />
  </div>
</template>
