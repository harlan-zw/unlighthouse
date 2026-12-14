<script setup lang="ts">
import type { FactItem } from '#layers/design-system/app/components/data/UiFactsGrid.vue'
import { formatGroupedNumber, useHumanFriendlyNumber } from '#layers/design-system/app/composables/formatting'
import CategorySpark from '~/components/CategorySpark.vue'
import ScoreRing from '~/features/scan/components/ScoreRing.vue'
import { formatInsightSavings } from '~/features/scan/pack-presentation'
import { executionLayerChipProps } from '~/features/scan/riplh'
import { useRouteDetail } from '~/features/scan/route-detail'
import { formatDisplayUrl } from '~/utils/site-url'

const props = withDefaults(defineProps<{
  scanId: string
  path: string
  url?: string
  device?: string
  inSlideover?: boolean
}>(), {
  inSlideover: false,
})

const {
  status,
  scanMetaStatus,
  routeError,
  scanMetaError,
  failedLiveRoute,
  refreshRoute,
  refreshScanMeta,
  routeData,
  rescanning,
  rescanningBrowser,
  canRunBrowserAudit,
  screenshotVisible,
  screenshotExpanded,
  hasScreenshot,
  displayedDevice,
  availableDevices,
  hasMultipleDevices,
  rawLhrUrl,
  lhrDownloadName,
  screenshotFullUrl,
  screenshotImageUrl,
  riplhProvenance,
  riplhBadge,
  escalationTags,
  routeDurationMs,
  performanceSourceText,
  scores,
  cwvMetrics,
  secondaryMetrics,
  categoryAudits,
  scoreToColor,
  categoryScoreLabel,
  formatBytes,
  formatMetric,
  metricColor,
  severityColor,
  parseMarkdownLinks,
  hasVisibleContent,
  hasNonZeroSavings,
  backToRoutes,
  rescanRoute,
  rescanWithBrowser,
} = useRouteDetail({
  scanId: () => props.scanId,
  path: () => props.path,
  url: () => props.url,
  device: () => props.device,
  inSlideover: () => props.inSlideover,
})

const { fmtMs, fmtTimestamp } = createFormatters()
const isStatic = useIsStatic()
const failedLayerChip = computed(() => executionLayerChipProps(failedLiveRoute.value?.layer))

const deviceToggleOptions = computed(() =>
  availableDevices.value.map(d => ({
    value: d,
    label: d.charAt(0).toUpperCase() + d.slice(1),
    icon: d === 'mobile'
      ? 'smartphone'
      : 'monitor',
  })),
)

const measurementFacts = computed<FactItem[]>(() => {
  const provenance = routeData.value?.provenance
  if (!provenance)
    return []
  const items: FactItem[] = []
  if (provenance.capturedAt) {
    items.push({
      label: 'Captured at',
      value: fmtTimestamp(provenance.capturedAt),
      wrap: true,
    })
  }
  if (provenance.lighthouseVersion)
    items.push({ label: 'Lighthouse version', value: provenance.lighthouseVersion })
  if (routeData.value?.route?.device) {
    const dev = routeData.value.route.device
    items.push({ label: 'Recorded device', value: dev.charAt(0).toUpperCase() + dev.slice(1) })
  }
  if (routeDurationMs.value != null) {
    items.push({
      label: 'Audit duration',
      value: fmtMs(routeDurationMs.value),
    })
  }
  if (provenance.benchmarkIndex != null) {
    items.push({
      label: 'Benchmark index',
      value: formatGroupedNumber(Math.round(provenance.benchmarkIndex)),
    })
  }
  if (riplhBadge.value)
    items.push({ label: 'Auditor / layer', value: riplhBadge.value.text, mono: true })
  if (riplhProvenance.value.browserProvenance?.scriptDiffScore != null) {
    items.push({
      label: 'Script diff score',
      value: useHumanFriendlyNumber(riplhProvenance.value.browserProvenance.scriptDiffScore, 2),
    })
  }
  if (riplhProvenance.value.browserProvenance?.cdpCacheHits != null || riplhProvenance.value.browserProvenance?.cdpCacheMisses != null) {
    items.push({
      label: 'CDP cache',
      value: `${riplhProvenance.value.browserProvenance?.cdpCacheHits ?? 0} hits / ${riplhProvenance.value.browserProvenance?.cdpCacheMisses ?? 0} misses`,
    })
  }
  if (riplhProvenance.value.browserProvenance?.cpuThrottleRate != null)
    items.push({ label: 'CPU throttle', value: `${riplhProvenance.value.browserProvenance.cpuThrottleRate}x` })
  if (performanceSourceText.value) {
    items.push({
      label: 'Performance source',
      value: performanceSourceText.value,
      span: true,
      wrap: true,
    })
  }
  if (provenance.userAgent) {
    items.push({
      label: 'User agent',
      value: provenance.userAgent,
      mono: true,
      span: true,
      wrap: true,
    })
  }
  return items
})

