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
  deviceFilter,
  hasMultipleDevices,
  scanSummary,
  scanSummaryStatus,
  cwvFixes,
  cwvError,
  cwvStatus,
  refreshCwv,
  scanMetaError,
  scanSummaryError,
  refreshScanMeta,
  refreshSummary,
  rescanningAll,
  categories,
  distribution,
  scoreToColor,
  scoreToLabel,
  scoreColor,
  categoryScoreLabel,
  jsonExportUrl,
  csvExportUrl,
  jsonExportName,
  csvExportName,
  handleRescanAll,
} = useScanOverview()

useScanPageTitle('Overview')

const eventsOpen = ref(false)
const { fmtTimestamp } = createFormatters()
const isStatic = useIsStatic()
</script>

<template>
  <!-- Scan failed to load (unreachable backend / missing scan). -->
  <QueryError v-if="scanMetaError" :error="scanMetaError" :on-retry="refreshScanMeta" />

  <div v-else class="min-w-0 space-y-8">
    <!-- Header -->
    <div class="flex min-w-0 flex-wrap items-start justify-between gap-4">
      <div class="min-w-0 max-w-full">
        <h1 class="text-title truncate max-w-lg">
          {{ siteTitle }}
        </h1>
        <div class="flex flex-wrap items-center gap-2 mt-1.5 text-sm text-muted">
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
          <span v-if="scanMeta?.startedAt" class="text-xs">{{ fmtTimestamp(scanMeta.startedAt) }}</span>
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
          <UiButton purpose="quiet" size="sm" icon="activity" class="min-h-11">
            View events
          </UiButton>

          <template #body>
            <EventStreamPanel v-if="eventsOpen" :scan-id="scanId" :scan-base="scanBase" />
          </template>
        </UDrawer>
        <a
          v-if="scanIsComplete && !currentScanIsActive"
          :href="jsonExportUrl"
          :download="jsonExportName"
          aria-description="Self-contained scan data without raw Lighthouse result blobs"
          class="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 text-sm ring-1 ring-default text-default hover:bg-elevated transition-colors"
        >
          <UiIcon name="download" class="size-4" />
          Export JSON
        </a>
        <a
          v-if="scanIsComplete && !currentScanIsActive"
          :href="csvExportUrl"
          :download="csvExportName"
          aria-description="Per-route scores and performance metrics for spreadsheet tools."
          class="inline-flex min-h-11 items-center gap-1 rounded-md px-2.5 text-sm ring-1 ring-default text-default hover:bg-elevated transition-colors"
        >
          <UiIcon name="table" class="size-4" />
          Export CSV
        </a>
        <UiButton v-if="scanIsComplete && !currentScanIsActive" purpose="secondary" size="sm" class="min-h-11" :loading="rescanningAll" icon="refresh" @click="handleRescanAll">
          Rescan all
        </UiButton>
      </div>
    </div>

    <ScanProgress v-if="showLiveView" />
    <LiveResults v-if="showLiveView" />

    <!-- Device filter (only when scan captured both) -->
    <div v-if="hasMultipleDevices && scanHasResults && !currentScanIsActive" class="flex items-center gap-2">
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

    <!-- Stats row -->
    <div v-if="scanSummary" class="flex flex-wrap items-center gap-8 border-b border-default pb-6">
      <div>
        <div class="numerals-display text-3xl font-bold">
          {{ scanSummary.routesScanned }}
        </div>
        <div class="text-xs text-muted mt-0.5">
          Audited entries
        </div>
      </div>
      <div>
        <div class="numerals-display text-3xl font-bold" :class="scoreToColor(scanSummary.avgScore)">
          {{ scoreToLabel(scanSummary.avgScore) }}
        </div>
        <div class="text-xs text-muted mt-0.5">
          Avg score
        </div>
      </div>
      <UiSegmentedBar
        v-if="distribution"
        :segments="distribution.segments"
        label="Score distribution"
        class="min-w-60 flex-1 max-w-md"
      />
    </div>

    <!-- Category breakdown (bars + direct navigation) -->
    <UiCard v-if="scanSummary" title="Category scores" size="sm">
      <div v-if="categories.some(c => c.score != null || (c.fraction && c.fraction.total > 0))" class="divide-y divide-default -mx-4 -my-3">
        <NuxtLink
          v-for="cat in categories.filter(c => c.score != null || (c.fraction && c.fraction.total > 0))"
          :key="cat.key"
          :to="`${scanBase}/${cat.path}`"
          class="flex items-center gap-4 px-4 py-3 hover:bg-elevated/60 transition-colors"
        >
          <UiIcon :name="cat.icon" class="size-4 text-muted shrink-0" />
          <span class="text-sm font-medium w-32 shrink-0 truncate">{{ cat.label }}</span>
          <div class="flex-1 h-2 rounded-full bg-elevated overflow-hidden">
            <div
              class="h-full rounded-full"
              :style="{ width: `${(cat.score ?? 0) * 100}%`, backgroundColor: scoreColor(cat.score) }"
            />
          </div>
          <span class="numerals-display text-sm font-bold text-default w-10 text-right shrink-0">
            {{ categoryScoreLabel(cat) }}
          </span>
          <UiIcon name="chevron-right" class="size-4 text-dimmed shrink-0" />
        </NuxtLink>
      </div>
      <div v-else class="text-sm text-muted text-center py-4">
        Run routes to calculate category scores.
      </div>
    </UiCard>

    <template v-if="!showLiveView && scanHasResults">
      <OverviewRankings
        v-if="!scanSummaryError"
        :summary="scanSummary"
        :scan-base="scanBase"
        :device="deviceFilter || undefined"
        :loading="scanSummaryStatus === 'pending'"
      />
      <OverviewCwvFixes
        :fixes="cwvFixes"
        :error="cwvError"
        :status="cwvStatus"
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
