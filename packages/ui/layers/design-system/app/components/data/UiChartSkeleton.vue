<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { computed, useTemplateRef } from 'vue'
import { CHART_AXIS_BAND, useChartTickPlan } from '../../composables/useChartTickPlan'

export type ChartSkeletonVariant
  = | 'line'
    | 'bar'
    | 'diverging'
    | 'cwv'
    | 'ctr-curve'
    | 'wash'
    | 'strips'
    | 'donut'
    | 'gauges'
    | 'scatter'
    | 'funnel'
    | 'waterfall'

/**
 * Shared zero-CLS cold-loading skeleton across every chart family.
 * Renders the exact same DOM on SSR and client so hydration never flashes or
 * jumps between shapes. When `dates` are already known from the toolbar's date
 * picker, real calendar ticks appear immediately.
 */
const {
  variant = 'line',
  height = 220,
  dates,
  syncProgress = null,
} = defineProps<{
  variant?: ChartSkeletonVariant
  height?: number | string
  /** Known ISO reporting dates (`YYYY-MM-DD`) so the x-axis renders immediately. */
  dates?: readonly string[]
  /** Optional 0..100 backfill progress bar rendered along the chart baseline. */
  syncProgress?: number | null
}>()

const rootEl = useTemplateRef<HTMLElement>('rootEl')
const { width } = useElementSize(rootEl)

const chartHeight = computed(() => Math.max(64, Number(height) || 220))
const hasTimeAxis = computed(() =>
  variant === 'line' || variant === 'bar' || variant === 'diverging' || variant === 'cwv' || variant === 'ctr-curve',
)
const plotHeight = computed(() => hasTimeAxis.value
  ? Math.max(38, chartHeight.value - CHART_AXIS_BAND)
  : chartHeight.value)

const { tickPlan, tickFormat } = useChartTickPlan({
  dates: () => (dates
    ? [...dates]
    : []),
  width,
})

const axisTicks = computed(() => {
  if (!dates?.length || !tickPlan.value.indices.length)
    return []
  return tickPlan.value.indices.map(idx => tickFormat(idx))
})

const barHeights = Array.from({ length: 24 }, (_, i) =>
  Math.round(20 + ((Math.sin(i * 1.15) + 1) * 0.5) * 46))

const divergingPairs = Array.from({ length: 18 }, (_, i) => ({
  up: 14 + ((i * 23) % 46),
  down: 8 + ((i * 11) % 24),
}))

const ctrCurveHeights = [92, 58, 40, 30, 24, 18, 15, 12, 9, 7]
const washWidths = [100, 74, 56, 40, 26]
const waterfallBars = [
  { left: 0, width: 30, label: 72 },
  { left: 30, width: 16, label: 86 },
  { left: 35, width: 24, label: 78 },
  { left: 33, width: 42, label: 68 },
  { left: 48, width: 30, label: 74 },
]
const scatterDots = [
  { x: 18, y: 70, size: 20 },
  { x: 38, y: 56, size: 26 },
  { x: 56, y: 42, size: 30 },
  { x: 74, y: 26, size: 36 },
  { x: 88, y: 18, size: 20 },
  { x: 80, y: 48, size: 18 },
]

const clampedProgress = computed(() => {
  if (syncProgress == null || !Number.isFinite(syncProgress))
    return null
  return Math.max(0, Math.min(100, Math.round(syncProgress)))
})
</script>

