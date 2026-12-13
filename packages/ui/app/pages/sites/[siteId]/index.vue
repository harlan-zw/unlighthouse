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
  comparisonForPair,
  effectiveDevice,
  loading,
  isEmpty,
  histError,
  refreshHistory,
} = useSiteOverview()

usePageTitle(computed(() => `Site Overview - ${formatTitleSite(siteName.value)}`))
const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()
</script>

<template>
  <div class="site-overview space-y-4">
    <!-- Header -->
    <div class="flex flex-wrap items-center justify-between gap-3">
      <div class="flex items-center gap-2.5 min-w-0">
        <UiFavicon :domain="slug" :size="24" :alt="`${siteName} favicon`" class="shrink-0" />
        <div class="flex flex-wrap items-baseline gap-x-2.5 gap-y-0.5 min-w-0">
          <h1 class="text-title truncate">
            {{ siteName }}
          </h1>
          <a :href="siteUrl" target="_blank" rel="noopener noreferrer" class="text-xs font-mono text-muted hover:text-default inline-flex items-center gap-1 truncate">
            {{ siteUrl }}
            <UiIcon name="external" class="size-3 shrink-0" />
          </a>
        </div>
      </div>
      <div v-if="hasBoth || !isStatic" class="flex flex-wrap items-center gap-2">
        <UTabs
          v-if="hasBoth"
          v-model="deviceFilter"
          :content="false"
          size="xs"
          :items="[
            { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
            { value: 'desktop', label: 'Desktop', icon: 'monitor' },
          ]"
        />
        <template v-if="!isStatic">
          <UiButton v-if="canCompare" purpose="secondary" size="sm" icon="compare" class="min-h-11 sm:min-h-0" @click="compareLatest">
            Compare latest two
          </UiButton>
          <UiButton purpose="cta" size="sm" icon="add" class="min-h-11 sm:min-h-0" @click="openRunScan(siteUrl)">
            Run scan
          </UiButton>
        </template>
      </div>
    </div>

    <QueryError v-if="histError" :error="histError" :on-retry="refreshHistory" />

    <UiLoadingState v-else-if="loading" :rows="3" />

    <UiEmptyState v-else-if="isEmpty" icon="radar" :title="isStatic ? 'No scans were included for this site.' : 'Run a scan to build this site\'s history.'" compact>
      <UiButton v-if="!isStatic" purpose="cta" size="sm" @click="openRunScan(siteUrl)">
        Run first scan
      </UiButton>
    </UiEmptyState>

    <template v-else>
      <UiSummaryStrip
        v-if="!hasScoreTrend && !hasVitalsTrend"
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
      <div>
        <div class="flex items-center justify-between gap-2 mb-2">
          <h2 class="text-sm font-medium text-muted">
            Scans
          </h2>
          <UiHelpLabel
            v-if="!isStatic"
            :text="effectiveDevice"
            :tooltip="canCompare ? 'Comparisons use older completed scans for the selected device from loaded history.' : 'No older eligible scan in loaded history.'"
          />
        </div>
        <SiteHistoryTable
          :pairs="pairs"
          :readonly="isStatic"
          :comparison-for-pair="comparisonForPair"
          @open="openPair"
          @rescan="rescan"
          @delete="deleteScan"
        />
      </div>
    </template>
  </div>
</template>

<style scoped>
@media (max-width: 767px) {
  .site-overview :deep(button),
  .site-overview :deep([role='tab']) {
    min-height: 44px;
    min-width: 44px;
  }
}
</style>
