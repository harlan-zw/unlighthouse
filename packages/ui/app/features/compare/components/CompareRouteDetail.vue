<script setup lang="ts">
import type { CompareRouteRow, ScanId } from '@unlighthouse/contracts'
import type { CompareMetric } from '~/features/compare/presentation'
import { shouldOpenInSlideover } from '~/composables/useRouteInspector'
import {
  CATEGORY_METRICS,
  compareRowKey,
  compareStatusSemantic,
  createComparePresentation,
  describeTriggeredMetrics,
  DIAGNOSTIC_METRICS,
  formatMetricDelta,
  PERFORMANCE_METRICS,
} from '~/features/compare/presentation'
import { createScreenshotUrl } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'
import { formatDisplayUrl } from '~/utils/site-url'

const props = withDefaults(defineProps<{
  row: CompareRouteRow
  siteId: string
  baseScanId?: ScanId
  currentScanId?: ScanId
  appliedThresholds: Record<string, string>
  allRows?: CompareRouteRow[]
  hasPrev?: boolean
  hasNext?: boolean
  positionLabel?: string
  showStepControls?: boolean
  inSlideover?: boolean
}>(), {
  baseScanId: undefined,
  currentScanId: undefined,
  allRows: () => [],
  hasPrev: false,
  hasNext: false,
  positionLabel: undefined,
  showStepControls: false,
  inSlideover: false,
})

const emit = defineEmits<{
  step: [dir: -1 | 1]
  beforeInspect: []
}>()

const { openInspect } = useRouteInspector()
const { fmtMetric } = createFormatters()
const screenshotUrl = createScreenshotUrl()

const presentation = computed(() => createComparePresentation({
  thresholds: props.appliedThresholds,
  fmtMetric,
}))

const triggered = computed(() => describeTriggeredMetrics(props.row, props.appliedThresholds))

const manualDiagnosticsOverride = ref<boolean | null>(null)
const baseImgBroken = ref(false)
const currentImgBroken = ref(false)
const screenshotExpanded = ref(false)

watch(
  () => [
    compareRowKey(props.row),
    props.baseScanId,
    props.currentScanId,
  ],
  () => {
    manualDiagnosticsOverride.value = null
    baseImgBroken.value = false
    currentImgBroken.value = false
    screenshotExpanded.value = false
  },
)

const diagnosticsExpanded = computed(() =>
  manualDiagnosticsOverride.value ?? triggered.value.diagnosticTriggered,
)

function toggleDiagnostics() {
  manualDiagnosticsOverride.value = !diagnosticsExpanded.value
}

const baseRouteLink = computed(() => {
  if (!props.row.base || !props.baseScanId)
    return undefined
  return scanRouteLink(
    `/sites/${encodeURIComponent(props.siteId)}/scans/${props.baseScanId}`,
    props.row.path,
    props.row.device,
    props.row.url,
  )
})

const currentRouteLink = computed(() => {
  if (!props.row.current || !props.currentScanId)
    return undefined
  return scanRouteLink(
    `/sites/${encodeURIComponent(props.siteId)}/scans/${props.currentScanId}`,
    props.row.path,
    props.row.device,
    props.row.url,
  )
})

function openSideInspect(side: 'base' | 'current', event: MouseEvent) {
  if (!shouldOpenInSlideover(event))
    return
  const targetScanId = side === 'base'
    ? props.baseScanId
    : props.currentScanId
  if (!targetScanId)
    return
  const hasSide = side === 'base'
    ? props.row.base
    : props.row.current
  if (!hasSide)
    return
  event.preventDefault()
  emit('beforeInspect')
  const siblings = props.allRows
    .filter(item => (side === 'base'
      ? item.base != null
      : item.current != null))
    .map(item => ({
      path: item.path,
      url: item.url,
      device: item.device,
    }))
  openInspect({
    scanId: targetScanId,
    path: props.row.path,
    url: props.row.url,
    device: props.row.device,
    siblings: siblings.length ? siblings : undefined,
  })
}

const baseScreenshotSrc = computed(() => {
  if (!props.row.base || !props.baseScanId)
    return ''
  return screenshotUrl(props.baseScanId, props.row.path, props.row.device)
})

const currentScreenshotSrc = computed(() => {
  if (!props.row.current || !props.currentScanId)
    return ''
  return screenshotUrl(props.currentScanId, props.row.path, props.row.device)
})

const showBaseScreenshot = computed(() => Boolean(baseScreenshotSrc.value) && !baseImgBroken.value)
const showCurrentScreenshot = computed(() => Boolean(currentScreenshotSrc.value) && !currentImgBroken.value)
const hasAnyScreenshot = computed(() => showBaseScreenshot.value || showCurrentScreenshot.value)