<template>
  <div
    ref="rootEl"
    data-ui="UiChartSkeleton"
    :data-variant="variant"
    aria-hidden="true"
    class="flex flex-col justify-between select-none"
    :style="{ height: `${chartHeight}px` }"
  >
    <!-- Plot silhouette -->
    <div
      class="relative w-full overflow-hidden"
      :class="hasTimeAxis ? 'border-b border-default' : ''"
      :style="{ height: `${plotHeight}px` }"
    >
      <!-- Standard vertical bars -->
      <template v-if="variant === 'bar'">
        <div class="flex h-full items-end gap-[3px] pt-2">
          <div
            v-for="(pct, i) in barHeights"
            :key="i"
            class="flex-1 rounded-t-[2px] bg-[var(--ui-bg-accented)]/70"
            :style="{ height: `${pct}%` }"
          />
        </div>
      </template>

      <!-- Diverging (+/-) center-zero bars -->
      <template v-else-if="variant === 'diverging'">
        <div class="relative flex h-full items-stretch gap-[3px] py-1">
          <div class="pointer-events-none absolute inset-x-0 top-[62%] h-px bg-[var(--ui-border)]" />
          <div
            v-for="(pair, i) in divergingPairs"
            :key="i"
            class="relative flex-1"
          >
            <div
              class="absolute inset-x-0 bottom-[38%] rounded-t-[2px] bg-[var(--ui-bg-accented)]/80"
              :style="{ height: `${pair.up}%` }"
            />
            <div
              class="absolute inset-x-0 top-[63%] rounded-b-[2px] bg-[var(--ui-bg-accented)]/45"
              :style="{ height: `${pair.down}%` }"
            />
          </div>
        </div>
      </template>

      <!-- CWV 100%-height stacked bands + faint p75 curve -->
      <template v-else-if="variant === 'cwv'">
        <div class="relative h-full w-full pt-1">
          <div class="flex h-full items-stretch gap-[3px]">
            <div
              v-for="i in 16"
              :key="i"
              class="flex-1 rounded-[2px] bg-[var(--ui-bg-accented)]/45"
            />
          </div>
          <svg
            viewBox="0 0 340 78"
            preserveAspectRatio="none"
            class="pointer-events-none absolute inset-0 h-full w-full"
          >
            <line
              x1="0"
              y1="34"
              x2="340"
              y2="34"
              stroke="var(--ui-border)"
              stroke-dasharray="3 3"
              stroke-width="1"
              vector-effect="non-scaling-stroke"
            />
            <path
              d="M 8 28 C 90 32, 180 38, 332 46"
              fill="none"
              stroke="var(--ui-border-accented)"
              stroke-width="2"
              stroke-linecap="round"
              opacity="0.7"
              vector-effect="non-scaling-stroke"
            />
          </svg>
        </div>
      </template>

      <!-- Descending 10-bar CTR curve -->
      <template v-else-if="variant === 'ctr-curve'">
        <div class="flex h-full items-end gap-2 pt-2">
          <div
            v-for="(pct, i) in ctrCurveHeights"
            :key="i"
            class="flex-1 rounded-t-[3px] bg-[var(--ui-bg-accented)]/75"
            :style="{ height: `${pct}%` }"
          />
        </div>
      </template>

      <!-- Horizontal ranked wash rows -->
      <template v-else-if="variant === 'wash'">
        <div class="flex h-full flex-col justify-center gap-1.5">
          <div
            v-for="(w, i) in washWidths"
            :key="i"
            class="relative flex items-center gap-3 overflow-hidden rounded-md px-2.5 py-2"
          >
            <div
              class="absolute inset-y-0 left-0 rounded-md bg-[var(--ui-bg-accented)]/45"
              :style="{ width: `${w}%` }"
            />
            <span
              class="relative h-2.5 rounded bg-[var(--ui-bg-accented)]/90"
              :style="{ width: `${Math.max(28, 66 - i * 8)}%` }"
            />
            <span class="relative ml-auto h-2.5 w-8 rounded bg-[var(--ui-bg-accented)]/85" />
          </div>
        </div>
      </template>

      <!-- 1D proportional segmented strips -->
      <template v-else-if="variant === 'strips'">
        <div class="flex h-full flex-col justify-center gap-5">
          <div v-for="n in 2" :key="n" class="flex flex-col gap-2">
            <div class="flex items-center justify-between">
              <span class="h-2.5 w-28 rounded bg-[var(--ui-bg-accented)]/80" />
              <span class="h-2.5 w-12 rounded bg-[var(--ui-bg-accented)]/65" />
            </div>
            <div class="flex h-2 gap-1">
              <span class="h-full flex-[66] rounded-full bg-[var(--ui-bg-accented)]/80" />
              <span class="h-full flex-[24] rounded-full bg-[var(--ui-bg-accented)]/50" />
              <span class="h-full flex-[10] rounded-full bg-[var(--ui-bg-accented)]/70" />
            </div>
            <div class="flex gap-3">
              <span class="h-2.5 w-16 rounded bg-[var(--ui-bg-accented)]/65" />
              <span class="h-2.5 w-16 rounded bg-[var(--ui-bg-accented)]/65" />
              <span class="h-2.5 w-14 rounded bg-[var(--ui-bg-accented)]/65" />
            </div>
          </div>
        </div>
      </template>

      <!-- Slim ring donut + legend -->
      <template v-else-if="variant === 'donut'">
        <div class="flex h-full items-center gap-5">
          <div class="relative size-[128px] shrink-0">
            <svg width="128" height="128" viewBox="0 0 36 36" class="block">
              <circle cx="18" cy="18" r="15.2" fill="none" stroke="var(--ui-bg-accented)" stroke-width="2.8" />
            </svg>
            <div class="absolute inset-0 flex flex-col items-center justify-center gap-1.5">
              <span class="h-4 w-11 rounded bg-[var(--ui-bg-accented)]/85" />
              <span class="h-2 w-12 rounded bg-[var(--ui-bg-accented)]/60" />
            </div>
          </div>
          <div class="flex flex-1 flex-col gap-2.5">
            <div v-for="w in [82, 68, 56, 46, 38]" :key="w" class="flex items-center gap-2">
              <span class="h-2.5 rounded bg-[var(--ui-bg-accented)]/75" :style="{ width: `${w}%` }" />
              <span class="ml-auto h-2.5 w-8 rounded bg-[var(--ui-bg-accented)]/65" />
            </div>
          </div>
        </div>
      </template>

      <!-- Hairline-divided 4-up score gauges -->
      <template v-else-if="variant === 'gauges'">
        <div class="grid h-full grid-cols-2 items-center divide-x divide-muted sm:grid-cols-4">
          <div v-for="i in 4" :key="i" class="flex flex-col items-center gap-2 px-2">
            <div class="relative size-16">
              <svg width="64" height="64" viewBox="0 0 64 64" class="block">
                <circle cx="32" cy="32" r="27" fill="none" stroke="var(--ui-bg-accented)" stroke-width="3" />
              </svg>
              <div class="absolute inset-0 flex items-center justify-center">
                <span class="h-3.5 w-6 rounded bg-[var(--ui-bg-accented)]/80" />
              </div>
            </div>
            <span class="h-2.5 w-12 rounded bg-[var(--ui-bg-accented)]/70" />
          </div>
        </div>
      </template>

      <!-- Scatter quadrant bubbles -->
      <template v-else-if="variant === 'scatter'">
        <div class="relative h-full w-full border-b border-l border-muted">
          <div class="absolute inset-x-0 top-1/2 border-t border-dashed border-muted" />
          <div class="absolute inset-y-0 left-1/2 border-l border-dashed border-muted" />
          <span
            v-for="(dot, i) in scatterDots"
            :key="i"
            class="absolute -translate-x-1/2 -translate-y-1/2 rounded-full bg-[var(--ui-bg-accented)]/65"
            :style="{ left: `${dot.x}%`, top: `${dot.y}%`, width: `${dot.size}px`, height: `${dot.size}px` }"
          />
        </div>
      </template>

      <!-- 4-stage tapering curved funnel -->
      <template v-else-if="variant === 'funnel'">
        <div class="flex h-full flex-col justify-between gap-2">
          <div class="grid grid-cols-4 gap-2">
            <div v-for="i in 4" :key="i" class="flex flex-col gap-1.5">
              <span class="h-4 w-12 rounded bg-[var(--ui-bg-accented)]/80" />
              <span class="h-2.5 w-16 rounded bg-[var(--ui-bg-accented)]/55" />
            </div>
          </div>
          <svg viewBox="0 0 540 100" preserveAspectRatio="none" class="h-[68%] w-full">
            <path d="M4,4 C80,4 110,12 134,12 L134,88 C110,88 80,96 4,96 Z" fill="var(--ui-bg-accented)" opacity="0.55" />
            <path d="M140,12 C205,12 245,20 268,20 L268,80 C245,80 205,88 140,88 Z" fill="var(--ui-bg-accented)" opacity="0.72" />
            <path d="M274,20 C340,20 380,30 402,30 L402,70 C380,70 340,80 274,80 Z" fill="var(--ui-bg-accented)" opacity="0.55" />
            <path d="M408,30 C470,30 505,36 536,36 L536,64 C505,64 470,70 408,70 Z" fill="var(--ui-bg-accented)" opacity="0.72" />
          </svg>
        </div>
      </template>

      <!-- Staggered horizontal waterfall bars -->
      <template v-else-if="variant === 'waterfall'">
        <div class="flex h-full flex-col justify-center gap-2">
          <div
            v-for="(bar, i) in waterfallBars"
            :key="i"
            class="grid grid-cols-[110px_minmax(0,1fr)_36px] items-center gap-2.5"
          >
            <span class="h-2.5 rounded bg-[var(--ui-bg-accented)]/75" :style="{ width: `${bar.label}%` }" />
            <div class="relative h-3 rounded bg-[var(--ui-bg-accented)]/30">
              <div
                class="absolute inset-y-0.5 rounded bg-[var(--ui-bg-accented)]/85"
                :style="{ left: `${bar.left}%`, width: `${bar.width}%` }"
              />
            </div>
            <span class="ml-auto h-2.5 w-7 rounded bg-[var(--ui-bg-accented)]/65" />
          </div>
        </div>
      </template>

      <!-- Default: dual-curve line chart silhouette -->
      <svg
        v-else
        viewBox="0 0 340 78"
        preserveAspectRatio="none"
        class="block h-full w-full"
      >
        <line
          x1="0"
          y1="39"
          x2="340"
          y2="39"
          stroke="var(--ui-border-muted)"
          stroke-width="1"
          vector-effect="non-scaling-stroke"
        />
        <path
          d="M 0 58 C 48 56, 68 34, 118 40 C 172 46, 202 22, 252 30 C 292 36, 314 24, 340 28 L 340 78 L 0 78 Z"
          fill="var(--ui-bg-accented)"
          opacity="0.38"
        />
        <path
          d="M 0 58 C 48 56, 68 34, 118 40 C 172 46, 202 22, 252 30 C 292 36, 314 24, 340 28"
          fill="none"
          stroke="var(--ui-border-accented)"
          stroke-width="1.5"
          stroke-linecap="round"
          opacity="0.6"
          vector-effect="non-scaling-stroke"
        />
      </svg>

      <!-- Single motion-safe scan sheen -->
      <div class="ui-chart-skeleton-sheen pointer-events-none absolute inset-y-0 left-0 w-2/5" />

      <!-- Optional backfill progress hairline -->
      <div
        v-if="clampedProgress !== null"
        class="absolute inset-x-0 bottom-0 h-0.5 bg-muted"
      >
        <div
          class="h-full bg-info transition-[width] duration-300"
          :style="{ width: `${clampedProgress}%` }"
        />
      </div>
    </div>

    <!-- X-axis band: real known dates when available, quiet placeholders otherwise -->
    <div
      v-if="hasTimeAxis"
      class="flex h-[22px] items-center justify-between pt-1 text-[11px] tabular-nums text-dimmed/75"
    >
      <template v-if="axisTicks.length">
        <span v-for="(tick, i) in axisTicks" :key="`${tick}-${i}`" class="truncate">
          {{ tick }}
        </span>
      </template>
      <template v-else>
        <span
          v-for="i in 5"
          :key="i"
          class="h-2.5 w-10 rounded bg-[var(--ui-bg-accented)]/70"
        />
      </template>
    </div>
  </div>
</template>
