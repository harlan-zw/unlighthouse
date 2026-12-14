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
import { formatDisplayUrl } from '~/utils/site-url'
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
  return formatDisplayUrl(url)
}
function isExternalResourceUrl(resource: string): boolean {
  if (!/^https?:\/\//i.test(resource.trim()))
    return false
  try {
    void new URL(resource)
    return true
  }
  catch (_err) {
    return false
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
const UiFaviconC = resolveComponent('UiFavicon')
const UiTooltipC = resolveComponent('UiTooltip')
const UiTableDashC = resolveComponent('UiTableDash')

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
    headClass: 'w-36',
    cell: ({ row }) => h('span', { class: 'text-xs font-medium' }, bundleKindLabel(row.original.kind)),
  },
  {
    accessorKey: 'resource',
    header: 'Resource',
    headClass: 'min-w-0',
    cell: ({ row }) => {
      const label = shortResource(row.original.resource)
      const showFavicon = isExternalResourceUrl(row.original.resource)
      return h(UiTooltipC, { text: row.original.resource, triggerAs: 'child' }, {
        default: () => h('span', { class: 'inline-flex max-w-[12rem] sm:max-w-[14rem] xl:max-w-xs items-center gap-1.5 font-mono text-xs text-muted' }, [
          showFavicon
            ? h(UiFaviconC, {
                domain: row.original.resource,
                size: 14,
                decorative: true,
                class: 'shrink-0',
              })
            : null,
          h('span', { class: 'truncate' }, label),
        ]),
      })
    },
  },
  {
    id: 'impact',
    accessorFn: row => row.wastedBytes ?? row.wastedMs ?? row.blockingMs ?? row.mainThreadMs ?? 0,
    header: 'Impact',
    numeric: true,
    headClass: 'w-28 sm:w-32',
    cell: ({ row }) => {
      const text = impactText(row.original)
      if (text === '—')
        return h(UiTableDashC)
      return h('span', {
        class: row.original.wastedBytes || row.original.wastedMs || row.original.blockingMs
          ? 'text-xs font-medium tabular-nums text-warning'
          : 'text-xs tabular-nums text-muted',
      }, text)
    },
  },
  {
    accessorKey: 'routeCount',
    header: 'Routes',
    numeric: true,
    headClass: 'w-16 sm:w-20',
    cell: ({ row }) => h('span', { class: 'text-xs tabular-nums text-muted' }, String(row.original.routeCount)),
  },
]
</script>

<template>
  <div class="space-y-4">
    <template v-if="report.findings?.length">
      <UiSummaryStrip v-if="runtimeNotice" status="info" :title="runtimeNotice" />

      <div
        v-if="kindOptions.length > 2 || severityOptions.length > 2 || report.totalBytesSavable > 0 || report.totalRenderBlockingMs > 0"
        class="flex flex-wrap items-center justify-between gap-2 text-xs text-muted"
      >
        <div v-if="kindOptions.length > 2 || severityOptions.length > 2" class="flex flex-wrap items-center gap-2">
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
        </div>
        <div v-if="report.totalBytesSavable > 0 || report.totalRenderBlockingMs > 0" class="flex flex-wrap items-center gap-2 ml-auto">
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
        class="min-w-0 max-w-full"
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
                    class="flex min-h-11 items-center rounded-md px-2 py-1 break-all hover:bg-(--ui-hover-bg) hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-7"
                    @click="onRouteClick($event, r, row.routes)"
                  >
                    {{ formatDisplayUrl(r) }}
                  </NuxtLink>
                  <span v-else class="block px-2 py-1 break-all">{{ formatDisplayUrl(r) }}</span>
                </li>
                <li v-if="row.routeCount > row.routes.length">
                  <UiButton
                    purpose="link"
                    size="xs"
                    class="min-h-11 lg:min-h-7 px-2 font-sans"
                    @click="inspectMoreRoutes(row.routes)"
                  >
                    +{{ row.routeCount - row.routes.length }} more
                  </UiButton>
                </li>
              </ul>
            </div>
          </div>
        </template>

        <template #empty>
          <UiEmptyState
            icon="search-x"
            title="No findings match these filters."
            compact
          >
            <UiButton purpose="secondary" size="xs" icon="filter-remove" @click="clearFilters">
              Clear filters
            </UiButton>
          </UiEmptyState>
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
