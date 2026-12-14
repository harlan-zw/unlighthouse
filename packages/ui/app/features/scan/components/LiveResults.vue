<script setup lang="ts">
import type { RecentRoute } from '~/features/scan/progress-state'
import { toast } from 'vue-sonner'
import { useRouteInspector } from '~/composables/useRouteInspector'
import { executionLayerChipProps, formatAuditDuration, shortRoutePath } from '~/features/scan/riplh'
import { useScanBase } from '~/features/scan/route-context'
import { restrainedScoreColor, restrainedScoreFillColor } from '~/features/scan/score-restraint'
import { useScanStore } from '~/stores/scan'

const store = useScanStore()
const { scoreToLabel } = createScoreColorHelpers()
const { scanId } = useScanBase()
const { openInspect } = useRouteInspector()
const { fmtRelTime: ageLabel } = createFormatters()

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

function dotColor(route: RecentRoute): string {
  if (route.status === 'failed')
    return semanticColors.error.color
  return restrainedScoreFillColor(route.score)
}
</script>

<template>
  <UiCard v-if="store.recentRoutes.length" size="sm" variant="subtle" flush>
    <template #header>
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-3">
          <h2 class="text-label text-dimmed">
            Live results
          </h2>
          <UiTogglePill
            v-if="failedCount > 0"
            v-model="filter"
            size="xs"
            :options="filterOptions"
            label="Filter live results"
          />
        </div>
        <span class="text-xs text-muted tabular-nums">
          {{ displayedRoutes.length }}
        </span>
      </div>
    </template>
    <div class="divide-y divide-default max-h-80 overflow-y-auto">
      <UiTooltip
        v-for="r in displayedRoutes"
        :key="`${r.url}:${r.device ?? ''}:${r.timestamp}`"
        :text="rowTooltip(r)"
        side="top"
        size="lg"
        trigger-as="child"
      >
        <button
          type="button"
          class="flex min-h-11 sm:min-h-0 w-full items-center gap-2 px-3 py-2 sm:px-4 text-left cursor-pointer transition-colors hover:bg-(--ui-hover-bg) focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented"
          :aria-label="`Open ${r.url}`"
          @click="openRoute(r)"
        >
          <span
            class="size-1.5 rounded-full shrink-0"
            :style="{ backgroundColor: dotColor(r) }"
            aria-hidden="true"
          />
          <span class="font-mono text-xs truncate flex-1 min-w-0">{{ shortRoutePath(r.url) }}</span>
          <UiIcon
            v-if="r.device"
            :name="r.device === 'mobile' ? 'smartphone' : 'monitor'"
            class="size-3.5 text-muted shrink-0"
            :aria-label="r.device"
          />
          <UiChip
            v-if="executionLayerChipProps(r.layer)"
            :purpose="executionLayerChipProps(r.layer)!.purpose"
            :status="executionLayerChipProps(r.layer)!.status"
            size="xs"
            mono
            class="shrink-0"
          >
            {{ executionLayerChipProps(r.layer)!.label }}
          </UiChip>
          <span v-if="r.durationMs != null" class="text-xs text-dimmed tabular-nums shrink-0 w-12 text-right">
            {{ formatAuditDuration(r.durationMs) }}
          </span>
          <UiChip v-if="r.status === 'failed'" purpose="status" status="error" size="xs" mono class="shrink-0">
            {{ r.errorCode || 'FAILED' }}
          </UiChip>
          <span v-else class="text-xs tabular-nums shrink-0 w-8 text-right font-bold" :class="restrainedScoreColor(r.score)">
            {{ scoreToLabel(r.score) }}
          </span>
          <span class="text-xs text-muted tabular-nums shrink-0 w-14 text-right">
            {{ ageLabel(r.timestamp) }}
          </span>
        </button>
      </UiTooltip>
    </div>
  </UiCard>
</template>
