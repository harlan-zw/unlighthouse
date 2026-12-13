<script setup lang="ts">
import { roundedShareLabel, roundedShares } from '#layers/design-system/app/utils/number'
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

const isStatic = useIsStatic()

const distributionLegend = computed(() => {
  const segs = distribution.value?.segments ?? []
  if (!segs.length)
    return []
  const rounded = roundedShares(segs.map(s => s.value))
  return segs.map((seg, i) => ({
    ...seg,
    shareLabel: roundedShareLabel(rounded[i]!, seg.value, segs.length > 1),
  }))
})

const showSummaryBar = computed(() => Boolean(
  scanSummary.value
  || resolvedStatus.value !== 'complete'
  || scanMeta.value?.throttle === true
  || scanMeta.value?.ciBranch
  || layerBreakdown.value.label
  || failedCount.value > 0
  || (!isStatic && (showScanActions.value || (scanIsComplete.value && !currentScanIsActive.value)))
  || (hasMultipleDevices.value && scanHasResults.value && !currentScanIsActive.value),
))
</script>

<template>
  <!-- Scan failed to load (unreachable backend / missing scan). -->
  <QueryError v-if="scanMetaError" :error="scanMetaError" :on-retry="refreshScanMeta" />

  <div v-else class="min-w-0 space-y-3">
    <!-- Single-row overview summary bar -->
    <div v-if="showSummaryBar" class="flex min-w-0 flex-wrap items-center justify-between gap-3 border-b border-default pb-3">
      <div class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-2 text-sm">
        <ScanStatusBadge v-if="resolvedStatus !== 'complete'" :status="resolvedStatus" />

        <template v-if="scanSummary">
          <span class="inline-flex items-baseline gap-1.5">
            <span class="numerals-display font-semibold text-default">{{ scanSummary.routesScanned }}</span>
            <span class="text-xs text-muted">Audited routes</span>
          </span>

          <span class="text-dimmed" aria-hidden="true">·</span>

          <span class="inline-flex items-baseline gap-1.5">
            <span class="text-xs text-muted">Avg</span>
            <span class="numerals-display font-semibold" :class="scoreToColor(scanSummary.avgScore)">
              {{ scoreToLabel(scanSummary.avgScore) }}
            </span>
          </span>

          <template v-if="distribution && distribution.segments.length">
            <span class="text-dimmed" aria-hidden="true">·</span>
            <UiSegmentedBar
              :segments="distribution.segments"
              :selected="null"
              :show-legend="false"
              selectable
              label="Score distribution"
              class="w-28 shrink-0 sm:w-36"
              @select="onSelectDistributionBand"
            />
            <div v-if="distributionLegend.length" class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs">
              <template v-for="(seg, idx) in distributionLegend" :key="seg.key">
                <span v-if="idx > 0" class="text-dimmed" aria-hidden="true">|</span>
                <button
                  type="button"
                  class="inline-flex min-h-11 items-center gap-1 rounded-md px-1 text-muted transition-colors hover:bg-elevated hover:text-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer lg:min-h-6"
                  @click="onSelectDistributionBand(seg.key)"
                >
                  <span class="size-1.5 shrink-0 rounded-full" :style="{ backgroundColor: seg.color }" aria-hidden="true" />
                  <span>{{ seg.label }}</span>
                  <span class="numerals-display font-medium text-default">{{ seg.shareLabel }}</span>
                </button>
              </template>
            </div>
          </template>
        </template>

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

      <div class="flex min-w-0 max-w-full shrink-0 flex-wrap items-center gap-2">
        <UTabs
          v-if="hasMultipleDevices && scanHasResults && !currentScanIsActive"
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
        <template v-if="!isStatic">
          <ScanActions v-if="showScanActions" />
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
        </template>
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

    <!-- Compact horizontal category strip -->
    <template v-if="scanSummary">
      <nav
        v-if="visibleCategories.length"
        aria-label="Category scores"
        class="grid grid-cols-2 sm:grid-cols-4 border border-default rounded-lg divide-y sm:divide-y-0 sm:divide-x divide-default overflow-hidden bg-default"
        :class="visibleCategories.length >= 5 ? 'lg:grid-cols-5' : 'lg:grid-cols-4'"
      >
        <NuxtLink
          v-for="cat in visibleCategories"
          :key="cat.key"
          :to="deviceFilter ? { path: `${scanBase}/${cat.path}`, query: { device: deviceFilter } } : `${scanBase}/${cat.path}`"
          class="flex flex-col justify-between gap-2 px-3 py-2 sm:px-4 sm:py-3 hover:bg-elevated/60 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented"
        >
          <div class="flex items-center justify-between gap-1.5 min-w-0">
            <span class="flex items-center gap-1.5 text-xs font-medium text-muted min-w-0">
              <UiIcon :name="cat.icon" class="size-3.5 shrink-0" />
              <span class="truncate">{{ cat.label }}</span>
            </span>
            <span class="numerals-display text-base font-bold shrink-0" :class="scoreToColor(cat.score)">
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
            class="hover:bg-elevated transition-colors"
          >
            <span
              class="size-1.5 rounded-full shrink-0"
              :class="pack.status === 'error' ? 'bg-error' : 'bg-warning'"
              aria-hidden="true"
            />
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
