<script setup lang="ts">
import type { TogglePillOption } from '#layers/design-system/app/components/element/UiTogglePill.vue'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { routeParamString } from '~/features/scan/route-context'

// App-global findings accordion: severity/count heading plus expandable finding
// rows. Consumers own report-specific body details through the finding-body slot.

// Index signature so report-specific fields (a11y's `fixHint` + `elements`,
// images' `imageUrl`, etc.) flow through the slot without the consumer needing
// to cast. The shared layer only relies on the named fields below.
interface Finding {
  auditId: string
  severity: 'critical' | 'serious' | 'moderate' | 'minor' | 'info' | string
  title?: string | null
  description?: string | null
  routeCount?: number
  routes?: string[]
  [extra: string]: unknown
}

interface Props {
  findings: Finding[]
  title?: string
  // Cap on the routes-list rendered under each finding; the rest collapses to
  // "+N more". Keep small for table-of-contents feel.
  maxRoutesPerFinding?: number
}

const props = withDefaults(defineProps<Props>(), {
  maxRoutesPerFinding: 10,
})

const route = useRoute()
const { openInspect } = useRouteInspector()
const { affectedRouteLink, linksPending, linksError, refreshLinks } = useAffectedRouteLinks()
const fallbackScanId = computed(() => routeParamString(route.params.scanId))

const SEVERITY_ORDER = [
  'critical',
  'serious',
  'moderate',
  'minor',
  'info',
] as const

const severityFilter = ref<string>('all')
const expandedValues = ref<string[]>([])
const expandedRouteAudits = ref(new Set<string>())

function capitalize(value: string): string {
  return value.charAt(0).toUpperCase() + value.slice(1)
}

const severityOptions = computed<TogglePillOption<string>[]>(() => {
  const counts = new Map<string, number>()
  for (const finding of props.findings) {
    const key = finding.severity.toLowerCase()
    counts.set(key, (counts.get(key) ?? 0) + 1)
  }
  const ordered = [
    ...SEVERITY_ORDER.filter(key => counts.has(key)),
    ...[
      ...counts.keys(),
    ].filter(key => !SEVERITY_ORDER.includes(key as typeof SEVERITY_ORDER[number])),
  ]
  return [
    { value: 'all', label: `All (${props.findings.length})` },
    ...ordered.map(key => ({
      value: key,
      label: `${capitalize(key)} (${counts.get(key) ?? 0})`,
    })),
  ]
})

const filteredFindings = computed(() => {
  if (severityFilter.value === 'all')
    return props.findings
  return props.findings.filter(f => f.severity.toLowerCase() === severityFilter.value)
})

watch(() => props.findings, () => {
  if (severityFilter.value !== 'all' && !severityOptions.value.some(opt => opt.value === severityFilter.value))
    severityFilter.value = 'all'
})

watch(() => filteredFindings.value.map(f => f.auditId), (ids) => {
  expandedValues.value = ids.length === 1 && ids[0]
    ? [ids[0]]
    : []
}, { immediate: true })

const allExpanded = computed(() =>
  filteredFindings.value.length > 0
  && filteredFindings.value.every(f => expandedValues.value.includes(f.auditId)),
)

function toggleExpandAll() {
  expandedValues.value = allExpanded.value
    ? []
    : filteredFindings.value.map(f => f.auditId)
}

function visibleRoutes(finding: Finding): string[] {
  const list = finding.routes ?? []
  if (expandedRouteAudits.value.has(finding.auditId))
    return list
  return list.slice(0, props.maxRoutesPerFinding)
}

function undisplayedRoutes(finding: Finding): number {
  const displayed = visibleRoutes(finding).length
  return Math.max(0, (finding.routeCount ?? finding.routes?.length ?? 0) - displayed)
}

function severityVariant(severity: string): SemanticStatus {
  if (severity === 'critical' || severity === 'serious')
    return 'error'
  if (severity === 'moderate')
    return 'warning'
  if (severity === 'info')
    return 'info'
  return 'neutral'
}

