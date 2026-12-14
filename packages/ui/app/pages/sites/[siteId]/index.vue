<script setup lang="ts">
import SiteHistoryTable from '~/features/sites/components/SiteHistoryTable.vue'
import TrendChart from '~/features/sites/components/TrendChart.vue'
import { useSiteOverview } from '~/features/sites/overview'

definePageMeta({ layout: 'site' })

const {
  slug,
  siteUrl,
  siteName,
  hasBoth,
  deviceFilter,
  showReleases,
  releaseMarkers,
  hasReleases,
  scoreSeries,
  hasScoreTrend,
  vitalsStatus,
  vitals,
  vitalsSeries,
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
const hasTrends = computed(() => hasScoreTrend.value || hasVitalsTrend.value)
</script>

<template>
  <div class="site-overview space-y-4">
    <QueryError v-if="histError" :error="histError" :on-retry="refreshHistory" />

    <UiLoadingState v-else-if="loading" :rows="3" />

    <UiEmptyState v-else-if="isEmpty" icon="radar" :title="isStatic ? 'No scans were included for this site.' : 'Run a scan to build this site\'s history.'" compact>
      <UiButton v-if="!isStatic" purpose="cta" size="sm" @click="openRunScan(siteUrl)">
        Run scan
      </UiButton>
    </UiEmptyState>

    <template v-else>
      <!-- Single-row section toolbar -->
      <div class="flex flex-wrap items-center justify-between gap-3">
        <div class="flex items-center gap-2 min-w-0">
          <h1 class="text-heading text-default">
            {{ hasTrends ? 'Performance trends' : 'Scans' }}
          </h1>
          <UiChip v-if="!hasTrends" purpose="count" size="xs" tabular>
            {{ pairs.length }}
          </UiChip>
        </div>

        <div v-if="hasBoth || !isStatic" class="flex flex-wrap items-center gap-2">
          <UTabs
            v-if="hasBoth"
            v-model="deviceFilter"
            :content="false"
            size="xs"
            :ui="{ trigger: 'min-h-11 min-w-11 sm:min-h-0 sm:min-w-0' }"
            :items="[
              { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
              { value: 'desktop', label: 'Desktop', icon: 'monitor' },
            ]"
          />
          <template v-if="!isStatic">
            <UiButton v-if="canCompare" purpose="secondary" size="sm" icon="compare" class="min-h-11 sm:min-h-8" @click="compareLatest">
              Compare latest two
            </UiButton>
            <UiButton purpose="cta" size="sm" icon="radar" class="min-h-11 sm:min-h-8" @click="openRunScan(siteUrl)">
              Run scan
            </UiButton>
          </template>
        </div>
      </div>

      <UiSummaryStrip
        v-if="!hasTrends"
        status="neutral"
        title="Trend charts appear after 2 completed scans for this device."
      />

      <template v-else>
        <!-- Score trend -->
        <UiCard v-if="hasScoreTrend" size="sm" title="Category scores over time" title-tag="h2">
          <template v-if="hasReleases" #actions>
            <USwitch
              :model-value="showReleases"
              label="Show releases"
              size="sm"
              @update:model-value="(v: boolean) => showReleases = v"
            />
          </template>
          <TrendChart label="Category scores over time" :series="scoreSeries" :y-min="0" :y-max="100" :height="170" :markers="showReleases ? releaseMarkers : []" />
        </UiCard>

        <!-- Web vitals trend -->
        <UiCard v-if="hasVitalsTrend" size="sm" title="Performance metrics history" title-tag="h2">
          <template v-if="vitalsStatus === 'pending' || (!hasScoreTrend && hasReleases)" #actions>
            <div class="flex flex-wrap items-center gap-3">
              <span v-if="vitalsStatus === 'pending'" class="text-xs text-muted inline-flex items-center gap-1">
                <UiIcon name="loading" class="size-3.5 animate-spin" /> Loading performance metrics
              </span>
              <USwitch
                v-if="!hasScoreTrend && hasReleases"
                :model-value="showReleases"
                label="Show releases"
                size="sm"
                @update:model-value="(v: boolean) => showReleases = v"
              />
            </div>
          </template>
          <div class="grid gap-4 lg:grid-cols-3">
            <div v-for="m in vitals" :key="m.key">
              <TrendChart
                :series="vitalsSeries(m.key, m.label, m.color)"
                :label="`${m.label}, p75 across measured URLs over time`"
                :format="m.fmt"
                :show-legend="true"
                :height="110"
                :markers="showReleases ? releaseMarkers : []"
                :marker-pills="false"
              />
            </div>
          </div>
        </UiCard>
      </template>

      <!-- Scans -->
      <section class="space-y-2" :aria-label="hasTrends ? 'Scans' : undefined">
        <div v-if="hasTrends" class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2">
            <h2 class="text-heading text-default">
              Scans
            </h2>
            <UiChip purpose="count" size="xs" tabular>
              {{ pairs.length }}
            </UiChip>
          </div>
          <UiButton
            v-if="!isStatic && pairs.length >= 2"
            purpose="link"
            size="xs"
            icon="compare"
            :to="compareHref"
          >
            Compare
          </UiButton>
        </div>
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
