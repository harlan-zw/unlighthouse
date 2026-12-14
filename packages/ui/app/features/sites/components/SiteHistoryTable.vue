<script setup lang="ts">
// Per-site scan-history table, TanStack-powered, dual-device score columns.
// Each instance owns its own sort state so groups don't interfere.

import type { SortingState } from '@tanstack/vue-table'
import type { ScanId } from '@unlighthouse/contracts'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import type { LoadedComparison } from '../history-baselines'
import type { DevicePair, ScanRow } from '../scan-pairs'

import { computed, h } from 'vue'
import { durationForPair, scoreSummaryForDevice, statusForPair } from '../scan-pairs'

const props = defineProps<{
  pairs: DevicePair[]
  readonly?: boolean
  comparisonForPair?: (pair: DevicePair) => LoadedComparison | null
}>()
const emit = defineEmits<{
  rescan: [scanId: ScanId]
  delete: [scanId: ScanId]
  open: [pair: DevicePair]
}>()

const { scoreToColor } = createScoreColorHelpers()
const { fmtRelTime, fmtTimestamp, fmtDuration } = createFormatters()
const UiStatusBadgeC = resolveComponent('UiStatusBadge')
const UiTooltipC = resolveComponent('UiTooltip')
const UiTableDashC = resolveComponent('UiTableDash')

function categoryPct(scan: ScanRow | null, device: 'mobile' | 'desktop', key: string): number | null {
  // The typed contract narrows scoresByCategory to a Partial<Record<Category, number>>;
  // this helper takes a free-form string key, so widen the lookup
  // surface explicitly. Cleaner than constraining `key` to Category
  // for a single dynamic call site.
  const summary = scan
    ? scoreSummaryForDevice(scan, device)
    : null
  const raw = (summary?.scoresByCategory as Record<string, number | undefined> | undefined)?.[key]
  return raw == null
    ? null
    : Math.round(raw * 100)
}

const sorting = ref<SortingState>([
  { id: 'startedAt', desc: true },
])
const deleteTarget = ref<DevicePair | null>(null)

function confirmDelete() {
  if (!deleteTarget.value)
    return
  emit('delete', primaryScanId(deleteTarget.value))
  deleteTarget.value = null
}

const hasDurations = computed(() => props.pairs.some(pair => durationForPair(pair) != null))

const columns = computed<UiTableColumn<DevicePair>[]>(() => {
  const durationColumn: UiTableColumn<DevicePair> = {
    id: 'duration',
    accessorFn: row => durationForPair(row) ?? -1,
    header: 'Duration',
    align: 'right',
    visibleFrom: 'sm',
    cell: ({ row }) => {
      const dur = durationForPair(row.original)
      return dur != null
        ? h('span', { class: 'text-xs text-muted tabular-nums whitespace-nowrap' }, fmtDuration(dur))
        : h(UiTableDashC, { class: 'text-xs' })
    },
    sortFn: (a, b) => (durationForPair(a.original) ?? -1) - (durationForPair(b.original) ?? -1),
  }

  return [
    {
      id: 'startedAt',
      accessorFn: row => row.startedAt,
      header: 'Date',
      cell: ({ row }) => {
        const fullTs = fmtTimestamp(row.original.startedAt)
        const shortTs = fmtTimestamp(row.original.startedAt, 'short')
        const rel = fmtRelTime(row.original.startedAt)
        const ms = Date.parse(row.original.startedAt)
        const isRecent = !Number.isNaN(ms) && (Date.now() - ms) < 86_400_000
        return h(UiTooltipC, { text: fullTs }, {
          default: () => h('span', { class: 'inline-flex items-baseline gap-1.5 text-xs whitespace-nowrap tabular-nums' }, isRecent
            ? [
                h('span', { class: 'font-medium text-default' }, rel),
                h('span', { class: 'text-dimmed' }, shortTs),
              ]
            : [
                h('span', { class: 'font-medium text-default' }, shortTs),
              ]),
        })
      },
      sortFn: (a, b) => a.original.startedAt.localeCompare(b.original.startedAt),
    },
    {
      id: 'routes',
      // accessorFn (not just sortFn) is what makes a column sortable —
      // TanStack disables sorting on accessor-less display columns.
      accessorFn: row => row.completed ?? 0,
      header: 'Audited',
      cell: ({ row }) => {
        const p = row.original
        const all = p.routes || 0
        const done = p.completed || 0
        const isEmpty = done === 0 && all > 0
        // When every found page was audited (the normal case), show one number —
        // "22/22" reads like something was skipped. Only show "done/all" when they
        // genuinely differ (older scans, or a scan that didn't finish).
        const label = all > 0 && done !== all
          ? `${done}/${all}`
          : `${done || all}`
        return h('span', {
          class: isEmpty ? 'text-xs tabular-nums text-muted' : 'text-xs tabular-nums',
          title: isEmpty
            ? 'Scan completed structurally but no URLs were audited'
            : `${done} of ${all} discovered routes audited`,
        }, label)
      },
      sortFn: (a, b) => (a.original.completed ?? 0) - (b.original.completed ?? 0),
    },
    ...([
      'performance',
      'accessibility',
      'best-practices',
      'seo',
    ] as const).map(key => ({
      id: key,
      accessorFn: (row: DevicePair) => Math.max(categoryPct(row.mobile, 'mobile', key) ?? -1, categoryPct(row.desktop, 'desktop', key) ?? -1),
      align: 'center',
      header: () => {
        const label = key === 'best-practices'
          ? 'Best'
          : key === 'performance'
            ? 'Perf'
            : key === 'accessibility'
              ? 'A11y'
              : 'SEO'
        return h('span', { class: 'inline-flex items-baseline gap-1' }, [
          h('span', label),
          h('span', { class: 'text-dimmed font-normal' }, 'M | D'),
        ])
      },
      cell: ({ row }) => {
        const m = categoryPct(row.original.mobile, 'mobile', key)
        const d = categoryPct(row.original.desktop, 'desktop', key)
        return h('div', { class: 'flex items-center justify-center gap-1 tabular-nums text-sm font-medium' }, [
          m == null
            ? h(UiTableDashC, { class: 'text-muted/50' })
            : h('span', {
                class: scoreToColor(m / 100),
              }, m),
          h('span', { class: 'text-muted/30 text-xs' }, '|'),
          d == null
            ? h(UiTableDashC, { class: 'text-muted/50' })
            : h('span', {
                class: scoreToColor(d / 100),
              }, d),
        ])
      },
      sortFn: (a, b) => {
        const aMax = Math.max(categoryPct(a.original.mobile, 'mobile', key) ?? -1, categoryPct(a.original.desktop, 'desktop', key) ?? -1)
        const bMax = Math.max(categoryPct(b.original.mobile, 'mobile', key) ?? -1, categoryPct(b.original.desktop, 'desktop', key) ?? -1)
        return aMax - bMax
      },
    } satisfies UiTableColumn<DevicePair>)),
    ...(hasDurations.value
      ? [durationColumn]
      : []),
    {
      id: 'status',
      header: 'Status',
      enableSorting: false,
      align: 'center',
      headClass: 'w-24',
      cell: ({ row }) => {
        const s = statusForPair(row.original)
        return h(UiStatusBadgeC, { status: s.status, label: s.label, class: 'capitalize' })
      },
    },
  ]
})

