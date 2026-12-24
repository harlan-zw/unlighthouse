<script setup lang="ts">
import type { TopIssueItem } from '@unlighthouse/contracts/commands'
import type { ApiError } from '~/composables/useApiError'
import { computed, ref } from 'vue'
import CategorySpark from '~/components/CategorySpark.vue'
import { shouldOpenInSlideover, targetFromScanRouteLink } from '~/composables/useRouteInspector'
import { useAffectedRouteLinks } from '~/features/scan/affected-route-links'
import { overviewRoutePath } from '~/features/scan/overview-diagnostics'
import { formatRouteCount } from '~/features/scan/pack-presentation'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'
import { formatMetricValue } from '~/utils/format'

const props = defineProps<{
  issues: TopIssueItem[]
  unavailable?: boolean
  hasFlaggedChecks?: boolean
  packLabels?: ReadonlyMap<string, string>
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

function packLink(pack: string) {
  return {
    path: `${props.scanBase}/packs/${pack}`,
    query: props.device
      ? { device: props.device }
      : {},
  }
}

function packLabel(pack: string): string {
  return props.packLabels?.get(pack) ?? pack
}

function issueKey(issue: TopIssueItem): string {
  return `${issue.pack}:${issue.id}`
}

function isExpanded(issue: TopIssueItem): boolean {
  return expandedKeys.value.has(issueKey(issue))
}

function toggleIssue(issue: TopIssueItem) {
  if (!issue.routes.length) {
    void router.push(packLink(issue.pack))
    return
  }
  const key = issueKey(issue)
  const next = new Set(expandedKeys.value)
  if (next.has(key))
    next.delete(key)
  else
    next.add(key)
  expandedKeys.value = next
}

function issueSeverityDot(severity: TopIssueItem['severity']): 'error' | 'warning' | 'neutral' {
  if (severity === 'critical')
    return 'error'
  if (severity === 'serious')
    return 'warning'
  return 'neutral'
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
  <UiCard title="Top issues" size="sm" flush>
    <QueryError v-if="error" :error="error" :on-retry="onRetry" class="p-3 sm:p-4" />
    <div v-else-if="(status === 'idle' || status === 'pending') && !issues.length" class="p-3 sm:p-4">
      <UiLoadingState :rows="3" />
    </div>
    <div v-else class="relative" :aria-busy="status === 'pending'">
      <UiRefreshHairline v-if="status === 'pending'" />
      <ol v-if="issues.length" class="divide-y divide-default" :class="status === 'pending' && 'opacity-60 transition-opacity'">
        <li v-for="issue in issues" :key="issueKey(issue)" class="px-3 py-2 sm:px-4">
          <button
            type="button"
            class="flex w-full min-h-11 lg:min-h-9 min-w-0 items-center justify-between gap-3 rounded-md px-2 py-1 text-left hover:bg-(--ui-hover-bg) transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented cursor-pointer"
            :aria-expanded="issue.routes.length ? isExpanded(issue) : undefined"
            @click="toggleIssue(issue)"
          >
            <div class="flex min-w-0 flex-1 items-center gap-2">
              <UiIcon
                v-if="issue.routes.length"
                name="chevron-right"
                class="size-3.5 shrink-0 text-muted transition-transform"
                :class="{ 'rotate-90': isExpanded(issue) }"
                aria-hidden="true"
              />
              <CategorySpark v-if="issue.category" :category="issue.category" :size="13" />
              <UiSeverityDot v-else :severity="issueSeverityDot(issue.severity)" />
              <AuditTitle :title="issue.title" class="truncate text-sm font-emphasis" />
            </div>
            <div class="flex shrink-0 items-center gap-1.5 text-sm">
              <template v-if="issue.metric && issue.impactMs != null && issue.impactMs > 0">
                <span class="font-mono text-xs text-muted">{{ issue.metric.toUpperCase() }}</span>
                <span class="font-semibold tabular-nums">{{ formatMetricValue(issue.impactMs, issue.metric === 'cls' ? '' : 'ms') }}</span>
                <span class="ml-2 text-xs text-muted">{{ formatRouteCount(issue.routeCount) }}</span>
              </template>
              <template v-else>
                <UiSeverityDot :severity="issueSeverityDot(issue.severity)" />
                <span class="text-xs text-muted">{{ formatRouteCount(issue.routeCount) }}</span>
              </template>
            </div>
          </button>

          <div v-if="isExpanded(issue) && issue.routes.length" class="mt-2 pl-4 space-y-2">
            <ul class="space-y-0.5 font-mono text-xs text-muted">
              <li v-for="r in issue.routes" :key="r">
                <UiTooltip :text="r" trigger-as="child">
                  <NuxtLink
                    :to="routeToLink(r)"
                    class="flex min-h-11 items-center rounded-md px-2 py-1 hover:bg-(--ui-hover-bg) hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-7"
                    @click="onFixRouteClick($event, r, issue.routes)"
                  >
                    <span class="truncate">{{ fallbackRoutePath(r) }}</span>
                  </NuxtLink>
                </UiTooltip>
              </li>
            </ul>
            <div class="flex items-center justify-between gap-2 px-2 text-xs">
              <span v-if="issue.routeCount > issue.routes.length" class="text-dimmed tabular-nums">
                +{{ issue.routeCount - issue.routes.length }} more
              </span>
              <UiButton
                purpose="link"
                size="xs"
                trailing-icon="arrow-up-right"
                :to="packLink(issue.pack)"
                class="ml-auto min-h-11 lg:min-h-0"
              >
                View {{ packLabel(issue.pack) }}
              </UiButton>
            </div>
          </div>
        </li>
      </ol>
      <UiEmptyState v-else-if="hasFlaggedChecks" icon="info" title="Open issues in checks above." compact />
      <UiAlert v-else-if="unavailable" status="info" title="Check summaries unavailable" />
      <UiEmptyState v-else icon="success" title="All checks passing." compact />
    </div>
  </UiCard>
</template>
