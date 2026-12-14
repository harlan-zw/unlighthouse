<script setup lang="ts">
import type { ScoreSummaryCategory } from '#layers/design-system/app/components/data/UiScoreSummaryBand.vue'
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import LiveResults from '~/features/scan/components/LiveResults.vue'
import OverviewCwvFixes from '~/features/scan/components/OverviewCwvFixes.vue'
import OverviewRankings from '~/features/scan/components/OverviewRankings.vue'
import ScanProgress from '~/features/scan/components/ScanProgress.vue'
import ScanStatusBadge from '~/features/scan/components/ScanStatusBadge.vue'
import { useScanOverview } from '~/features/scan/overview'

definePageMeta({ layout: 'scan' })

const router = useRouter()

const {
  scanId,
  scanBase,
  scanMeta,
  currentScanIsActive,
  showLiveView,
  resolvedStatus,
  scanIsComplete,
  scanHasResults,
  fatalError,
  deviceFilter,
  hasMultipleDevices,
  scanSummary,
  scanSummaryStatus,
  layerBreakdown,
  failedCount,
  topIssues,
  topIssuesUnavailable,
  topIssuesError,
  topIssuesStatus,
  refreshTopIssues,
  packLabels,
  packIssueSummaries,
  scanMetaError,
  scanSummaryError,
  refreshScanMeta,
  refreshSummary,
  rescanningAll,
  visibleCategories,
  distribution,
  onSelectDistributionBand,
  categoryScoreLabel,
  exportItems,
  handleRescanAll,
} = useScanOverview()

useScanPageTitle('Overview')

const isStatic = useIsStatic()

const showScopeBar = computed(() => Boolean(
  (!showLiveView.value && resolvedStatus.value !== 'complete')
  || scanMeta.value?.throttle === true
  || scanMeta.value?.ciBranch
  || layerBreakdown.value.label
  || failedCount.value > 0
  || (!isStatic && scanIsComplete.value && !currentScanIsActive.value)
  || (hasMultipleDevices.value && scanHasResults.value && !currentScanIsActive.value),
))

const overallScore100 = computed(() => {
  const avg = scanSummary.value?.avgScore
  return avg == null
    ? null
    : Math.round(avg * 100)
})

const heroSummaryText = computed(() => {
  const total = scanSummary.value?.routesScanned ?? 0
  if (!total)
    return 'No audited routes'
  const dist = scanSummary.value?.distribution
  const below90 = (dist?.needsWork ?? 0) + (dist?.poor ?? 0)
  return below90 > 0
    ? `${below90} of ${total} below 90`
    : `All ${total} passing`
})

const heroSegments = computed<SegmentedBarItem[]>(() => {
  const segs = distribution.value?.segments ?? []
  return segs.map(seg => ({
    key: seg.key,
    label: seg.key === 'passing'
      ? 'Passing'
      : seg.key === 'needsWork'
        ? 'Needs work'
        : seg.label,
    value: seg.value,
    color: seg.key === 'passing'
      ? 'var(--ui-border-accented)'
      : seg.color,
  }))
})

const summaryCategories = computed<ScoreSummaryCategory[]>(() =>
  visibleCategories.value.map(cat => ({
    key: cat.key,
    label: cat.label,
    score: cat.score == null
      ? null
      : Math.round(cat.score * 100),
    displayValue: categoryScoreLabel(cat),
  })),
)

function onSelectCategory(key: string) {
  const target = visibleCategories.value.find(c => c.key === key)
  if (!target)
    return
  void router.push(deviceFilter.value
    ? {
        path: `${scanBase.value}/${target.path}`,
        query: { device: deviceFilter.value },
      }
    : `${scanBase.value}/${target.path}`)
}
</script>

