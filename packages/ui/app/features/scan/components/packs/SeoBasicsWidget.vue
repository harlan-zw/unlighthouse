<script setup lang="ts">
import type { SeoReport } from '@unlighthouse/contracts/packs'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { SeoReportSchema } from '@unlighthouse/contracts/packs'
import { h } from 'vue'
import ReportCoverage from '~/features/scan/components/ReportCoverage.vue'

const props = defineProps<{ report: unknown, scanBase?: string }>()

const report = computed(() => SeoReportSchema.parse(props.report))

type RouteCheckRow = SeoReport['routeChecks'][number]
const routeCheckColumns: UiTableColumn<RouteCheckRow>[] = [
  {
    accessorKey: 'url',
    header: 'URL',
    headClass: 'min-w-[18rem]',
    cell: ({ row }) => h('span', { class: 'block min-w-[18rem] max-w-[32rem] font-mono text-xs break-words' }, row.original.url),
  },
  {
    accessorKey: 'passes',
    header: 'Passes',
    align: 'right',
    headClass: 'w-20',
    cell: ({ row }) => h('span', { class: 'tabular-nums text-muted' }, String(row.original.passes)),
  },
  {
    accessorKey: 'fails',
    header: 'Fails',
    align: 'right',
    headClass: 'w-20',
    cell: ({ row }) => h('span', { class: `tabular-nums ${row.original.fails > 0
      ? 'font-medium text-error'
      : 'text-muted'}` }, String(row.original.fails)),
  },
  {
    accessorKey: 'crawlability',
    header: 'Crawlable',
    headClass: 'w-24',
    cell: ({ row }) => h('span', {
      class: row.original.crawlability === 'fail'
        ? 'font-medium text-error'
        : 'text-muted',
    }, row.original.crawlability === 'unknown'
      ? 'Unavailable'
      : row.original.crawlability === 'pass'
        ? 'Passed'
        : 'Failed'),
  },
]
</script>

<template>
  <div class="space-y-6">
    <div class="grid grid-cols-2 lg:grid-cols-4 gap-4">
      <UiStat card title="Crawlable" :value="report.crawlabilityPercent ?? 'Unavailable'" :suffix="report.crawlabilityPercent == null ? '' : '%'" :animated-value="false" />
      <UiStat card title="Passing" :value="report.passingCrawlabilityRoutes" :animated-value="false" />
      <UiStat card title="Failing" :value="report.failingCrawlabilityRoutes" :value-class="report.failingCrawlabilityRoutes > 0 ? 'text-error' : undefined" :animated-value="false" />
      <UiStat card title="Unavailable" :value="report.unknownCrawlabilityRoutes" :animated-value="false" />
    </div>

    <FindingsAccordion :findings="report.findings" title="SEO Issues" />

    <UiCard v-if="report.routeChecks.length" size="sm">
      <template #header>
        <div class="flex items-center justify-between gap-2">
          <h2 class="text-heading text-default">
            Route Checks
          </h2>
          <UiHelpLabel
            text="Crawlability"
            tooltip="Based on Lighthouse is-crawlable, HTTP status, and robots.txt checks."
          />
        </div>
      </template>
      <UiTable
        :columns="routeCheckColumns"
        :data="report.routeChecks"
        disable-pagination
        tabindex="0"
        role="region"
        aria-label="Route Checks"
        label="Route Checks"
        class="focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
      />
    </UiCard>

    <ReportCoverage :coverage="report.coverage" :findings="report.findings.length" />
  </div>
</template>