function primaryScanId(pair: DevicePair): ScanId {
  const scanId = pair.mobile?.scanId ?? pair.desktop?.scanId
  if (!scanId)
    throw new TypeError('A device pair must contain at least one scan.')
  return scanId
}
</script>

<template>
  <div>
    <UiTable
      v-model:sorting="sorting"
      size="sm"
      label="Scan history"
      :columns="columns"
      :data="pairs"
      enable-sorting
      disable-pagination
      row-clickable
      @row-click="(p: DevicePair) => emit('open', p)"
    >
      <template #actions="{ row }">
        <div v-if="!readonly" class="flex items-center justify-end gap-1">
          <template v-for="comparison in [comparisonForPair?.(row)]" :key="comparison?.current.scanId ?? 'unavailable'">
            <UiTooltip v-if="comparison" text="Compare with previous">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="compare"
                :to="comparison.to"
                :aria-label="`Compare with previous scan, ${comparison.device}: ${fmtTimestamp(comparison.current.startedAt)} against ${fmtTimestamp(comparison.base.startedAt)}`"
                class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0"
              />
            </UiTooltip>
          </template>
          <UiTooltip text="Rescan">
            <UiButton purpose="quiet" size="xs" icon="refresh" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" :aria-label="`Rescan from ${fmtTimestamp(row.startedAt, 'short')}`" @click="emit('rescan', primaryScanId(row))" />
          </UiTooltip>
          <UiTooltip text="Delete scan">
            <UiButton purpose="quiet" size="xs" icon="delete" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" :aria-label="`Delete scan from ${fmtTimestamp(row.startedAt, 'short')}`" @click="deleteTarget = row" />
          </UiTooltip>
        </div>
      </template>
    </UiTable>

    <UModal
      :open="deleteTarget !== null"
      title="Delete scan?"
      description="This will permanently delete this scan and all its data. This cannot be undone."
      :ui="{ content: 'sm:max-w-md', body: 'p-4 sm:p-4' }"
      @update:open="(open: boolean) => { if (!open) deleteTarget = null }"
    >
      <template #footer="{ close }">
        <UiButton purpose="quiet" size="md" class="min-h-11 sm:min-h-8" @click="close">
          Keep scan
        </UiButton>
        <UiButton purpose="danger" size="md" class="min-h-11 sm:min-h-8" @click="confirmDelete">
          Delete scan
        </UiButton>
      </template>
    </UModal>
  </div>
</template>
