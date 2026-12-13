<script setup lang="ts">
import EventStreamPanel from '~/features/scan/components/EventStreamPanel.vue'
import LiveResults from '~/features/scan/components/LiveResults.vue'
import OverviewCwvFixes from '~/features/scan/components/OverviewCwvFixes.vue'
import OverviewRankings from '~/features/scan/components/OverviewRankings.vue'
import ScanActions from '~/features/scan/components/ScanActions.vue'
import ScanProgress from '~/features/scan/components/ScanProgress.vue'
import ScanStatusBadge from '~/features/scan/components/ScanStatusBadge.vue'
import { useScanOverview } from '~/features/scan/overview'

definePageMeta({ layout: 'scan' })

const {
  scanId,
  scanBase,
  scanMeta,
  siteTitle,
  currentScanIsActive,
  showScanActions,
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
  cwvFixes,
  cwvError,
  cwvStatus,
  refreshCwv,
  packIssueSummaries,
  previousComparison,
  scanMetaError,
  scanSummaryError,
  refreshScanMeta,
  refreshSummary,
  rescanningAll,
  visibleCategories,
  distribution,
  onSelectDistributionBand,
  scoreToColor,
  scoreToLabel,
  scoreColor,
  categoryScoreLabel,
  exportItems,
  handleRescanAll,
} = useScanOverview()

useScanPageTitle('Overview')

const eventsOpen = ref(false)
const { fmtDuration, fmtTimestamp } = createFormatters()
const isStatic = useIsStatic()
</script>

