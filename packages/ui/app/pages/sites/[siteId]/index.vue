<script setup lang="ts">
import SiteHistoryTable from '~/features/sites/components/SiteHistoryTable.vue'
import TrendBars from '~/features/sites/components/TrendBars.vue'
import { useSiteOverview } from '~/features/sites/overview'
import { cwvBand } from '~/utils/scoring'

definePageMeta({ layout: 'site' })

const {
  slug,
  siteUrl,
  siteName,
  hasBoth,
  deviceFilter,
  releases,
  scoreSeries,
  hasScoreTrend,
  vitalsStatus,
  vitals,
  hasVitalsTrend,
  pairs,
  openPair,
  rescan,
  deleteScan,
  canCompare,
  compareLatest,
  latestComparison,
  comparisonForPair,
  loading,
  isEmpty,
  histError,
  refreshHistory,
} = useSiteOverview()

usePageTitle(computed(() => {
  const siteTitle = formatTitleSite(siteName.value)
  return siteTitle
    ? `History - ${siteTitle}`
    : 'History'
}))
const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()
const compareHref = computed(() => latestComparison.value?.to ?? `/sites/${encodeURIComponent(slug)}/compare`)
// Hold the metrics card's place while its reports load, so the scores do not jump.
const vitalsPending = computed(() => vitalsStatus.value === 'pending' && !hasVitalsTrend.value && hasScoreTrend.value)
const scoreBars = computed(() => scoreSeries.value.map(series => ({
  ...series,
  isPoor: (value: number) => value < 50,
})))
const vitalBars = computed(() => vitals.value.map(series => ({
  ...series,
  isPoor: (value: number) => cwvBand(series.metric, value) === 'poor',
})))
const hasTrends = computed(() => hasScoreTrend.value || hasVitalsTrend.value)
</script>

<template>
  <div class="site-overview space-y-4">
    <QueryError v-if="histError" :error="histError" :on-retry="refreshHistory" />

    <UiLoadingState v-else-if="loading" :rows="3" />

    <UiEmptyState v-else-if="isEmpty" icon="activity" :title="isStatic ? 'No scans were included for this site.' : 'Run a scan to build this site\'s history.'" compact>
      <UiButton v-if="!isStatic" purpose="cta" size="sm" @click="openRunScan(siteUrl)">
        Run scan
      </UiButton>
    </UiEmptyState>

    <template v-else>
      <!-- Single-row section toolbar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2 min-w-0">
          <h1 class="text-heading text-default">
            {{ hasTrends ? 'History' : 'Scans' }}
          </h1>
          <UiChip v-if="!hasTrends" purpose="count" size="xs" tabular>
            {{ pairs.length }}
          </UiChip>
        </div>

        <div v-if="hasBoth || !isStatic" class="flex flex-wrap items-center gap-2">
          <UiTogglePill
            v-if="hasBoth"
            v-model="deviceFilter"
            size="xs"
            label="Filter by device"
            :options="[
              { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
              { value: 'desktop', label: 'Desktop', icon: 'monitor' },
            ]"
          />
          <template v-if="!isStatic">
            <UiButton v-if="canCompare" purpose="secondary" size="sm" icon="compare" class="min-h-11 sm:min-h-8" @click="compareLatest">
              Compare latest two
            </UiButton>
          </template>
        </div>
      </div>

      <UiSummaryStrip
        v-if="!hasTrends"
        status="neutral"
        title="Trend charts appear after 2 completed scans for this device."
      />

      <div v-else class="grid items-start gap-4" :class="hasScoreTrend && (hasVitalsTrend || vitalsPending) ? 'xl:grid-cols-2' : ''">
        <UiCard v-if="hasScoreTrend" title="Category scores over time" title-tag="h2" :header-border="false">
          <TrendBars label="Category scores over time" :series="scoreBars" :max="100" :releases="releases" />
        </UiCard>
        <UiCard v-if="hasVitalsTrend" title="Performance metrics history" title-tag="h2" :header-border="false">
          <TrendBars label="Performance metrics, p75 across measured URLs" :series="vitalBars" :releases="releases" />
        </UiCard>
        <UiSkeleton v-else-if="vitalsPending" class="h-64 w-full rounded-(--ui-card-radius)" role="status" aria-label="Loading performance metrics" />
      </div>

      <!-- Scans -->
      <section class="space-y-2" :aria-label="hasTrends ? 'Scans' : undefined">
        <UiSectionHeader v-if="hasTrends" title="Scans" :badge="pairs.length" class="mb-0">
          <template v-if="!isStatic && pairs.length >= 2" #actions>
            <UiButton
              purpose="link"
              size="xs"
              icon="compare"
              :to="compareHref"
            >
              Compare scans
            </UiButton>
          </template>
        </UiSectionHeader>
        <SiteHistoryTable
          :pairs="pairs"
          :readonly="isStatic"
          :comparison-for-pair="comparisonForPair"
          @open="openPair"
          @rescan="rescan"
          @delete="deleteScan"
        />
      </section>
    </template>
  </div>
</template>
