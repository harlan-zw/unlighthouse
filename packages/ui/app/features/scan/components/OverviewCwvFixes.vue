<script setup lang="ts">
import type { CwvFix } from '@unlighthouse/contracts/packs'
import type { ApiError } from '~/composables/useApiError'
import type { OverviewFixes } from '~/features/scan/overview-diagnostics'
import { computed, ref } from 'vue'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'
import { formatMetricValue } from '~/utils/format'

const props = defineProps<{
  fixes: OverviewFixes
  error: ApiError | null
  status: 'idle' | 'pending' | 'success' | 'error'
  scanId?: string
  scanBase: string
  device?: 'mobile' | 'desktop'
  onRetry: () => void
}>()

const route = useRoute()
const router = useRouter()
const { openInspect } = useRouteInspector()
const { affectedRouteLink } = useAffectedRouteLinks(() => props.scanBase)

const resolvedScanId = computed(() => props.scanId || routeParamString(route.params.scanId) || '')
const expandedKeys = ref(new Set<string>())

const packLink = computed(() => ({
  path: `${props.scanBase}/packs/cwv`,
  query: props.device
    ? { device: props.device }
    : {},
}))

const insightsLink = computed(() => ({
  path: `${props.scanBase}/packs/insights`,
  query: props.device
    ? { device: props.device }
    : {},
}))

function fixKey(fix: CwvFix): string {
  return `${fix.insight}:${fix.metric}`
}

function isExpanded(fix: CwvFix): boolean {
  return expandedKeys.value.has(fixKey(fix))
}

function toggleFix(fix: CwvFix) {
  if (!fix.routes.length) {
    void router.push(insightsLink.value)
    return
  }
  const key = fixKey(fix)
  const next = new Set(expandedKeys.value)
  if (next.has(key))
    next.delete(key)
  else
    next.add(key)
  expandedKeys.value = next
}

function fallbackRoutePath(urlOrPath: string): string {
  try {
    return overviewRoutePath(urlOrPath)
  }
  catch {
    return urlOrPath
  }
}

function routeToLink(urlOrPath: string): string {
  return affectedRouteLink(urlOrPath) ?? scanRouteLink(
    props.scanBase,
    fallbackRoutePath(urlOrPath),
    props.device,
    urlOrPath.startsWith('http')
      ? urlOrPath
      : undefined,
  )
}

function resolveTarget(urlOrPath: string) {
  const link = routeToLink(urlOrPath)
  const parsed = targetFromScanRouteLink(link, resolvedScanId.value)
  if (parsed)
    return parsed
  if (!resolvedScanId.value)
    return null
  return {
    scanId: resolvedScanId.value,
    path: fallbackRoutePath(urlOrPath),
    url: urlOrPath.startsWith('http')
      ? urlOrPath
      : undefined,
    device: props.device,
  }
}

function onFixRouteClick(event: MouseEvent, urlOrPath: string, allRoutes: readonly string[]) {
  if (!shouldOpenInSlideover(event))
    return
  const target = resolveTarget(urlOrPath)
  if (!target)
    return
  event.preventDefault()
  const siblings = allRoutes
    .map(r => resolveTarget(r))
    .filter((item): item is NonNullable<typeof item> => item !== null)
    .map(({ path, url, device }) => ({ path, url, device }))
  openInspect({
    ...target,
    siblings: siblings.length ? siblings : undefined,
  })
}
</script>

<template>
  <UiCard title="Lighthouse insights" size="sm">
    <template #actions>
      <div class="flex items-center gap-3">
        <UiHelpLabel
          text="Max savings"
          :tooltip="device ? 'Maximum estimated savings on one route. Estimates are not additive.' : 'Maximum estimated savings on one route. Uses mobile when both devices exist. Estimates are not additive.'"
        />
        <UiButton purpose="link" size="sm" :to="packLink" class="min-h-11 lg:min-h-0">
          View performance metrics
        </UiButton>
      </div>
    </template>
    <div class="space-y-3">
      <QueryError v-if="error" :error="error" :on-retry="onRetry" />
      <div v-else-if="(status === 'idle' || status === 'pending') && fixes._tag !== 'Ready'" class="space-y-3" role="status">
        <UiLoadingState :rows="3" />
        <p class="text-sm text-muted">
          Loading performance metrics
        </p>
      </div>
      <template v-else-if="fixes._tag === 'Ready'">
        <p v-if="status === 'pending'" role="status" class="text-sm text-muted">
          Refreshing performance metrics
        </p>
        <ol v-if="fixes.fixes.length" class="divide-y divide-default">
          <li v-for="(fix, index) in fixes.fixes" :key="fixKey(fix)" class="py-1.5 first:pt-0 last:pb-0">
            <button
              type="button"
              class="flex w-full min-h-11 lg:min-h-9 min-w-0 items-center justify-between gap-3 rounded-md px-1.5 -mx-1.5 py-1 text-left hover:bg-elevated/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary cursor-pointer"
              :aria-expanded="fix.routes.length ? isExpanded(fix) : undefined"
              @click="toggleFix(fix)"
            >
              <div class="flex min-w-0 flex-1 items-center gap-2.5">
                <UiIcon
                  v-if="fix.routes.length"
                  name="chevron-right"
                  class="size-3.5 shrink-0 text-muted transition-transform"
                  :class="{ 'rotate-90': isExpanded(fix) }"
                  aria-hidden="true"
                />
                <span v-else class="w-4 shrink-0 text-xs tabular-nums text-muted">{{ index + 1 }}</span>
                <span class="text-sm font-medium truncate">{{ fix.title || fix.insight }}</span>
                <span class="text-xs text-muted shrink-0">{{ formatRouteCount(fix.routeCount) }}</span>
              </div>
              <div class="flex shrink-0 items-baseline gap-2 text-sm">
                <span class="font-mono text-xs text-muted">{{ fix.metric.toUpperCase() }}</span>
                <span class="font-semibold tabular-nums">{{ formatMetricValue(fix.maxImpactMs, fix.metric === 'cls' ? '' : 'ms') }}</span>
              </div>
            </button>

            <div v-if="isExpanded(fix) && fix.routes.length" class="mt-1.5 ml-6 space-y-1.5 pb-1.5">
              <ul class="space-y-0.5 font-mono text-xs text-muted">
                <li v-for="r in fix.routes" :key="r">
                  <NuxtLink
                    :to="routeToLink(r)"
                    class="inline-flex min-h-11 items-center break-all hover:text-default hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:min-h-6"
                    @click="onFixRouteClick($event, r, fix.routes)"
                  >
                    {{ fallbackRoutePath(r) }}
                  </NuxtLink>
                </li>
              </ul>
              <div class="flex items-center justify-between gap-2 text-xs">
                <span v-if="fix.routeCount > fix.routes.length" class="text-dimmed tabular-nums">
                  +{{ fix.routeCount - fix.routes.length }} more
                </span>
                <NuxtLink
                  :to="insightsLink"
                  class="inline-flex items-center gap-1 text-muted hover:text-default hover:underline ml-auto"
                >
                  Open Insights pack
                  <UiIcon name="arrow-up-right" class="size-3" />
                </NuxtLink>
              </div>
            </div>
          </li>
        </ol>
        <p v-else class="py-4 text-sm text-muted">
          No estimated fixes in this report.
        </p>
      </template>
      <UiAlert v-else status="info" title="Performance metrics report unavailable" />
    </div>
  </UiCard>
</template>