<template>
  <!-- Scan failed to load (unreachable backend / missing scan). -->
  <QueryError v-if="scanMetaError" :error="scanMetaError" :on-retry="refreshScanMeta" />

  <div v-else class="min-w-0 space-y-4">
    <!-- Single-row scope and action bar -->
    <div v-if="showScopeBar" class="flex min-w-0 flex-wrap items-center justify-between gap-2">
      <div class="flex min-w-0 flex-wrap items-center gap-2 text-xs">
        <ScanStatusBadge v-if="!showLiveView && resolvedStatus !== 'complete'" :status="resolvedStatus" />
        <UiTogglePill
          v-if="hasMultipleDevices && scanHasResults && !currentScanIsActive"
          v-model="deviceFilter"
          size="sm"
          label="Filter by device"
          :options="[
            { value: '', label: 'All' },
            { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
            { value: 'desktop', label: 'Desktop', icon: 'monitor' },
          ]"
        />
        <UiChip v-if="scanMeta?.throttle === true" purpose="tag" size="xs">
          Throttled
        </UiChip>
        <UiChip v-if="scanMeta?.ciBranch" purpose="tag" size="xs" icon="git" mono>
          {{ scanMeta.ciBranch }}
        </UiChip>
        <UiChip v-if="layerBreakdown.label" purpose="count" size="xs" tabular>
          {{ layerBreakdown.label }}
        </UiChip>
        <NuxtLink
          v-if="failedCount > 0"
          :to="deviceFilter ? { path: `${scanBase}/routes`, query: { f: 'failed', device: deviceFilter } } : `${scanBase}/routes?f=failed`"
          class="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
        >
          <UiChip purpose="status" status="error" size="xs" tabular>
            Failed ({{ failedCount }})
          </UiChip>
        </NuxtLink>
      </div>

      <div v-if="!isStatic && scanIsComplete && !currentScanIsActive" class="flex shrink-0 items-center gap-2">
        <UDropdownMenu
          :items="exportItems"
          :content="{ align: 'end' }"
        >
          <UiButton purpose="secondary" size="sm" icon="download" trailing-icon="chevron-down" class="min-h-11 lg:min-h-8">
            Export results
          </UiButton>
        </UDropdownMenu>
        <UiButton purpose="secondary" size="sm" class="min-h-11 lg:min-h-8" :loading="rescanningAll" icon="refresh" @click="handleRescanAll">
          Rescan all
        </UiButton>
      </div>
    </div>

    <UiAlert
      v-if="fatalError && !showLiveView"
      status="error"
      title="Scan failed"
      :description="fatalError"
    />

    <ScanProgress v-if="showLiveView" />
    <LiveResults v-if="showLiveView" />

    <!-- Shared Hero Band (site score gauge + segmented distribution + hairline category meters) -->
    <template v-if="scanSummary">
      <UiScoreSummaryBand
        v-if="summaryCategories.length"
        :overall-score="overallScore100"
        overall-label="Site average"
        :summary-text="heroSummaryText"
        :segments="heroSegments"
        :categories="summaryCategories"
        :loading="scanSummaryStatus === 'pending' && !scanSummary"
        @select-segment="onSelectDistributionBand"
        @select-category="onSelectCategory"
      />
      <UiSummaryStrip v-else status="neutral" title="Run routes to calculate category scores." />
    </template>

    <template v-if="!showLiveView && scanHasResults">
      <OverviewRankings
        v-if="!scanSummaryError"
        :summary="scanSummary"
        :scan-id="scanId"
        :scan-base="scanBase"
        :device="deviceFilter || undefined"
        :has-multiple-devices="hasMultipleDevices"
        :loading="scanSummaryStatus === 'pending'"
      />

      <nav
        v-if="packIssueSummaries.length"
        aria-label="Issues by check"
        class="flex flex-wrap items-center gap-2"
      >
        <span class="text-xs font-medium text-muted mr-0.5">Issues by check</span>
        <NuxtLink
          v-for="pack in packIssueSummaries"
          :key="pack.name"
          :to="pack.to"
          class="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
        >
          <UiChip
            purpose="count"
            size="sm"
            tabular
            class="hover:bg-(--ui-hover-bg) transition-colors"
          >
            <UiHealthDot :health="pack.status === 'error' ? 'issues' : 'attention'" size="xs" />
            {{ pack.label }} · {{ pack.issueCount }}
          </UiChip>
        </NuxtLink>
      </nav>

      <OverviewCwvFixes
        :issues="topIssues"
        :unavailable="topIssuesUnavailable"
        :has-flagged-checks="packIssueSummaries.length > 0"
        :pack-labels="packLabels"
        :error="topIssuesError"
        :status="topIssuesStatus"
        :scan-id="scanId"
        :scan-base="scanBase"
        :device="deviceFilter || undefined"
        :on-retry="refreshTopIssues"
      />
    </template>

    <!-- Results error / loading -->
    <QueryError v-if="scanSummaryError" :error="scanSummaryError" :on-retry="refreshSummary" />
    <UiScoreSummaryBand
      v-else-if="!scanSummary && !showLiveView && scanHasResults"
      :overall-score="null"
      overall-label="Site average"
      summary-text=""
      :categories="[]"
      loading
    />
    <UiEmptyState v-else-if="!scanSummary && !showLiveView" icon="activity" title="Scan in progress or not found." compact />
  </div>
</template>