const scoreFillerClasses = computed(() => {
  const n = scores.value.length
  if (!n)
    return []
  const mobileFill = (2 - (n % 2)) % 2
  const smFill = (4 - (n % 4)) % 4
  const lgCols = n >= 5 && !props.inSlideover
    ? 5
    : 4
  const lgFill = (lgCols - (n % lgCols)) % lgCols
  const maxFill = Math.max(mobileFill, smFill, lgFill)
  return Array.from({ length: maxFill }, (_, i) => [
    i < mobileFill
      ? 'block'
      : 'hidden',
    i < smFill
      ? 'sm:block'
      : 'sm:hidden',
    i < lgFill
      ? 'lg:block'
      : 'lg:hidden',
  ].join(' '))
})
</script>

<template>
  <div class="space-y-4">
    <template v-if="!routeData && !inSlideover">
      <UiButton purpose="quiet" size="xs" icon="back" class="min-h-11 lg:min-h-7 -ml-1.5" @click="backToRoutes">
        Routes
      </UiButton>
    </template>

    <QueryError v-if="scanMetaError" :error="scanMetaError" :on-retry="refreshScanMeta" />

    <UiCard v-else-if="failedLiveRoute" size="sm">
      <div class="space-y-3">
        <div class="flex flex-wrap items-center justify-between gap-2">
          <div class="min-w-0 space-y-1">
            <div class="font-mono text-sm font-medium break-all text-default">
              {{ path }}
            </div>
            <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
              <UiChip v-if="failedLiveRoute.device" purpose="count" size="xs">
                <UiIcon :name="failedLiveRoute.device === 'mobile' ? 'smartphone' : 'monitor'" class="size-3" />
                {{ failedLiveRoute.device }}
              </UiChip>
              <UiChip v-if="failedLayerChip" :purpose="failedLayerChip.purpose" :status="failedLayerChip.status" size="xs" mono>
                {{ failedLayerChip.label }}
              </UiChip>
              <span v-if="failedLiveRoute.durationMs != null" class="tabular-nums">
                {{ fmtMs(failedLiveRoute.durationMs) }}
              </span>
              <UiTooltip :text="failedLiveRoute.url" side="top" size="lg" trigger-as="child">
                <a
                  :href="failedLiveRoute.url"
                  target="_blank"
                  rel="noopener noreferrer"
                  class="inline-flex min-h-11 lg:min-h-6 items-center gap-1 rounded-md font-mono hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
                >
                  <UiFavicon :domain="failedLiveRoute.url" :size="14" decorative class="shrink-0" />
                  <span class="truncate">{{ formatDisplayUrl(failedLiveRoute.url) }}</span>
                  <UiIcon name="external" class="size-3 shrink-0" />
                </a>
              </UiTooltip>
            </div>
          </div>
          <UiButton v-if="!isStatic" purpose="secondary" size="sm" :loading="rescanning" icon="refresh" @click="rescanRoute">
            Rescan route
          </UiButton>
        </div>

        <UiAlert
          status="error"
          :title="`Route audit failed${failedLiveRoute.errorCode ? `: ${failedLiveRoute.errorCode}` : ''}`"
          :description="failedLiveRoute.errorMessage || 'No report was saved for this route.'"
        />
      </div>
    </UiCard>

    <QueryError v-else-if="routeError" :error="routeError" :on-retry="refreshRoute" />
    <UiLoadingState v-else-if="status === 'pending' || scanMetaStatus === 'pending'" :rows="3" />
    <UiEmptyState v-else-if="!routeData" icon="file-x" title="Route not found." compact />

    <template v-else>
      <!-- Header with optional Routes back action and device tabs -->
      <div class="flex flex-col items-stretch gap-3 lg:flex-row lg:items-start lg:justify-between">
        <div class="min-w-0 flex-1 space-y-1">
          <div v-if="!inSlideover" class="flex items-center gap-2 min-w-0">
            <UiButton purpose="quiet" size="xs" icon="back" class="min-h-11 lg:min-h-7 shrink-0 -ml-1.5" aria-label="Back to routes" @click="backToRoutes">
              Routes
            </UiButton>
            <span class="text-dimmed shrink-0" aria-hidden="true">/</span>
            <h1 class="text-title font-mono truncate min-w-0">
              {{ routeData.route?.path }}
            </h1>
          </div>
          <div class="flex flex-wrap items-center gap-1.5 text-xs text-muted">
            <UiChip v-if="!hasMultipleDevices" purpose="count" size="xs">
              <UiIcon :name="routeData.route?.device === 'mobile' ? 'smartphone' : 'monitor'" class="size-3" />
              {{ routeData.route?.device }}
            </UiChip>
            <UiChip v-if="riplhBadge" purpose="status" :status="riplhBadge.status" size="xs" mono>
              {{ riplhBadge.text }}
            </UiChip>
            <span v-if="routeDurationMs != null" class="tabular-nums">
              {{ fmtMs(routeDurationMs) }}
            </span>
            <UiChip v-if="routeData.route?.routeName" purpose="tag" size="xs" mono>
              {{ routeData.route.routeName }}
            </UiChip>
            <UiTooltip v-if="routeData.route?.url" :text="routeData.route.url" side="top" size="lg" trigger-as="child">
              <a
                :href="routeData.route.url"
                target="_blank"
                rel="noopener noreferrer"
                class="inline-flex min-h-11 min-w-0 max-w-full items-center gap-1 rounded-md font-mono hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-6"
              >
                <UiFavicon :domain="routeData.route.url" :size="14" decorative class="shrink-0" />
                <span class="truncate">{{ formatDisplayUrl(routeData.route.url) }}</span>
                <UiIcon name="external" class="size-3 shrink-0" />
              </a>
            </UiTooltip>
          </div>
        </div>

        <div class="flex flex-wrap items-center gap-2 shrink-0">
          <UiTogglePill
            v-if="hasMultipleDevices"
            v-model="displayedDevice"
            size="sm"
            label="View as device"
            :options="deviceToggleOptions"
          />
          <template v-if="!isStatic">
            <UiButton
              v-if="routeData.route?.lhrBlobKey"
              purpose="secondary"
              size="sm"
              icon="download"
              :href="rawLhrUrl"
              :download="lhrDownloadName"
              external
              class="min-h-11 lg:min-h-0"
            >
              Download LHR
            </UiButton>
            <UiButton
              v-if="canRunBrowserAudit"
              purpose="secondary"
              size="sm"
              :loading="rescanningBrowser"
              :disabled="rescanning"
              icon="monitor"
              @click="rescanWithBrowser"
            >
              Run browser audit
            </UiButton>
            <UiButton
              purpose="secondary"
              size="sm"
              :loading="rescanning"
              :disabled="rescanningBrowser"
              icon="refresh"
              @click="rescanRoute"
            >
              Rescan route
            </UiButton>
          </template>
        </div>
      </div>

      <!-- Runtime error and warnings first -->
      <UiAlert
        v-if="routeData.provenance?.runtimeError"
        status="error"
        :title="`Runtime Error: ${routeData.provenance.runtimeError.code}`"
        :description="routeData.provenance.runtimeError.message"
      />

      <UiAlert
        v-if="routeData.provenance?.warnings?.length"
        status="warning"
        :title="`Warnings (${routeData.provenance.warnings.length})`"
      >
        <ul class="mt-1 space-y-1 text-xs text-muted">
          <li v-for="(w, i) in routeData.provenance.warnings" :key="i">
            {{ w }}
          </li>
        </ul>
      </UiAlert>

      <!-- Unified Category Scores horizontal strip -->
      <UiCard v-if="scores.length" size="sm" flush>
        <div
          class="grid grid-cols-2 sm:grid-cols-4 gap-px bg-(--ui-border)"
          :class="scores.length >= 5 && !inSlideover ? 'lg:grid-cols-5' : ''"
        >
          <div v-for="s in scores" :key="s.id" class="flex items-center gap-3 bg-(--ui-card-bg) px-3 py-2 sm:px-4 min-w-0">
            <ScoreRing v-if="s.categoryScoreDisplayMode === 'gauge'" :score="s.score" size="sm" class="shrink-0" />
            <div v-else class="flex size-10 shrink-0 items-center justify-center rounded-full border border-default">
              <CategorySpark :category="s.id" :size="18" />
            </div>
            <div class="min-w-0">
              <div class="flex items-center gap-1.5 text-xs font-medium text-default min-w-0">
                <CategorySpark v-if="s.categoryScoreDisplayMode === 'gauge'" :category="s.id" :size="13" />
                <span class="truncate">{{ s.id === 'agentic-browsing' ? 'Agentic' : s.label }}</span>
              </div>
              <div v-if="s.categoryScoreDisplayMode === 'fraction'" class="numerals-display text-sm font-bold" :class="scoreToColor(s.score)">
                {{ categoryScoreLabel(s) }}
              </div>
            </div>
          </div>
          <div
            v-for="(fillerClass, i) in scoreFillerClasses"
            :key="`score-filler-${i}`"
            aria-hidden="true"
            class="bg-(--ui-card-bg)"
            :class="fillerClass"
          />
        </div>
      </UiCard>

      <!-- 2-col hero: Core Web Vitals + Secondary diagnostics + compact click-to-enlarge screenshot -->
      <div
        class="grid grid-cols-1 gap-4 items-start"
        :class="hasScreenshot ? (inSlideover ? 'md:grid-cols-3' : 'lg:grid-cols-3') : ''"
      >
        <UiCard
          size="sm"
          title="Performance metrics"
          title-tag="h2"
          :class="hasScreenshot ? (inSlideover ? 'md:col-span-2' : 'lg:col-span-2') : 'max-w-3xl'"
        >
          <div class="divide-y divide-default">
            <div class="pb-3">
              <div class="text-mini font-medium text-muted mb-2">
                Core Web Vitals
              </div>
              <div class="grid divide-x divide-default" :class="cwvMetrics.length >= 3 ? 'grid-cols-3' : 'grid-cols-2'">
                <div v-for="m in cwvMetrics" :key="m.label" class="px-2 py-1 text-center">
                  <div class="flex justify-center text-xs text-muted mb-1">
                    <UiHelpLabel v-if="m.description" :text="m.label" :tooltip="m.description" />
                    <span v-else>{{ m.label }}</span>
                  </div>
                  <div class="numerals-display text-lg font-semibold" :class="metricColor(m.label, m.value)">
                    {{ formatMetric(m.value, m.unit) }}
                  </div>
                </div>
              </div>
            </div>

            <div class="pt-3">
              <div class="text-mini font-medium text-muted mb-2">
                Diagnostic metrics
              </div>
              <div class="grid grid-cols-2 sm:grid-cols-4 gap-y-3 sm:divide-x divide-default">
                <div v-for="m in secondaryMetrics" :key="m.label" class="px-2 py-1 text-center">
                  <div class="flex justify-center text-xs text-muted mb-0.5">
                    <UiHelpLabel v-if="m.description" :text="m.label" :tooltip="m.description" />
                    <span v-else>{{ m.label }}</span>
                  </div>
                  <div class="numerals-display text-base font-semibold" :class="metricColor(m.label, m.value)">
                    {{ formatMetric(m.value, m.unit) }}
                  </div>
                </div>
              </div>
            </div>
          </div>
        </UiCard>

        <UiCard v-if="hasScreenshot" size="sm" title="Visual" title-tag="h2" :class="inSlideover ? 'md:col-span-1' : 'lg:col-span-1'">
          <template #actions>
            <div class="flex items-center gap-1">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="view"
                class="min-h-11 lg:min-h-6"
                @click="screenshotExpanded = true"
              >
                Enlarge
              </UiButton>
              <UiButton
                purpose="quiet"
                size="xs"
                trailing-icon="external"
                :href="screenshotFullUrl"
                external
                target="_blank"
                rel="noopener noreferrer"
                class="min-h-11 lg:min-h-6"
              >
                Open
              </UiButton>
            </div>
          </template>
          <button
            type="button"
            class="group relative block w-full max-h-[220px] overflow-hidden rounded-md border border-default bg-(--ui-input-bg) text-left cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
            aria-label="Enlarge full-page screenshot"
            @click="screenshotExpanded = true"
          >
            <img
              :src="screenshotImageUrl"
              :width="routeData.route?.device === 'desktop' ? 1440 : 390"
              :height="routeData.route?.device === 'desktop' ? 900 : 844"
              loading="lazy"
              :alt="`Screenshot of ${routeData.route?.path} on ${routeData.route?.device}`"
              class="block w-full h-auto object-top"
              @error="screenshotVisible = false"
            >
          </button>
        </UiCard>
      </div>

      <UModal v-if="hasScreenshot" v-model:open="screenshotExpanded" :title="`Screenshot: ${routeData.route?.path}`" :ui="{ content: 'sm:max-w-4xl' }">
        <template #body>
          <div class="space-y-3">
            <div class="max-h-[75dvh] overflow-y-auto rounded-md border border-default bg-(--ui-input-bg)">
              <img
                :src="screenshotImageUrl"
                :width="routeData.route?.device === 'desktop' ? 1440 : 390"
                :height="routeData.route?.device === 'desktop' ? 900 : 844"
                :alt="`Full-page screenshot of ${routeData.route?.path} on ${routeData.route?.device}`"
                class="mx-auto block w-full h-auto"
              >
            </div>
            <div class="flex justify-end">
              <UiButton
                purpose="quiet"
                size="xs"
                trailing-icon="external"
                :href="screenshotFullUrl"
                external
                target="_blank"
                rel="noopener noreferrer"
              >
                Open original image
              </UiButton>
            </div>
          </div>
        </template>
      </UModal>

      <!-- Flattened Measurement details disclosure -->
      <UiCard v-if="routeData.provenance" size="sm">
        <UiDisclosure label="Measurement details">
          <div class="space-y-3">
            <div v-if="escalationTags.length" class="flex flex-wrap items-center gap-1.5">
              <span class="text-xs text-muted mr-1">Escalation signals:</span>
              <UiChip
                v-for="tag in escalationTags"
                :key="tag.key"
                purpose="status"
                :status="tag.status"
                size="xs"
              >
                {{ tag.label }}
              </UiChip>
            </div>
            <UiFactsGrid v-if="measurementFacts.length" :facts="measurementFacts" :columns="3" />
          </div>
        </UiDisclosure>
      </UiCard>

      <!-- Category Sections -->
      <template v-for="cat in categoryAudits" :key="cat.id">
        <!-- Collapse 0-failing category cards into 1-line UiDisclosure strips -->
        <UiCard
          v-if="cat.failing.length === 0"
          size="sm"
        >
          <UiDisclosure :label="cat.label" :count="`${cat.passing.length} passed`">
            <div class="space-y-3">
              <UAccordion
                v-if="cat.passing.length"
                :items="cat.passing.map(a => ({ ...a, value: a.id }))"
                type="multiple"
                class="w-full"
                :ui="{
                  trigger: 'px-2 py-2 focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented',
                  content: 'px-2 pb-2',
                  label: 'min-w-0 flex-1',
                  trailingIcon: 'shrink-0',
                }"
              >
                <template #default="{ item: audit }">
                  <div class="flex items-center gap-2 text-left text-sm">
                    <UiIcon name="check" class="size-3.5 text-muted shrink-0" />
                    <span class="text-muted">{{ audit.title || audit.id }}</span>
                    <span v-if="audit.displayValue" class="text-muted text-sm tabular-nums ml-auto mr-4 shrink-0">
                      {{ audit.displayValue }}
                    </span>
                  </div>
                </template>
                <template #content="{ item: audit }">
                  <div class="space-y-2 pt-1 pb-2">
                    <p v-if="audit.description" class="text-xs text-muted">
                      <template v-for="(part, partIndex) in parseMarkdownLinks(audit.description)" :key="partIndex">
                        <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" class="underline text-highlighted hover:text-default">{{ part.text }}</a>
                        <span v-else>{{ part.text }}</span>
                      </template>
                    </p>
                    <div v-if="audit.items?.filter(hasVisibleContent).length" class="divide-y divide-default">
                      <template v-for="(item, idx) in audit.items.slice(0, 10)" :key="idx">
                        <div v-if="hasVisibleContent(item)" class="py-2 text-xs">
                          <div v-if="item.url" class="font-mono break-all text-muted">
                            {{ formatDisplayUrl(item.url) }}
                          </div>
                          <CodeBlock v-if="item.node?.snippet" :code="item.node.snippet" dense class="mt-1" />
                          <CodeBlock v-if="item.snippet" :code="item.snippet" dense class="mt-1" />
                          <div class="flex gap-2 mt-1 flex-wrap tabular-nums">
                            <span v-if="item.totalBytes" class="text-muted">{{ formatBytes(item.totalBytes) }}</span>
                            <span v-if="item.transferSize" class="text-muted">{{ formatBytes(item.transferSize) }} transferred</span>
                          </div>
                        </div>
                      </template>
                    </div>
                  </div>
                </template>
              </UAccordion>

              <UiDisclosure v-for="group in cat.otherGroups" :key="group.label" :label="group.label" :count="group.audits.length">
                <div class="divide-y divide-default">
                  <div v-for="audit in group.audits" :key="audit.id" class="space-y-1 py-2 text-sm text-muted">
                    <p>{{ audit.title || audit.id }}</p>
                    <p v-if="audit.displayValue" class="text-xs">
                      {{ audit.displayValue }}
                    </p>
                    <p v-if="audit.errorMessage" class="text-xs text-error">
                      {{ audit.errorMessage }}
                    </p>
                    <p v-if="audit.description" class="text-xs">
                      <template v-for="(part, partIndex) in parseMarkdownLinks(audit.description)" :key="partIndex">
                        <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" class="underline text-highlighted">{{ part.text }}</a>
                        <span v-else>{{ part.text }}</span>
                      </template>
                    </p>
                  </div>
                </div>
              </UiDisclosure>
            </div>
          </UiDisclosure>
        </UiCard>

        <UiCard v-else size="sm">
          <template #header>
            <div class="flex items-center justify-between">
              <h2 class="text-heading text-default flex items-center gap-2">
                <CategorySpark :category="cat.id" :size="15" />
                {{ cat.label }}
              </h2>
              <div class="flex items-center gap-2">
                <UiChip purpose="status" status="error" size="sm" tabular>
                  {{ cat.failing.length }} failing
                </UiChip>
                <UiChip v-if="cat.passing.length" purpose="status" status="neutral" size="sm" tabular>
                  {{ cat.passing.length }} passed
                </UiChip>
              </div>
            </div>
          </template>
          <div class="space-y-3">
            <!-- Failing audits (auto-expand first when 1-3 exist) -->
            <UAccordion
              :key="`${routeData.route?.url}:${routeData.route?.device}:${cat.id}`"
              :items="cat.failing.map(a => ({ ...a, value: a.id }))"
              :default-value="cat.failing.length >= 1 && cat.failing.length <= 3 && cat.failing[0] ? [cat.failing[0].id] : undefined"
              type="multiple"
              class="w-full"
              :ui="{
                trigger: 'px-2 py-2 focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented',
                content: 'px-2 pb-2',
                label: 'min-w-0 flex-1',
                trailingIcon: 'shrink-0',
              }"
            >
              <template #default="{ item: audit }">
                <div class="flex items-center gap-2 text-left text-sm">
                  <UiSeverityDot :severity="severityColor(audit.severity)" :label="audit.severity ?? undefined" class="shrink-0 capitalize" />
                  <span>{{ audit.title || audit.id }}</span>
                  <span v-if="audit.displayValue" class="text-muted text-xs tabular-nums ml-auto mr-4 shrink-0">
                    {{ audit.displayValue }}
                  </span>
                </div>
              </template>
              <template #content="{ item: audit }">
                <div class="space-y-3 pt-2 pb-2">
                  <p v-if="audit.description" class="text-xs text-muted">
                    <template v-for="(part, partIndex) in parseMarkdownLinks(audit.description)" :key="partIndex">
                      <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" class="underline text-highlighted hover:text-default">{{ part.text }}</a>
                      <span v-else>{{ part.text }}</span>
                    </template>
                  </p>
                  <div v-if="audit.metricSavings && hasNonZeroSavings(audit.metricSavings)" class="flex gap-2 flex-wrap">
                    <template v-for="(val, key) in audit.metricSavings" :key="key">
                      <UiChip v-if="typeof val === 'number' ? val > 0 : !!val" purpose="count">
                        {{ key }}: {{ formatInsightSavings(String(key), val) }}
                      </UiChip>
                    </template>
                  </div>
                  <div v-if="audit.items?.filter(hasVisibleContent).length" class="divide-y divide-default">
                    <template v-for="(item, idx) in audit.items.slice(0, 20)" :key="idx">
                      <div v-if="hasVisibleContent(item)" class="py-2 text-xs">
                        <div v-if="item.url" class="font-mono break-all text-muted">
                          {{ formatDisplayUrl(item.url) }}
                        </div>
                        <CodeBlock v-if="item.node?.snippet" :code="item.node.snippet" dense class="mt-1" />
                        <CodeBlock v-if="item.snippet" :code="item.snippet" dense class="mt-1" />
                        <div v-if="item.node?.nodeLabel" class="text-muted mt-1">
                          {{ item.node.nodeLabel }}
                        </div>
                        <div v-if="item.reason" class="text-muted mt-1">
                          {{ item.reason }}
                        </div>
                        <div class="flex gap-2 mt-1 flex-wrap tabular-nums">
                          <span v-if="item.wastedBytes" class="text-warning">{{ formatBytes(item.wastedBytes) }} wasted</span>
                          <span v-if="item.wastedMs" class="text-warning">{{ fmtMs(item.wastedMs) }} wasted</span>
                          <span v-if="item.totalBytes" class="text-muted">{{ formatBytes(item.totalBytes) }} total</span>
                          <span v-if="item.transferSize" class="text-muted">{{ formatBytes(item.transferSize) }} transferred</span>
                          <span v-if="item.blockingTime" class="text-warning">{{ fmtMs(item.blockingTime) }} blocking</span>
                        </div>
                      </div>
                    </template>
                  </div>
                </div>
              </template>
            </UAccordion>

            <USeparator v-if="cat.passing.length || cat.otherGroups.length" />

            <!-- Passed audits (collapsible) -->
            <UiDisclosure v-if="cat.passing.length" label="Passed audits" :count="cat.passing.length">
              <UAccordion
                :items="cat.passing.map(a => ({ ...a, value: a.id }))"
                type="multiple"
                class="w-full mt-2"
                :ui="{
                  trigger: 'px-2 py-2 focus-visible:outline-0 focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-accented',
                  content: 'px-2 pb-2',
                  label: 'min-w-0 flex-1',
                  trailingIcon: 'shrink-0',
                }"
              >
                <template #default="{ item: audit }">
                  <div class="flex items-center gap-2 text-left text-sm">
                    <UiIcon name="check" class="size-3.5 text-muted shrink-0" />
                    <span class="text-muted">{{ audit.title || audit.id }}</span>
                    <span v-if="audit.displayValue" class="text-muted text-sm tabular-nums ml-auto mr-4 shrink-0">
                      {{ audit.displayValue }}
                    </span>
                  </div>
                </template>
                <template #content="{ item: audit }">
                  <div class="space-y-2 pt-1 pb-2">
                    <p v-if="audit.description" class="text-xs text-muted">
                      <template v-for="(part, partIndex) in parseMarkdownLinks(audit.description)" :key="partIndex">
                        <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" class="underline text-highlighted hover:text-default">{{ part.text }}</a>
                        <span v-else>{{ part.text }}</span>
                      </template>
                    </p>
                    <div v-if="audit.items?.filter(hasVisibleContent).length" class="divide-y divide-default">
                      <template v-for="(item, idx) in audit.items.slice(0, 10)" :key="idx">
                        <div v-if="hasVisibleContent(item)" class="py-2 text-xs">
                          <div v-if="item.url" class="font-mono break-all text-muted">
                            {{ formatDisplayUrl(item.url) }}
                          </div>
                          <CodeBlock v-if="item.node?.snippet" :code="item.node.snippet" dense class="mt-1" />
                          <CodeBlock v-if="item.snippet" :code="item.snippet" dense class="mt-1" />
                          <div class="flex gap-2 mt-1 flex-wrap tabular-nums">
                            <span v-if="item.totalBytes" class="text-muted">{{ formatBytes(item.totalBytes) }}</span>
                            <span v-if="item.transferSize" class="text-muted">{{ formatBytes(item.transferSize) }} transferred</span>
                          </div>
                        </div>
                      </template>
                    </div>
                  </div>
                </template>
              </UAccordion>
            </UiDisclosure>

            <!-- Not Applicable (collapsible) -->
            <UiDisclosure v-for="group in cat.otherGroups" :key="group.label" :label="group.label" :count="group.audits.length">
              <div class="divide-y divide-default">
                <div v-for="audit in group.audits" :key="audit.id" class="space-y-1 py-2 text-sm text-muted">
                  <p>{{ audit.title || audit.id }}</p>
                  <p v-if="audit.displayValue" class="text-xs">
                    {{ audit.displayValue }}
                  </p>
                  <p v-if="audit.errorMessage" class="text-xs text-error">
                    {{ audit.errorMessage }}
                  </p>
                  <p v-if="audit.description" class="text-xs">
                    <template v-for="(part, partIndex) in parseMarkdownLinks(audit.description)" :key="partIndex">
                      <a v-if="part.href" :href="part.href" target="_blank" rel="noopener noreferrer" class="underline text-highlighted">{{ part.text }}</a>
                      <span v-else>{{ part.text }}</span>
                    </template>
                  </p>
                </div>
              </div>
            </UiDisclosure>
          </div>
        </UiCard>
      </template>

      <!-- Stack Packs -->
      <UiCard v-if="routeData.stackPacks?.length" size="sm" title="Framework recommendations" title-tag="h2">
        <div v-for="pack in routeData.stackPacks" :key="pack.id" class="mb-4 last:mb-0">
          <div class="text-sm font-medium mb-1">
            {{ pack.title }}
          </div>
          <div v-for="(desc, auditId) in pack.descriptions" :key="auditId" class="text-xs text-muted ml-4 mb-1">
            <span class="font-mono text-highlighted">{{ auditId }}</span>: {{ desc }}
          </div>
        </div>
      </UiCard>

      <!-- Entities -->
      <UiCard v-if="routeData.entities?.length" size="sm" title="Third-party entities" title-tag="h2">
        <div class="flex flex-wrap gap-2">
          <UiChip v-for="entity in routeData.entities" :key="entity.name" :purpose="entity.isFirstParty ? 'status' : 'count'" :status="entity.isFirstParty ? 'info' : 'neutral'">
            {{ entity.name }}
          </UiChip>
        </div>
      </UiCard>
    </template>
  </div>
</template>