function cleanAuditTitle(raw?: string | null, fallback?: string): string {
  return (raw || fallback || '').replace(/`([^`]+)`/g, '$1')
}

function resolveRouteTarget(affected: string) {
  const link = affectedRouteLink(affected)
  if (!link)
    return null
  return targetFromScanRouteLink(link, fallbackScanId.value)
}

function buildSiblings(routes: readonly string[] | undefined) {
  if (!routes?.length)
    return undefined
  const resolved = routes
    .map(r => resolveRouteTarget(r))
    .filter((target): target is NonNullable<typeof target> => target !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  return resolved.length ? resolved : undefined
}

function onRouteClick(event: MouseEvent, affected: string, allRoutes: readonly string[] | undefined) {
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

function handleMoreRoutes(finding: Finding) {
  const routes = finding.routes ?? []
  if (routes.length > props.maxRoutesPerFinding && !expandedRouteAudits.value.has(finding.auditId)) {
    const next = new Set(expandedRouteAudits.value)
    next.add(finding.auditId)
    expandedRouteAudits.value = next
    const firstHidden = routes[props.maxRoutesPerFinding]
    if (firstHidden) {
      const target = resolveRouteTarget(firstHidden)
      if (target) {
        openInspect({
          ...target,
          siblings: buildSiblings(routes),
        })
      }
    }
    return
  }
  const first = routes[0]
  if (first) {
    const target = resolveRouteTarget(first)
    if (target) {
      openInspect({
        ...target,
        siblings: buildSiblings(routes),
      })
    }
  }
}

// Preserve the index signature through the UAccordion item slot.
type AccordionItem = Finding & { value: string, label: string }
const accordionItems = computed<AccordionItem[]>(() =>
  filteredFindings.value.map(f => ({
    ...f,
    value: f.auditId,
    label: cleanAuditTitle(f.title, f.auditId),
  })),
)
const showToolbar = computed(() => Boolean(props.title) || severityOptions.value.length > 2 || filteredFindings.value.length > 1)
</script>

<template>
  <UiCard v-if="findings?.length" size="sm" flush>
    <template v-if="showToolbar" #header>
      <div class="flex flex-wrap items-center justify-between gap-2">
        <div class="flex flex-wrap items-center gap-2">
          <h2 v-if="title" class="text-label text-muted flex items-center gap-2">
            {{ title }}
            <UiChip purpose="count">
              {{ filteredFindings.length }}
            </UiChip>
          </h2>
          <UiTogglePill
            v-if="severityOptions.length > 2"
            v-model="severityFilter"
            size="xs"
            label="Filter findings by severity"
            :options="severityOptions"
          />
        </div>
        <UiButton
          v-if="filteredFindings.length > 1"
          purpose="quiet"
          size="xs"
          :icon="allExpanded ? 'collapse' : 'expand'"
          @click="toggleExpandAll"
        >
          {{ allExpanded ? 'Collapse all' : 'Expand all' }}
        </UiButton>
      </div>
    </template>
    <QueryError v-if="linksError" :error="linksError" :on-retry="refreshLinks" class="px-3 pt-2 sm:px-4" />
    <p v-else-if="linksPending" role="status" class="px-3 pt-2 text-sm text-muted sm:px-4">
      Loading affected route links
    </p>
    <UAccordion
      v-model="expandedValues"
      :items="accordionItems"
      type="multiple"
      class="w-full"
      :ui="{
        trigger: 'px-3 py-2.5 sm:px-4 focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented',
        content: 'px-3 pb-3 sm:px-4',
        label: 'min-w-0 flex-1',
        trailingIcon: 'shrink-0',
      }"
    >
      <template #default="{ item: finding }">
        <div class="flex items-center gap-3 text-left flex-1 min-w-0 text-sm">
          <UiChip purpose="status" :status="severityVariant(finding.severity)" class="shrink-0 capitalize">
            {{ finding.severity }}
          </UiChip>
          <span class="truncate">{{ cleanAuditTitle(finding.title, finding.auditId) }}</span>
          <span v-if="finding.routeCount != null" class="text-xs text-muted shrink-0 ml-auto tabular-nums">
            {{ finding.routeCount }} route{{ finding.routeCount === 1 ? '' : 's' }}
          </span>
        </div>
      </template>
      <template #content="{ item: finding }">
        <div class="text-sm space-y-2">
          <slot name="finding-body" :finding="finding">
            <p v-if="finding.description" class="text-muted text-xs">
              {{ finding.description }}
            </p>
          </slot>

          <div v-if="finding.routes?.length" class="text-sm text-muted">
            Affected routes:
            <ul class="mt-1 space-y-0.5 font-mono text-xs">
              <li v-for="r in visibleRoutes(finding)" :key="r">
                <NuxtLink
                  v-if="affectedRouteLink(r)"
                  :to="affectedRouteLink(r)"
                  class="flex min-h-11 items-center rounded-md px-2 py-1 break-all hover:bg-muted/50 hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-7"
                  @click="onRouteClick($event, r, finding.routes)"
                >
                  {{ r }}
                </NuxtLink>
                <span v-else class="block px-2 py-1 break-all">{{ r }}</span>
              </li>
              <li v-if="undisplayedRoutes(finding)">
                <button
                  type="button"
                  class="inline-flex min-h-11 lg:min-h-7 items-center gap-1 rounded-md px-2 py-1 font-sans text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
                  @click="handleMoreRoutes(finding)"
                >
                  +{{ undisplayedRoutes(finding) }} more
                </button>
              </li>
            </ul>
          </div>
        </div>
      </template>
    </UAccordion>
  </UiCard>
</template>
