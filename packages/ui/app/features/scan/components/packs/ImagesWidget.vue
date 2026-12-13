<script setup lang="ts">
import type { TogglePillOption } from '#layers/design-system/app/components/element/UiTogglePill.vue'
import { ImagesReportSchema } from '@unlighthouse/contracts/packs'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'

const props = defineProps<{ report: unknown, scanBase?: string }>()
const route = useRoute()
const { openInspect } = useRouteInspector()
const { affectedRouteLink, linksPending, linksError, refreshLinks } = useAffectedRouteLinks(() => props.scanBase)
const fallbackScanId = computed(() => routeParamString(route.params.scanId))

const { fmtBytes, fmtMs } = createFormatters()

const report = computed(() => ImagesReportSchema.parse(props.report))

function severityStatus(severity: string): 'error' | 'warning' | 'neutral' {
  if (severity === 'critical' || severity === 'serious')
    return 'error'
  if (severity === 'moderate')
    return 'warning'
  return 'neutral'
}

type SeverityFilter = 'all' | 'critical' | 'serious' | 'moderate' | 'minor'
const severityFilter = ref<SeverityFilter>('all')

const severityOptions = computed<TogglePillOption<SeverityFilter>[]>(() => {
  const counts = report.value.severityCounts
  const opts: TogglePillOption<SeverityFilter>[] = [
    { value: 'all', label: `All (${report.value.findings.length})` },
  ]
  if (counts.critical > 0)
    opts.push({ value: 'critical', label: `Critical (${counts.critical})` })
  if (counts.serious > 0)
    opts.push({ value: 'serious', label: `Serious (${counts.serious})` })
  if (counts.moderate > 0)
    opts.push({ value: 'moderate', label: `Moderate (${counts.moderate})` })
  if (counts.minor > 0)
    opts.push({ value: 'minor', label: `Minor (${counts.minor})` })
  return opts
})

// Image findings → UAccordion items (stable value = imageUrl). Capped to 20
// by default so a noisy report doesn't flood the page; the user can expand
// to the full list on demand.
const IMAGE_CAP = 20
const showAllImages = ref(false)
const filteredImageFindings = computed(() => {
  const all = report.value?.findings ?? []
  return severityFilter.value === 'all'
    ? all
    : all.filter(f => f.severity === severityFilter.value)
})
watch(severityFilter, () => {
  showAllImages.value = false
})
const hiddenImageCount = computed(() => Math.max(0, filteredImageFindings.value.length - IMAGE_CAP))
const imageItems = computed(() =>
  (showAllImages.value
    ? filteredImageFindings.value
    : filteredImageFindings.value.slice(0, IMAGE_CAP))
    .map(f => ({ ...f, value: `${f.kind}:${f.imageUrl}` })),
)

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

function hideBrokenImage(event: Event): void {
  if (event.target instanceof HTMLImageElement)
    event.target.style.display = 'none'
}
</script>

<template>
  <div class="space-y-4">
    <template v-if="report.findings?.length">
      <div class="flex flex-wrap items-center justify-between gap-2">
        <UiTogglePill
          v-if="severityOptions.length > 2"
          v-model="severityFilter"
          size="xs"
          label="Filter image findings by severity"
          :options="severityOptions"
        />
        <span v-else class="text-xs text-muted tabular-nums">{{ report.findings.length }} issue{{ report.findings.length === 1 ? '' : 's' }}</span>
        <UiChip v-if="report.totalBytesSavable > 0" purpose="status" status="warning" tabular>
          {{ fmtBytes(report.totalBytesSavable) }} savable
        </UiChip>
      </div>

      <UiCard size="sm" flush>
        <QueryError v-if="linksError" :error="linksError" :on-retry="refreshLinks" class="px-3 pt-2 sm:px-4" />
        <p v-else-if="linksPending" role="status" class="px-3 pt-2 text-sm text-muted sm:px-4">
          Loading affected route links
        </p>
        <UAccordion
          :items="imageItems"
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
              <UiChip purpose="status" :status="severityStatus(finding.severity)" class="shrink-0 capitalize">
                {{ finding.severity }}
              </UiChip>
              <span class="min-w-0 break-all font-mono text-xs line-clamp-2">{{ finding.imageUrl }}</span>
              <span class="text-xs text-muted shrink-0 ml-auto tabular-nums">{{ formatRouteCount(finding.routeCount) }}</span>
            </div>
          </template>
          <template #content="{ item: finding }">
            <div class="text-sm space-y-3">
              <div class="flex gap-4 items-start">
                <!-- The actual offending image — referrerpolicy=no-referrer
                           so origin servers that block hotlinking still render
                           (we're loading their public asset, not stealing it). -->
                <a :href="finding.imageUrl" target="_blank" rel="noopener noreferrer" class="shrink-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented" :aria-label="`Open image: ${finding.imageUrl}`">
                  <img
                    :src="finding.imageUrl"
                    width="128"
                    height="80"
                    loading="lazy"
                    referrerpolicy="no-referrer"
                    alt=""
                    class="w-32 h-20 object-contain bg-muted/40 rounded-md"
                    @error="hideBrokenImage"
                  >
                </a>
                <div class="flex-1 min-w-0 space-y-2">
                  <div class="flex gap-2 flex-wrap">
                    <UiChip purpose="count">
                      {{ finding.kind }}
                    </UiChip>
                    <UiChip v-if="finding.wastedBytes" purpose="status" status="warning">
                      {{ fmtBytes(finding.wastedBytes) }} wasted
                    </UiChip>
                    <UiChip v-if="finding.lcpImpactMs" purpose="status" status="error">
                      LCP +{{ fmtMs(finding.lcpImpactMs) }}
                    </UiChip>
                  </div>
                  <p v-if="finding.reason" class="text-xs text-muted">
                    {{ finding.reason }}
                  </p>
                  <div v-if="finding.routes?.length" class="text-sm text-muted">
                    <ul class="mt-1 space-y-0.5 font-mono text-xs">
                      <li v-for="r in finding.routes" :key="r">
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
                      <li v-if="finding.routeCount > finding.routes.length">
                        <button
                          type="button"
                          class="inline-flex min-h-11 lg:min-h-7 items-center rounded-md px-2 py-1 font-sans text-xs text-highlighted hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
                          @click="inspectMoreRoutes(finding.routes)"
                        >
                          +{{ finding.routeCount - finding.routes.length }} more
                        </button>
                      </li>
                    </ul>
                  </div>
                </div>
              </div>
            </div>
          </template>
        </UAccordion>
        <div v-if="hiddenImageCount > 0 || showAllImages" class="border-t border-default px-3 py-2 text-center sm:px-4">
          <UiButton purpose="quiet" size="sm" :icon="showAllImages ? 'chevron-up' : 'chevron-down'" @click="showAllImages = !showAllImages">
            {{ showAllImages ? 'Show fewer' : `Show ${hiddenImageCount} more image ${hiddenImageCount === 1 ? 'issue' : 'issues'}` }}
          </UiButton>
        </div>
      </UiCard>
    </template>

    <UiEmptyState
      v-else
      icon="image"
      title="No findings in available reports"
      compact
    />
  </div>
</template>
