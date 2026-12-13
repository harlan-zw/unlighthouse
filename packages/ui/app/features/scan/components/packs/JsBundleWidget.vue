<script setup lang="ts">
import type { BundleFinding } from '@unlighthouse/contracts/packs'
import type { TogglePillOption } from '#layers/design-system/app/components/element/UiTogglePill.vue'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import { BundleReportSchema } from '@unlighthouse/contracts/packs'
import { h } from 'vue'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'
import { resolveBundleRuntimeNotice } from './bundle-runtime'

const props = defineProps<{ report: unknown, scanBase?: string }>()

const route = useRoute()
const { openInspect } = useRouteInspector()
const { fmtBytes, fmtMs, fmtPercent } = createFormatters()
const { affectedRouteLink } = useAffectedRouteLinks(() => props.scanBase)
const fallbackScanId = computed(() => routeParamString(route.params.scanId))

const report = computed(() => BundleReportSchema.parse(props.report))

// js-bundle findings are keyed by `kind` + `resource`, not a title/auditId
// convention, so they don't go through FindingsAccordion.
const BUNDLE_KIND_LABELS: Record<string, string> = {
  'unused-js': 'Unused JavaScript',
  'unused-css': 'Unused CSS',
  'third-party': 'Third-party script',
  'render-blocking': 'Render-blocking resource',
  'legacy-js': 'Legacy JavaScript',
  'duplicated-js': 'Duplicated JavaScript',
}
const BUNDLE_KIND_SHORT: Record<string, string> = {
  'unused-js': 'Unused JS',
  'unused-css': 'Unused CSS',
  'third-party': 'Third-party',
  'render-blocking': 'Render-blocking',
  'legacy-js': 'Legacy JS',
  'duplicated-js': 'Duplicated JS',
}
const KIND_ORDER = [
  'unused-js',
  'render-blocking',
  'unused-css',
  'third-party',
  'legacy-js',
  'duplicated-js',
] as const
const SEVERITY_ORDER = [
  'critical',
  'serious',
  'moderate',
  'minor',
] as const

function bundleKindLabel(kind: string): string {
  return BUNDLE_KIND_LABELS[kind] ?? kind
}
function bundleKindShort(kind: string): string {
  return BUNDLE_KIND_SHORT[kind] ?? kind
}
function shortResource(url: string): string {
  try {
    const u = new URL(url)
    return `${u.hostname}${u.pathname}`
  }
  catch (_err) {
    // Non-URL resource labels are already displayable.
    return url
  }
}