const detailGroups: ReadonlyArray<{
  id: string
  label: string
  tooltip?: string
  metrics: CompareMetric[]
}> = [
  {
    id: 'categories',
    label: 'Categories',
    metrics: CATEGORY_METRICS,
  },
  {
    id: 'performance',
    label: 'Performance metrics',
    tooltip: 'Lab values can vary on parallel single-sample runs. Run with --samples 3 for stability.',
    metrics: PERFORMANCE_METRICS,
  },
]

function rowDeltaDisplay(metric: CompareMetric) {
  const rawDelta = props.row.deltas?.[metric.key]
  const baseVal = props.row.base?.[metric.key]
  const currentVal = props.row.current?.[metric.key]
  const formatted = formatMetricDelta(rawDelta, metric.score, metric.key, baseVal, currentVal)
  if (formatted === '0') {
    return {
      text: '0',
      klass: 'text-muted',
      mutedByThreshold: false,
    }
  }
  const { klass, mutedByThreshold } = presentation.value.deltaClassWithThreshold(
    rawDelta,
    metric.score,
    metric.thresholdKey,
  )
  return {
    text: formatted,
    klass,
    mutedByThreshold,
  }
}

function metricRowHighlight(key: CompareMetric['key']): string {
  if (triggered.value.regressedKeys.has(key))
    return 'bg-error/5'
  return ''
}

const detailGroupRows = computed(() =>
  detailGroups.map(group => ({
    ...group,
    rows: group.metrics.map(metric => ({
      metric,
      delta: rowDeltaDisplay(metric),
    })),
  })),
)

const diagnosticRows = computed(() =>
  DIAGNOSTIC_METRICS.map(metric => ({
    metric,
    delta: rowDeltaDisplay(metric),
  })),
)
</script>

