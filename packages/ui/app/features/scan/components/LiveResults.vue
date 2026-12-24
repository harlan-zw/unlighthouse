<script setup lang="ts">
import type { RecentRoute } from '~/features/scan/progress-state'
import { toast } from 'vue-sonner'
import { useRouteInspector } from '~/composables/useRouteInspector'
import { shortRoutePath } from '~/features/scan/riplh'
import { useScanBase } from '~/features/scan/route-context'
import { restrainedScoreColor } from '~/features/scan/score-restraint'
import { useScanStore } from '~/stores/scan'

const store = useScanStore()
const { scoreToLabel } = createScoreColorHelpers()
const { scanId } = useScanBase()
const { openInspect } = useRouteInspector()

/** Enough to see the scan move. The Routes page has the rest. */
const VISIBLE = 10
const filter = ref<'all' | 'failed'>('all')
const failedCount = computed(() => store.recentRoutes.filter(r => r.status === 'failed').length)
watch(failedCount, (count) => {
  if (count === 0 && filter.value === 'failed')
    filter.value = 'all'
})

const filterOptions = computed(() => [
  { value: 'all' as const, label: 'All' },
  { value: 'failed' as const, label: `Failed (${failedCount.value})` },
])

const displayedRoutes = computed(() => filter.value === 'failed'
  ? store.recentRoutes.filter(r => r.status === 'failed')
  : store.recentRoutes)

function openRoute(route: RecentRoute) {
  const path = shortRoutePath(route.url)
  if (route.status === 'failed' && route.errorCode !== 'RUNTIME_ERROR') {
    toast.error(route.errorCode || 'Route audit failed', {
      description: route.errorMessage || `${path} failed during audit.`,
    })
    return
  }
  const siblings = displayedRoutes.value
    .filter(item => !(item.status === 'failed' && item.errorCode !== 'RUNTIME_ERROR'))
    .map(item => ({
      path: shortRoutePath(item.url),
      url: item.url,
      device: item.device ?? undefined,
    }))
  openInspect({
    scanId: scanId.value,
    path,
    url: route.url,
    device: route.device ?? undefined,
    siblings,
  })
}

function rowTooltip(route: RecentRoute): string {
  if (route.status === 'failed' && route.errorMessage)
    return `${route.url} (${route.errorMessage})`
  return route.url
}
</script>

<template>
  <section v-if="store.recentRoutes.length" aria-labelledby="live-results">
    <div class="flex min-h-9 items-center justify-between gap-3">
      <h2 id="live-results" class="text-heading text-highlighted">
        Just audited
      </h2>
      <UiTogglePill
        v-if="failedCount > 0"
        v-model="filter"
        size="xs"
        :options="filterOptions"
        label="Filter live results"
      />
    </div>
    <TransitionGroup tag="ul" name="ul-live" class="relative mt-2 divide-y divide-default border-t border-default">
      <li v-for="r in displayedRoutes.slice(0, VISIBLE)" :key="`${r.url}:${r.device ?? ''}:${r.timestamp}`">
        <button
          type="button"
          class="flex min-h-11 w-full cursor-pointer items-center gap-4 px-1 text-left transition-colors hover:bg-(--ui-hover-bg) focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-(--ui-text-highlighted)"
          :title="rowTooltip(r)"
          :aria-label="`Open ${r.url}`"
          @click="openRoute(r)"
        >
          <span class="min-w-0 flex-1 truncate font-mono text-sm text-default">{{ shortRoutePath(r.url) }}</span>
          <UiIcon
            v-if="r.device"
            :name="r.device === 'mobile' ? 'smartphone' : 'monitor'"
            class="size-4 shrink-0 text-muted"
            :aria-label="r.device"
          />
          <span v-if="r.status === 'failed'" class="shrink-0 text-sm text-error">{{ r.errorCode || 'Failed' }}</span>
          <span v-else class="text-site w-10 shrink-0 text-right text-base!" :class="restrainedScoreColor(r.score)">{{ scoreToLabel(r.score) }}</span>
        </button>
      </li>
    </TransitionGroup>
  </section>
</template>

<style scoped>
.ul-live-enter-active,
.ul-live-move {
  transition:
    transform 200ms var(--ease-standard),
    opacity 200ms var(--ease-standard);
}

.ul-live-enter-from {
  opacity: 0;
  transform: translateY(-0.5rem);
}

.ul-live-leave-active {
  display: none;
}

@media (prefers-reduced-motion: reduce) {
  .ul-live-enter-active,
  .ul-live-move {
    transition: none;
  }
}
</style>