function cleanHint(hint: string): string {
  return hint.replace(/`([^`]+)`/g, '$1')
}

function severityStatus(severity: string): SemanticStatus {
  if (severity === 'critical' || severity === 'serious')
    return 'error'
  if (severity === 'moderate')
    return 'warning'
  return 'neutral'
}

function impactText(f: BundleFinding): string {
  if (f.wastedBytes) {
    return `${fmtBytes(f.wastedBytes)}${f.wastedPercent
      ? ` (${fmtPercent(f.wastedPercent)})`
      : ''}`
  }
  if (f.wastedMs)
    return `${fmtMs(f.wastedMs)} blocking`
  if (f.blockingMs)
    return `${fmtMs(f.blockingMs)} blocking`
  if (f.mainThreadMs)
    return `${fmtMs(f.mainThreadMs)} main thread`
  return '—'
}

const kindFilter = ref<string>('all')
const severityFilter = ref<string>('all')

const kindOptions = computed<TogglePillOption<string>[]>(() => {
  const counts = new Map<string, number>()
  for (const f of report.value.findings)
    counts.set(f.kind, (counts.get(f.kind) ?? 0) + 1)
  const ordered = KIND_ORDER.filter(k => counts.has(k))
  return [
    { value: 'all', label: `All (${report.value.findings.length})` },
    ...ordered.map(kind => ({
      value: kind,
      label: `${bundleKindShort(kind)} (${counts.get(kind) ?? 0})`,
    })),
  ]
})

const severityOptions = computed<TogglePillOption<string>[]>(() => {
  const counts = report.value.severityCounts
  const opts: TogglePillOption<string>[] = [
    { value: 'all', label: `All (${report.value.findings.length})` },
  ]
  for (const sev of SEVERITY_ORDER) {
    const count = counts[sev]
    if (count > 0)
      opts.push({ value: sev, label: `${sev.charAt(0).toUpperCase() + sev.slice(1)} (${count})` })
  }
  return opts
})

const filteredFindings = computed(() =>
  report.value.findings.filter((f) => {
    if (kindFilter.value !== 'all' && f.kind !== kindFilter.value)
      return false
    if (severityFilter.value !== 'all' && f.severity !== severityFilter.value)
      return false
    return true
  }),
)

function clearFilters() {
  kindFilter.value = 'all'
  severityFilter.value = 'all'
}

function resolveRouteTarget(affected: string) {
  const link = affectedRouteLink(affected)
  return link
    ? targetFromScanRouteLink(link, fallbackScanId.value)
    : null
}

function buildSiblings(routes: readonly string[]) {
  const resolved = routes
    .map(r => resolveRouteTarget(r))
    .filter((target): target is NonNullable<typeof target> => target !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  return resolved.length ? resolved : undefined
}

function onRouteClick(event: MouseEvent, affected: string, allRoutes: readonly string[]) {
  if (!shouldOpenInSlideover(event))
    return
  const target = resolveRouteTarget(affected)
  if (!target)
    return
  event.preventDefault()
  openInspect({
    ...target,
    siblings: buildSiblings(allRoutes),
  })
}

function inspectMoreRoutes(routes: readonly string[]) {
  const first = routes[0]
  if (!first)
    return
  const target = resolveRouteTarget(first)
  if (!target)
    return
  openInspect({
    ...target,
    siblings: buildSiblings(routes),
  })
}

const runtimeNotice = computed(() => resolveBundleRuntimeNotice(props.report))

const UiChipC = resolveComponent('UiChip')
const UiTooltipC = resolveComponent('UiTooltip')

const columns: UiTableColumn<BundleFinding>[] = [
  {
    accessorKey: 'severity',
    header: 'Severity',
    headClass: 'w-24',
    cell: ({ row }) => h(UiChipC, {
      purpose: 'status',
      status: severityStatus(row.original.severity),
      class: 'capitalize',
    }, {
      default: () => row.original.severity,
    }),
  },
  {
    accessorKey: 'kind',
    header: 'Type',
    headClass: 'w-44',
    cell: ({ row }) => h('span', { class: 'text-xs font-medium whitespace-nowrap' }, bundleKindLabel(row.original.kind)),
  },
  {
    accessorKey: 'resource',
    header: 'Resource',
    headClass: 'min-w-[14rem]',
    cell: ({ row }) => h(UiTooltipC, { text: row.original.resource }, {
      default: () => h('span', { class: 'block max-w-md truncate font-mono text-xs text-muted' }, shortResource(row.original.resource)),
    }),
  },
  {
    id: 'impact',
    accessorFn: row => row.wastedBytes ?? row.wastedMs ?? row.blockingMs ?? row.mainThreadMs ?? 0,
    header: 'Impact',
    align: 'right',
    headClass: 'w-36',
    cell: ({ row }) => h('span', {
      class: row.original.wastedBytes || row.original.wastedMs || row.original.blockingMs
        ? 'text-xs font-medium tabular-nums text-warning whitespace-nowrap'
        : 'text-xs tabular-nums text-muted whitespace-nowrap',
    }, impactText(row.original)),
  },
  {
    accessorKey: 'routeCount',
    header: 'Routes',
    align: 'right',
    headClass: 'w-20',
    cell: ({ row }) => h('span', { class: 'text-xs tabular-nums text-muted' }, String(row.original.routeCount)),
  },
]
</script>

<template>
  <div class="space-y-4">
    <template v-if="report.findings?.length">
      <UiSummaryStrip v-if="runtimeNotice" status="info" :title="runtimeNotice" />

      <div class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted">
        <div class="flex flex-wrap items-center gap-2">
          <UiTogglePill
            v-if="kindOptions.length > 2"
            v-model="kindFilter"
            size="xs"
            label="Filter bundle findings by type"
            :options="kindOptions"
          />
          <UiTogglePill
            v-if="severityOptions.length > 2"
            v-model="severityFilter"
            size="xs"
            label="Filter bundle findings by severity"
            :options="severityOptions"
          />
          <span v-if="kindOptions.length <= 2 && severityOptions.length <= 2" class="tabular-nums">
            {{ report.findings.length }} finding{{ report.findings.length === 1 ? '' : 's' }}
          </span>
        </div>
        <div class="flex flex-wrap items-center gap-2">
          <UiChip v-if="report.totalBytesSavable > 0" purpose="status" status="warning" tabular>
            {{ fmtBytes(report.totalBytesSavable) }} savable
          </UiChip>
          <UiChip v-if="report.totalRenderBlockingMs > 0" purpose="status" status="warning" tabular>
            {{ fmtMs(report.totalRenderBlockingMs) }} render-blocking
          </UiChip>
        </div>
      </div>

      <UiTable
        size="sm"
        bordered
        enable-sorting
        row-clickable
        row-hover
        :columns="columns"
        :data="filteredFindings"
        :row-id="(r) => `${r.kind}:${r.resource}`"
        label="JS bundle findings"
        class="min-w-0 max-w-full overflow-x-auto! focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented"
        tabindex="0"
        role="region"
        aria-label="JS bundle findings"
      >
        <template #expanded-component="{ row }">
          <div class="space-y-2 p-3 text-xs">
            <p v-if="row.fixHint" class="text-muted">
              {{ cleanHint(row.fixHint) }}
            </p>
            <div v-if="row.routes?.length" class="text-muted">
              <span>Affected routes ({{ formatRouteCount(row.routeCount) }}):</span>
              <ul class="mt-1 space-y-0.5 font-mono">
                <li v-for="r in row.routes" :key="r">
                  <NuxtLink
                    v-if="affectedRouteLink(r)"
                    :to="affectedRouteLink(r)"
                    class="flex min-h-11 items-center rounded-md px-2 py-1 break-all hover:bg-muted/50 hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-7"
                    @click="onRouteClick($event, r, row.routes)"
                  >
                    {{ r }}
                  </NuxtLink>
                  <span v-else class="block px-2 py-1 break-all">{{ r }}</span>
                </li>
                <li v-if="row.routeCount > row.routes.length">
                  <button
                    type="button"
                    class="inline-flex min-h-11 lg:min-h-7 items-center rounded-md px-2 py-1 font-sans text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
                    @click="inspectMoreRoutes(row.routes)"
                  >
                    +{{ row.routeCount - row.routes.length }} more
                  </button>
                </li>
              </ul>
            </div>
          </div>
        </template>

        <template #empty>
          <div class="flex flex-col items-center gap-2 py-4">
            <p class="text-sm text-muted">
              No findings match these filters.
            </p>
            <UiButton purpose="secondary" size="xs" icon="filter-remove" @click="clearFilters">
              Clear filters
            </UiButton>
          </div>
        </template>
      </UiTable>
    </template>

    <UiEmptyState
      v-else
      icon="code"
      title="No findings in available reports"
      :description="runtimeNotice ?? undefined"
      compact
    />
  </div>
</template>
