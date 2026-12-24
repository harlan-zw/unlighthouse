<script setup lang="ts">
import type { OverviewReport } from '@unlighthouse/contracts/packs'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { computed, h } from 'vue'
import { NuxtLink, UiIcon, UiTableDash, UiTableMetricCell, UiTooltip } from '#components'
import { shouldOpenInSlideover } from '~/composables/useRouteInspector'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'
import { scoreMetricStatus } from '~/features/scan/score-restraint'

const props = defineProps<{
  summary?: OverviewReport
  scanId?: string
  scanBase: string
  device?: 'mobile' | 'desktop'
  hasMultipleDevices?: boolean
  loading: boolean
}>()

const route = useRoute()
const router = useRouter()
const { openInspect } = useRouteInspector()
type WorstRoute = OverviewReport['worstRoutes'][number]

function formatScoreDisplay(score: number | null | undefined): string | null {
  return score == null
    ? null
    : String(Math.round(score * 100))
}

const resolvedScanId = computed(() => props.scanId || routeParamString(route.params.scanId) || '')
const routes = computed(() => props.summary?.worstRoutes ?? [])
const showCategoryColumn = computed(() => routes.value.some(r => r.category != null))

const CATEGORY_LABELS: Record<string, string> = {
  'performance': 'Performance',
  'accessibility': 'Accessibility',
  'seo': 'SEO',
  'best-practices': 'Best Practices',
  'agentic-browsing': 'Agentic Browsing',
}

const routeSiblings = computed(() =>
  routes.value.map(entry => ({
    path: overviewRoutePath(entry.url),
    url: entry.url,
    device: entry.device ?? props.device ?? undefined,
  })),
)

function inspectWorstRoute(entry: WorstRoute) {
  if (!resolvedScanId.value) {
    const path = overviewRoutePath(entry.url)
    const device = entry.device ?? props.device
    void router.push(scanRouteLink(props.scanBase, path, device, entry.url))
    return
  }
  openInspect({
    scanId: resolvedScanId.value,
    path: overviewRoutePath(entry.url),
    url: entry.url,
    device: entry.device ?? props.device ?? undefined,
    siblings: routeSiblings.value,
  })
}

const showDeviceColumn = computed(() => {
  if (props.device)
    return false
  if (props.hasMultipleDevices)
    return true
  return new Set(routes.value.map(r => r.device).filter(Boolean)).size > 1
})

const routeColumns = computed<UiTableColumn<WorstRoute>[]>(() => {
  const cols: UiTableColumn<WorstRoute>[] = [
    {
      accessorKey: 'url',
      header: 'Route',
      cellClass: 'max-w-[10.5rem] sm:max-w-md lg:max-w-0 lg:w-full',
      cell: ({ row }) => {
        const entry = row.original
        const path = overviewRoutePath(entry.url)
        const device = entry.device ?? props.device
        return h(UiTooltip, { text: entry.url, triggerAs: 'child' }, {
          default: () => h(NuxtLink, {
            'to': scanRouteLink(props.scanBase, path, device, entry.url),
            'aria-label': `View report for ${entry.url}${device
              ? ` (${device})`
              : ''}`,
            'class': 'flex min-h-11 lg:min-h-0 min-w-0 items-center rounded-md font-mono text-sm text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented',
            'onClick': (event: MouseEvent) => {
              if (shouldOpenInSlideover(event)) {
                event.preventDefault()
                inspectWorstRoute(entry)
              }
            },
          }, {
            default: () => h('span', { class: 'truncate' }, path),
          }),
        })
      },
    },
  ]
  // A column where every row says the same thing tells the reader nothing.
  if (showCategoryColumn.value && new Set(routes.value.map(row => row.category)).size > 1) {
    cols.push({
      accessorKey: 'category',
      header: 'Lowest category',
      visibleFrom: 'sm',
      cell: ({ row }) => row.original.category
        ? h('span', { class: 'text-sm text-muted' }, CATEGORY_LABELS[row.original.category] ?? row.original.category)
        : h(UiTableDash),
    })
  }
  if (showDeviceColumn.value) {
    cols.push({
      accessorKey: 'device',
      header: () => h('span', { class: 'sr-only' }, 'Device'),
      cell: ({ row }) => {
        const device = row.original.device ?? props.device
        return device
          ? h(UiIcon, {
              'name': device === 'mobile'
                ? 'smartphone'
                : 'monitor',
              'class': 'size-4 text-muted',
              'role': 'img',
              'aria-label': device === 'mobile'
                ? 'Mobile'
                : 'Desktop',
            })
          : h(UiTableDash)
      },
    })
  }
  cols.push({
    accessorKey: 'score',
    header: 'Score',
    numeric: true,
    cell: ({ row }) => h(UiTableMetricCell, {
      value: row.original.score,
      display: formatScoreDisplay(row.original.score),
      status: scoreMetricStatus(row.original.score),
      indicator: 'dot',
    }),
  })
  return cols
})
</script>

<template>
  <section class="min-w-0" aria-label="Scan rankings">
    <UiCard class="min-w-0 max-w-full" size="sm" flush title="Lowest overall scores">
      <div v-if="!summary" class="p-3 sm:p-4">
        <UiLoadingState :rows="3" />
      </div>
      <div v-else class="relative" :aria-busy="loading">
        <UiRefreshHairline v-if="loading" />
        <UiTable
          v-if="routes.length"
          size="sm"
          :columns="routeColumns"
          :data="routes"
          :row-id="row => `${row.url}:${row.device}`"
          row-clickable
          label="Lowest overall scores"
          disable-pagination
          class="min-w-0 max-w-full"
          :class="loading && 'opacity-60 transition-opacity'"
          @row-click="inspectWorstRoute"
        />
        <UiEmptyState v-else icon="search-x" title="No scored routes in this view." compact />
      </div>
    </UiCard>
  </section>
</template>