<template>
  <div class="space-y-4">
    <!-- Route identity + step controls + Inspect links -->
    <div class="space-y-2">
      <div class="flex items-start justify-between gap-2">
        <div class="min-w-0 flex-1 space-y-1">
          <h2 v-if="!inSlideover" class="font-mono text-sm font-medium break-all text-default">
            {{ row.path || formatDisplayUrl(row.url) }}
          </h2>
          <p class="flex items-center gap-1.5 font-mono text-xs text-muted break-all">
            <UiFavicon :domain="row.url" :size="14" decorative class="shrink-0" />
            <span>{{ formatDisplayUrl(row.url) }}</span>
          </p>
        </div>
        <div v-if="showStepControls" class="flex shrink-0 items-center gap-1">
          <span v-if="positionLabel" class="mr-1 text-xs text-muted tabular-nums">
            {{ positionLabel }}
          </span>
          <UiTooltip text="Previous route" trigger-as="child">
            <UiButton
              purpose="quiet"
              size="xs"
              icon="chevron-left"
              :disabled="!hasPrev"
              aria-label="Previous route"
              class="min-h-11 min-w-11 justify-center lg:min-h-7 lg:min-w-7"
              @click="emit('step', -1)"
            />
          </UiTooltip>
          <UiTooltip text="Next route" trigger-as="child">
            <UiButton
              purpose="quiet"
              size="xs"
              icon="chevron-right"
              :disabled="!hasNext"
              aria-label="Next route"
              class="min-h-11 min-w-11 justify-center lg:min-h-7 lg:min-w-7"
              @click="emit('step', 1)"
            />
          </UiTooltip>
        </div>
      </div>

      <div class="flex flex-wrap items-center gap-2">
        <UiChip purpose="count" size="xs">
          <UiIcon :name="row.device === 'mobile' ? 'smartphone' : 'monitor'" class="size-3" />
          {{ row.device }}
        </UiChip>
        <UiStatusBadge :status="compareStatusSemantic(row.status)" :label="row.status" class="capitalize" />
        <div class="ml-auto flex flex-wrap items-center gap-2">
          <NuxtLink
            v-if="baseRouteLink"
            :to="baseRouteLink"
            class="inline-flex min-h-11 items-center gap-1 rounded-md px-1.5 text-xs text-muted hover:text-default hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-6"
            @click="openSideInspect('base', $event)"
          >
            Inspect Base
            <UiIcon name="arrow-up-right" class="size-3" aria-hidden="true" />
          </NuxtLink>
          <NuxtLink
            v-if="currentRouteLink"
            :to="currentRouteLink"
            class="inline-flex min-h-11 items-center gap-1 rounded-md px-1.5 text-xs text-default font-medium hover:underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented lg:min-h-6"
            @click="openSideInspect('current', $event)"
          >
            Inspect Current
            <UiIcon name="arrow-up-right" class="size-3" aria-hidden="true" />
          </NuxtLink>
        </div>
      </div>
    </div>

    <!-- Triggered metric callout -->
    <UiAlert
      v-if="triggered.summaryText"
      :status="row.status === 'regressed' ? 'error' : 'success'"
      :animated="false"
    >
      {{ triggered.summaryText }}
    </UiAlert>

    <!-- Metric breakdown table -->
    <UiTableShell
      :bordered="inSlideover"
      compact
      size="sm"
      label="Route metric comparison"
      class="min-w-0"
    >
      <template #head>
        <UiTableTh>Metric</UiTableTh>
        <UiTableTh numeric>
          Base
        </UiTableTh>
        <UiTableTh numeric>
          Current
        </UiTableTh>
        <UiTableTh numeric>
          Delta
        </UiTableTh>
      </template>

      <template v-for="group in detailGroupRows" :key="group.id">
        <tr class="border-b border-default bg-(--ui-card-bg-subtle)">
          <th colspan="4" scope="colgroup" class="px-3 py-1.5 text-left text-label text-muted font-medium">
            <UiHelpLabel v-if="group.tooltip" :text="group.label" :tooltip="group.tooltip" />
            <span v-else>{{ group.label }}</span>
          </th>
        </tr>
        <tr
          v-for="item in group.rows"
          :key="item.metric.key"
          class="border-b border-default last:border-0"
          :class="metricRowHighlight(item.metric.key)"
        >
          <UiTableTd size="sm" row-header class="font-medium">
            <span class="inline-flex items-center gap-1.5">
              <UiValenceDot v-if="triggered.regressedKeys.has(item.metric.key)" direction="down" />
              <UiHelpLabel v-if="item.metric.hint" :text="item.metric.label" :tooltip="item.metric.hint" />
              <span v-else>{{ item.metric.label }}</span>
            </span>
          </UiTableTd>
          <UiTableTd size="sm" numeric class="text-muted">
            <template v-if="row.base?.[item.metric.key] != null">
              {{ fmtMetric(row.base?.[item.metric.key] ?? null, item.metric.score, item.metric.key) }}
            </template>
            <UiTableDash v-else />
          </UiTableTd>
          <UiTableTd size="sm" numeric class="text-default">
            <template v-if="row.current?.[item.metric.key] != null">
              {{ fmtMetric(row.current?.[item.metric.key] ?? null, item.metric.score, item.metric.key) }}
            </template>
            <UiTableDash v-else />
          </UiTableTd>
          <UiTableTd
            size="sm"
            numeric
            class="font-medium"
            :class="item.delta.klass"
          >
            {{ item.delta.text }}
            <span v-if="item.delta.mutedByThreshold" class="sr-only"> inside the noise threshold</span>
          </UiTableTd>
        </tr>
      </template>

      <tr class="border-b border-default bg-(--ui-card-bg-subtle)" :class="!diagnosticsExpanded && 'last:border-0'">
        <th colspan="4" scope="colgroup" class="px-3 py-1 text-left">
          <button
            type="button"
            class="min-h-11 sm:min-h-6 w-full text-label text-muted hover:text-default transition-colors flex items-center gap-1.5 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
            :aria-expanded="diagnosticsExpanded"
            @click="toggleDiagnostics"
          >
            <UiIcon name="chevron-right" class="size-3 transition-transform" :class="{ 'rotate-90': diagnosticsExpanded }" />
            Diagnostics ({{ DIAGNOSTIC_METRICS.length }})
          </button>
        </th>
      </tr>

      <template v-if="diagnosticsExpanded">
        <tr
          v-for="item in diagnosticRows"
          :key="item.metric.key"
          class="border-b border-default last:border-0"
          :class="metricRowHighlight(item.metric.key)"
        >
          <UiTableTd size="sm" row-header class="font-medium text-muted">
            <span class="inline-flex items-center gap-1.5">
              <UiValenceDot v-if="triggered.regressedKeys.has(item.metric.key)" direction="down" />
              <UiHelpLabel v-if="item.metric.hint" :text="item.metric.label" :tooltip="item.metric.hint" />
              <span v-else>{{ item.metric.label }}</span>
            </span>
          </UiTableTd>
          <UiTableTd size="sm" numeric class="text-muted">
            <template v-if="row.base?.[item.metric.key] != null">
              {{ fmtMetric(row.base?.[item.metric.key] ?? null, item.metric.score, item.metric.key) }}
            </template>
            <UiTableDash v-else />
          </UiTableTd>
          <UiTableTd size="sm" numeric class="text-default">
            <template v-if="row.current?.[item.metric.key] != null">
              {{ fmtMetric(row.current?.[item.metric.key] ?? null, item.metric.score, item.metric.key) }}
            </template>
            <UiTableDash v-else />
          </UiTableTd>
          <UiTableTd
            size="sm"
            numeric
            class="font-medium"
            :class="item.delta.klass"
          >
            {{ item.delta.text }}
            <span v-if="item.delta.mutedByThreshold" class="sr-only"> inside the noise threshold</span>
          </UiTableTd>
        </tr>
      </template>
    </UiTableShell>

    <!-- Side-by-side screenshots when available -->
    <div v-if="hasAnyScreenshot" class="space-y-2">
      <div class="flex items-center justify-between gap-2">
        <span class="text-label text-muted">Screenshots</span>
        <UiButton
          purpose="quiet"
          size="xs"
          icon="view"
          class="min-h-11 lg:min-h-6"
          @click="screenshotExpanded = true"
        >
          Compare full size
        </UiButton>
      </div>
      <div
        class="grid gap-3"
        :class="showBaseScreenshot && showCurrentScreenshot ? 'grid-cols-1 sm:grid-cols-2' : 'grid-cols-1'"
      >
        <button
          v-if="showBaseScreenshot"
          type="button"
          class="group text-left space-y-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented rounded-lg"
          aria-label="Enlarge Base screenshot"
          @click="screenshotExpanded = true"
        >
          <span class="block text-xs text-muted">Base</span>
          <div class="max-h-44 overflow-hidden rounded-md border border-default bg-(--ui-input-bg)">
            <img
              :src="baseScreenshotSrc"
              :width="row.device === 'desktop' ? 1440 : 390"
              :height="row.device === 'desktop' ? 900 : 844"
              loading="lazy"
              :alt="`Base screenshot of ${row.path} on ${row.device}`"
              class="block w-full h-auto object-top"
              @error="baseImgBroken = true"
            >
          </div>
        </button>
        <button
          v-if="showCurrentScreenshot"
          type="button"
          class="group text-left space-y-1 cursor-pointer focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented rounded-lg"
          aria-label="Enlarge Current screenshot"
          @click="screenshotExpanded = true"
        >
          <span class="block text-xs text-muted">Current</span>
          <div class="max-h-44 overflow-hidden rounded-md border border-default bg-(--ui-input-bg)">
            <img
              :src="currentScreenshotSrc"
              :width="row.device === 'desktop' ? 1440 : 390"
              :height="row.device === 'desktop' ? 900 : 844"
              loading="lazy"
              :alt="`Current screenshot of ${row.path} on ${row.device}`"
              class="block w-full h-auto object-top"
              @error="currentImgBroken = true"
            >
          </div>
        </button>
      </div>

      <UModal v-model:open="screenshotExpanded" :title="`Screenshots: ${row.path}`" :ui="{ content: 'sm:max-w-5xl' }">
        <template #body>
          <div
            class="grid gap-4"
            :class="showBaseScreenshot && showCurrentScreenshot ? 'grid-cols-1 md:grid-cols-2' : 'grid-cols-1'"
          >
            <div v-if="showBaseScreenshot" class="space-y-1.5">
              <div class="text-xs font-medium text-muted">
                Base
              </div>
              <div class="max-h-[70dvh] overflow-y-auto rounded-md border border-default bg-(--ui-input-bg)">
                <img
                  :src="baseScreenshotSrc"
                  :width="row.device === 'desktop' ? 1440 : 390"
                  :height="row.device === 'desktop' ? 900 : 844"
                  :alt="`Base full-page screenshot of ${row.path} on ${row.device}`"
                  class="block w-full h-auto"
                >
              </div>
            </div>
            <div v-if="showCurrentScreenshot" class="space-y-1.5">
              <div class="text-xs font-medium text-muted">
                Current
              </div>
              <div class="max-h-[70dvh] overflow-y-auto rounded-md border border-default bg-(--ui-input-bg)">
                <img
                  :src="currentScreenshotSrc"
                  :width="row.device === 'desktop' ? 1440 : 390"
                  :height="row.device === 'desktop' ? 900 : 844"
                  :alt="`Current full-page screenshot of ${row.path} on ${row.device}`"
                  class="block w-full h-auto"
                >
              </div>
            </div>
          </div>
        </template>
      </UModal>
    </div>
  </div>
</template>