<template>
  <!-- Scan failed to load (unreachable backend / missing scan). -->
  <QueryError v-if="scanMetaError" :error="scanMetaError" :on-retry="refreshScanMeta" />

  <div v-else class="min-w-0 space-y-5">
    <!-- Header -->
    <div class="flex min-w-0 flex-wrap items-start justify-between gap-3">
      <div class="min-w-0 max-w-full">
        <h1 class="text-title truncate max-w-lg">
          {{ siteTitle }}
        </h1>
        <div class="flex flex-wrap items-center gap-1.5 mt-1.5 text-sm text-muted">
          <ScanStatusBadge :status="resolvedStatus" />
          <UiChip v-if="hasMultipleDevices" purpose="count">
            <UiIcon name="smartphone" class="size-2.5 mr-0.5" />
            <UiIcon name="monitor" class="size-2.5 mr-0.5" />
            both
          </UiChip>
          <UiChip v-else-if="scanMeta?.device" purpose="count">
            <UiIcon :name="scanMeta.device === 'mobile' ? 'smartphone' : 'monitor'" class="size-2.5 mr-0.5" />
            {{ scanMeta.device }}
          </UiChip>
          <span v-if="scanMeta?.summary?.durationMs != null" class="text-xs tabular-nums">
            {{ fmtDuration(scanMeta.summary.durationMs) }}
          </span>
          <span v-if="scanMeta?.startedAt" class="text-xs">{{ fmtTimestamp(scanMeta.startedAt) }}</span>
          <UiChip v-if="scanMeta?.throttle === false" purpose="tag" size="xs">
            Unthrottled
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
            class="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <UiChip purpose="status" status="error" size="xs" tabular>
              Failed ({{ failedCount }})
            </UiChip>
          </NuxtLink>
        </div>
      </div>
      <div v-if="!isStatic" class="flex min-w-0 max-w-full flex-wrap items-center gap-2">
        <ScanActions v-if="showScanActions" />
        <UDrawer
          v-model:open="eventsOpen"
          direction="right"
          title="Events"
          description="Live activity from the scan host: route lifecycle, progress and completion events."
          :ui="{ content: 'w-full sm:max-w-2xl' }"
        >
          <UiButton purpose="quiet" size="sm" icon="activity" class="min-h-11 lg:min-h-8">
            View events
          </UiButton>

          <template #body>
            <EventStreamPanel v-if="eventsOpen" :scan-id="scanId" :scan-base="scanBase" :active="showLiveView" />
          </template>
        </UDrawer>
        <UiButton
          v-if="scanIsComplete && !currentScanIsActive && previousComparison"
          purpose="secondary"
          size="sm"
          icon="compare"
          :to="previousComparison.to"
          class="min-h-11 lg:min-h-8"
        >
          Compare with previous
        </UiButton>
        <UDropdownMenu
          v-if="scanIsComplete && !currentScanIsActive"
          :items="exportItems"
          :content="{ align: 'end' }"
        >
          <UiButton purpose="secondary" size="sm" icon="download" trailing-icon="chevron-down" class="min-h-11 lg:min-h-8">
            Export
          </UiButton>
        </UDropdownMenu>
        <UiButton v-if="scanIsComplete && !currentScanIsActive" purpose="secondary" size="sm" class="min-h-11 lg:min-h-8" :loading="rescanningAll" icon="refresh" @click="handleRescanAll">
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

    <!-- Stats row + inline device filter -->
    <div v-if="scanSummary" class="flex flex-wrap items-center gap-6 border-b border-default pb-4">
      <div>
        <div class="numerals-display text-2xl font-bold">
          {{ scanSummary.routesScanned }}
        </div>
        <div class="text-xs text-muted mt-0.5">
          Audited entries
        </div>
      </div>
      <div>
        <div class="numerals-display text-2xl font-bold" :class="scoreToColor(scanSummary.avgScore)">
          {{ scoreToLabel(scanSummary.avgScore) }}
        </div>
        <div class="text-xs text-muted mt-0.5">
          Avg score
        </div>
      </div>
      <UiSegmentedBar
        v-if="distribution"
        :segments="distribution.segments"
        :selected="null"
        selectable
        label="Score distribution"
        class="min-w-52 flex-1 max-w-md"
        @select="onSelectDistributionBand"
      />
      <div v-if="hasMultipleDevices && scanHasResults && !currentScanIsActive" class="ml-auto flex items-center gap-2">
        <span class="text-xs text-muted">View as</span>
        <UTabs
          v-model="deviceFilter"
          :content="false"
          size="sm"
          :ui="{ trigger: 'min-h-11 min-w-11 md:min-h-8 md:min-w-0' }"
          :items="[
            { value: '', label: 'All' },
            { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
            { value: 'desktop', label: 'Desktop', icon: 'monitor' },
          ]"
        />
      </div>
    </div>

    <!-- Compact horizontal category strip -->
    <template v-if="scanSummary">
      <nav
        v-if="visibleCategories.length"
        aria-label="Category scores"
        class="grid grid-cols-2 sm:grid-cols-4 border border-default rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-default overflow-hidden bg-[var(--ui-card-bg)]"
        :class="visibleCategories.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'"
      >
        <NuxtLink
          v-for="cat in visibleCategories"
          :key="cat.key"
          :to="deviceFilter ? { path: `${scanBase}/${cat.path}`, query: { device: deviceFilter } } : `${scanBase}/${cat.path}`"
          class="flex flex-col justify-between gap-2 px-2.5 py-2 sm:px-3.5 sm:py-3 hover:bg-elevated/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary"
        >
          <div class="flex items-center justify-between gap-1.5 min-w-0">
            <span class="flex items-center gap-1.5 text-xs font-medium text-muted min-w-0">
              <UiIcon :name="cat.icon" class="size-3.5 shrink-0" />
              <span class="truncate">{{ cat.label }}</span>
            </span>
            <span class="numerals-display text-base font-bold shrink-0" :class="cat.categoryScoreDisplayMode === 'fraction' ? scoreToColor(cat.score) : 'text-default'">
              {{ categoryScoreLabel(cat) }}
            </span>
          </div>
          <div class="h-1.5 w-full rounded-full bg-elevated overflow-hidden">
            <div
              class="h-full rounded-full"
              :style="{ width: `${Math.round((cat.score ?? 0) * 100)}%`, backgroundColor: scoreColor(cat.score) }"
            />
          </div>
        </NuxtLink>
      </nav>
      <div v-else class="rounded-lg border border-default px-4 py-3 text-sm text-muted text-center">
        Run routes to calculate category scores.
      </div>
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
        aria-label="Issues by pack"
        class="flex flex-wrap items-center gap-2"
      >
        <span class="text-xs font-medium text-muted mr-0.5">Issues by pack</span>
        <NuxtLink
          v-for="pack in packIssueSummaries"
          :key="pack.name"
          :to="pack.to"
          class="inline-flex rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
          <UiChip
            purpose="status"
            :status="pack.status"
            size="sm"
            :icon="pack.icon"
            tabular
            class="hover:bg-elevated transition-colors"
          >
            {{ pack.label }} · {{ pack.issueCount }}
          </UiChip>
        </NuxtLink>
      </nav>

      <OverviewCwvFixes
        :fixes="cwvFixes"
        :error="cwvError"
        :status="cwvStatus"
        :scan-id="scanId"
        :scan-base="scanBase"
        :device="deviceFilter || undefined"
        :on-retry="refreshCwv"
      />
    </template>

    <!-- Results error / loading — error checked first so a failed results
         fetch isn't masked by the loading copy. -->
    <QueryError v-if="scanSummaryError" :error="scanSummaryError" :on-retry="refreshSummary" />
    <div v-else-if="!scanSummary && !showLiveView" class="py-12 text-center text-muted">
      <p v-if="scanHasResults">
        Loading results...
      </p>
      <p v-else>
        Scan in progress or not found.
      </p>
    </div>
  </div>
</template>
