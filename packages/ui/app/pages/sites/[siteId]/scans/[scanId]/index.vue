<script setup lang="ts">
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import type { HeroCategory } from '~/features/scan/components/ScoreHero.vue'
import LiveResults from '~/features/scan/components/LiveResults.vue'
import OverviewCwvFixes from '~/features/scan/components/OverviewCwvFixes.vue'
import OverviewRankings from '~/features/scan/components/OverviewRankings.vue'
import ScanProgress from '~/features/scan/components/ScanProgress.vue'
import ScanStatusBadge from '~/features/scan/components/ScanStatusBadge.vue'
import ScoreHero from '~/features/scan/components/ScoreHero.vue'
import { useScanOverview } from '~/features/scan/overview'

definePageMeta({ layout: 'scan' })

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
  || (failedCount.value > 0 && !showLiveView.value)
  || (!isStatic && scanIsComplete.value && !currentScanIsActive.value)
  || (hasMultipleDevices.value && scanHasResults.value && !currentScanIsActive.value),
))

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

const heroCategories = computed<HeroCategory[]>(() =>
  visibleCategories.value.map(category => ({
    key: category.key,
    label: category.label,
    score: category.score,
    display: categoryScoreLabel(category),
    to: {
      path: `${scanBase.value}/${category.path}`,
      query: deviceFilter.value
        ? { device: deviceFilter.value }
        : {},
    },
  })),
)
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
        <!-- The only place that names the layer, unless a scan mixed them. -->
        <span v-if="layerBreakdown.label" class="px-1 text-sm text-muted">{{ layerBreakdown.label }}</span>
        <NuxtLink
          v-if="failedCount > 0 && !showLiveView"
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

    <template v-if="scanSummary">
      <ScoreHero
        v-if="heroCategories.length"
        :overall="scanSummary.avgScore"
        :summary="heroSummaryText"
        :segments="heroSegments"
        :categories="heroCategories"
        @select-segment="onSelectDistributionBand"
      />
      <UiSummaryStrip v-else status="neutral" title="Run routes to calculate category scores." />
    </template>

    <template v-if="!showLiveView && scanHasResults">
      <nav
        v-if="packIssueSummaries.length"
        aria-label="Issues by check"
        class="flex flex-wrap items-center gap-2"
      >
        <span class="mr-1 text-sm text-muted">Issues by check</span>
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

      <!-- What to fix first, then where it hurts most. -->
      <div class="grid items-start gap-4 lg:grid-cols-[minmax(0,1.75fr)_minmax(0,1fr)]">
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
        <OverviewRankings
          v-if="!scanSummaryError"
          :summary="scanSummary"
          :scan-id="scanId"
          :scan-base="scanBase"
          :device="deviceFilter || undefined"
          :has-multiple-devices="hasMultipleDevices"
          :loading="scanSummaryStatus === 'pending'"
        />
      </div>
    </template>

    <!-- Results error / loading -->
    <QueryError v-if="scanSummaryError" :error="scanSummaryError" :on-retry="refreshSummary" />
    <ScoreHero
      v-else-if="!scanSummary && !showLiveView && scanHasResults"
      :overall="null"
      summary=""
      :segments="[]"
      :categories="[]"
      loading
    />
    <UiEmptyState v-else-if="!scanSummary && !showLiveView" icon="activity" title="Scan in progress or not found." compact />
  </div>
</template>
