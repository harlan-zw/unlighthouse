<script setup lang="ts">
import type { SeoReport } from '@unlighthouse/contracts/packs'
import type { UiStatProps } from '#layers/design-system/app/shared/stat'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { SeoReportSchema } from '@unlighthouse/contracts/packs'
import { h } from 'vue'
import { NuxtLink, UiFavicon, UiStatusBadge, UiTableMetricCell, UiTooltip } from '#components'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import ReportCoverage from '~/features/scan/components/ReportCoverage.vue'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'
import { formatDisplayUrl } from '~/utils/site-url'

const props = defineProps<{ report: unknown, scanBase?: string }>()

const route = useRoute()
const { openInspect } = useRouteInspector()
const { affectedRouteLink } = useAffectedRouteLinks(() => props.scanBase)
const scanId = computed(() => routeParamString(route.params.scanId) ?? '')
const activeDevice = computed(() =>
  route.query.device === 'mobile' || route.query.device === 'desktop'
    ? route.query.device
    : undefined,
)

const report = computed(() => SeoReportSchema.parse(props.report))

const stats = computed<UiStatProps[]>(() => [
  {
    title: 'Crawlable',
    value: report.value.crawlabilityPercent ?? 'Unavailable',
    suffix: report.value.crawlabilityPercent == null
      ? ''
      : '%',
    animatedValue: false,
  },
  {
    title: 'Passing',
    value: report.value.passingCrawlabilityRoutes,
    animatedValue: false,
  },
  {
    title: 'Failing',
    value: report.value.failingCrawlabilityRoutes,
    valueClass: report.value.failingCrawlabilityRoutes > 0
      ? 'text-error'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Unavailable',
    value: report.value.unknownCrawlabilityRoutes,
    animatedValue: false,
  },
])

type RouteCheckRow = SeoReport['routeChecks'][number]

function routePathFromUrl(url: string): string {
  try {
    return overviewRoutePath(url)
  }
  catch {
    return url
  }
}

function linkForUrl(url: string): string | undefined {
  return affectedRouteLink(url) ?? (props.scanBase
    ? scanRouteLink(props.scanBase, routePathFromUrl(url), activeDevice.value, url.startsWith('http')
        ? url
        : undefined)
    : undefined)
}

function resolveTarget(url: string) {
  const link = linkForUrl(url)
  const parsed = link
    ? targetFromScanRouteLink(link, scanId.value)
    : null
  if (parsed)
    return parsed
  if (!scanId.value)
    return null
  return {
    scanId: scanId.value,
    path: routePathFromUrl(url),
    url: url.startsWith('http')
      ? url
      : undefined,
    device: activeDevice.value,
  }
}

function inspectRouteCheck(row: RouteCheckRow) {
  const target = resolveTarget(row.url)
  if (!target)
    return
  const siblings = report.value.routeChecks
    .map(entry => resolveTarget(entry.url))
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  openInspect({
    ...target,
    siblings: siblings.length ? siblings : undefined,
  })
}

const routeCheckColumns: UiTableColumn<RouteCheckRow>[] = [
  {
    accessorKey: 'url',
    header: 'URL',
    headClass: 'min-w-[14rem]',
    cell: ({ row }) => {
      const to = linkForUrl(row.original.url)
      const displayUrl = formatDisplayUrl(row.original.url)
      const content = [
        h(UiFavicon, {
          domain: row.original.url,
          size: 14,
          decorative: true,
          class: 'shrink-0',
        }),
        h('span', { class: 'truncate' }, displayUrl),
      ]
      return h(UiTooltip, { text: row.original.url, triggerAs: 'child' }, {
        default: () => to
          ? h(NuxtLink, {
              to,
              class: 'inline-flex max-w-[28rem] items-center gap-1.5 font-mono text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented rounded-md',
              onClick: (event: MouseEvent) => {
                if (shouldOpenInSlideover(event)) {
                  event.preventDefault()
                  inspectRouteCheck(row.original)
                }
              },
            }, {
              default: () => content,
            })
          : h('span', { class: 'inline-flex max-w-[28rem] items-center gap-1.5 font-mono text-xs' }, content),
      })
    },
  },
  {
    accessorKey: 'passes',
    header: 'Passes',
    numeric: true,
    headClass: 'w-20',
    cell: ({ row }) => h(UiTableMetricCell, {
      value: row.original.passes,
      display: String(row.original.passes),
      muted: true,
    }),
  },
  {
    accessorKey: 'fails',
    header: 'Fails',
    numeric: true,
    headClass: 'w-20',
    cell: ({ row }) => h(UiTableMetricCell, {
      value: row.original.fails,
      display: String(row.original.fails),
      status: row.original.fails > 0
        ? 'poor'
        : 'neutral',
      muted: row.original.fails === 0,
    }),
  },
  {
    accessorKey: 'crawlability',
    header: 'Crawlable',
    headClass: 'w-28',
    cell: ({ row }) => h(UiStatusBadge, {
      status: row.original.crawlability === 'fail'
        ? 'error'
        : 'neutral',
      label: row.original.crawlability === 'unknown'
        ? 'Unavailable'
        : row.original.crawlability === 'pass'
          ? 'Passed'
          : 'Failed',
    }),
  },
]
</script>

<template>
  <div class="space-y-4">
    <UiStats variant="card" class="bg-(--ui-card-bg)" :data="stats" />

    <FindingsAccordion :findings="report.findings" />

    <UiCard v-if="report.routeChecks.length" size="sm" flush title="Route checks" title-tag="h2">
      <UiTable
        size="sm"
        enable-sorting
        row-clickable
        :columns="routeCheckColumns"
        :data="report.routeChecks"
        :row-id="row => row.url"
        disable-pagination
        label="Route checks"
        class="min-w-0 max-w-full"
        @row-click="inspectRouteCheck"
      />
    </UiCard>

    <ReportCoverage :coverage="report.coverage" :findings="report.findings.length" />
  </div>
</template>
