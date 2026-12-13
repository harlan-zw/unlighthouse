<script setup lang="ts">
import type { OverviewReport } from '@unlighthouse/contracts/packs'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { computed, h } from 'vue'
import { NuxtLink, UiTooltip } from '#components'
import { formatNumber } from '#layers/design-system/app/composables/formatting'
import { shouldOpenInSlideover } from '~/composables/useRouteInspector'
import { createScoreColorHelpers } from '~/composables/useScoreColor'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'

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
const { scoreToColor, scoreToLabel } = createScoreColorHelpers()
type WorstRoute = OverviewReport['worstRoutes'][number]
type TemplateGroup = OverviewReport['templateGroups'][number]

const resolvedScanId = computed(() => props.scanId || routeParamString(route.params.scanId) || '')
const routes = computed(() => props.summary?.worstRoutes ?? [])
const groups = computed(() => props.summary?.templateGroups ?? [])
const showTemplates = computed(() => Boolean(props.summary) && groups.value.length >= 2)
const showCategoryColumn = computed(() => !showTemplates.value && routes.value.some(r => r.category != null))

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

function templateRouteDestination(group: TemplateGroup) {
  const query: Record<string, string> = {
    template: group.routeName ?? '__unmatched__',
  }
  if (props.device)
    query.device = props.device
  return {
    path: `${props.scanBase}/routes`,
    query,
  }
}

function openTemplateGroup(group: TemplateGroup) {
  void router.push(templateRouteDestination(group))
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
      cellClass: showTemplates.value ? 'max-w-[10.5rem] sm:max-w-44' : 'max-w-[10.5rem] sm:max-w-md lg:max-w-xl',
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
            'class': 'flex min-h-11 lg:min-h-0 min-w-0 items-center rounded-md font-mono text-sm text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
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
  if (showCategoryColumn.value) {
    cols.push({
      accessorKey: 'category',
      header: 'Lowest category',
      visibleFrom: 'sm',
      cell: ({ row }) => h('span', { class: 'text-sm text-muted' }, row.original.category
        ? (CATEGORY_LABELS[row.original.category] ?? row.original.category)
        : '—'),
    })
  }
  if (showDeviceColumn.value) {
    cols.push({
      accessorKey: 'device',
      header: 'Device',
      cell: ({ row }) => h('span', { class: 'text-sm text-muted capitalize' }, row.original.device ?? props.device ?? 'Unknown device'),
    })
  }
  cols.push({
    accessorKey: 'score',
    header: 'Score',
    align: 'right',
    cell: ({ row }) => h('span', { class: `text-sm tabular-nums font-semibold ${scoreToColor(row.original.score)}` }, scoreToLabel(row.original.score)),
  })
  return cols
})

const groupColumns: UiTableColumn<TemplateGroup>[] = [
  {
    accessorKey: 'routeName',
    header: 'Template',
    cellClass: 'max-w-44',
    cell: ({ row }) => h(UiTooltip, { text: row.original.routeName ?? 'Unmatched routes', triggerAs: 'child' }, {
      default: () => h(NuxtLink, {
        to: templateRouteDestination(row.original),
        class: 'block truncate font-mono text-sm text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary',
      }, {
        default: () => row.original.routeName ?? 'Unmatched routes',
      }),
    }),
  },
  {
    accessorKey: 'routes',
    header: 'URL/device entries',
    align: 'right',
    cell: ({ row }) => h('span', { class: 'text-sm tabular-nums' }, formatNumber(row.original.routes)),
  },
  {
    accessorKey: 'avgScore',
    header: 'Overall score',
    align: 'right',
    cell: ({ row }) => h('span', { class: `text-sm tabular-nums font-semibold ${scoreToColor(row.original.avgScore)}` }, scoreToLabel(row.original.avgScore)),
  },
]
</script>

<template>
  <section class="min-w-0 space-y-4" aria-label="Scan rankings">
    <div class="grid min-w-0 grid-cols-1 gap-4" :class="showTemplates ? 'xl:grid-cols-2' : ''">
      <UiCard class="min-w-0 max-w-full" size="sm" flush title="Lowest overall scores">
        <template #actions>
          <UiHelpLabel
            text="Top 5"
            tooltip="Up to 5 audited URL/device entries, ranked by overall score (average of Performance, Accessibility, SEO, and Best Practices)."
          />
        </template>
        <div v-if="!summary" class="p-3 sm:p-4">
          <UiLoadingState :rows="3" />
        </div>
        <template v-else>
          <p v-if="loading" role="status" class="px-3 pt-3 sm:px-4 text-sm text-muted">
            Loading results...
          </p>
          <UiTable
            v-if="routes.length"
            size="sm"
            :columns="routeColumns"
            :data="routes"
            :row-id="row => `${row.url}:${row.device}`"
            row-clickable
            label="Lowest overall scores"
            disable-pagination
            class="min-w-0 max-w-full overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
            tabindex="0"
            role="region"
            aria-label="Lowest overall scores"
            @row-click="inspectWorstRoute"
          />
          <p v-else class="p-4 text-sm text-muted">
            No scored routes in this view.
          </p>
        </template>
      </UiCard>

      <UiCard v-if="showTemplates" class="min-w-0 max-w-full" size="sm" flush title="Template groups">
        <template #actions>
          <UiHelpLabel
            text="Top 5"
            tooltip="Up to 5 groups, ranked by average overall score."
          />
        </template>
        <p v-if="loading" role="status" class="px-3 pt-3 sm:px-4 text-sm text-muted">
          Loading results...
        </p>
        <UiTable
          v-if="groups.length"
          size="sm"
          :columns="groupColumns"
          :data="groups"
          :row-id="row => row.routeName ?? 'unmatched'"
          row-clickable
          label="Template groups"
          disable-pagination
          class="min-w-0 max-w-full overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          tabindex="0"
          role="region"
          aria-label="Template groups"
          @row-click="openTemplateGroup"
        />
      </UiCard>
    </div>
  </section>
</template>
