<script setup lang="ts">
import type { SegmentedBarItem } from './UiSegmentedBar.vue'
import { computed } from 'vue'

export interface ScoreSummaryCategory {
  key: string
  label: string
  score: number | null
  displayValue?: string | number
  belowThresholdCount?: number
  poorCount?: number
  sublabel?: string
}

const {
  overallScore,
  overallLabel = 'Site median',
  summaryText,
  segments = [],
  categories,
  threshold = 90,
  loading = false,
  interactive = true,
} = defineProps<{
  overallScore: number | null
  overallLabel?: string
  summaryText: string
  segments?: SegmentedBarItem[]
  categories: ScoreSummaryCategory[]
  threshold?: number
  loading?: boolean
  interactive?: boolean
}>()

const emit = defineEmits<{
  selectSegment: [key: string | null]
  selectCategory: [key: string]
}>()

const heroGaugeColor = computed(() => {
  if (overallScore == null)
    return 'var(--ui-border-accented)'
  if (overallScore < 50)
    return 'var(--ui-error)'
  if (overallScore < threshold)
    return 'var(--ui-warning)'
  return 'var(--ui-text-highlighted)'
})

function meterToneFor(score: number | null): 'neutral' | 'warning' | 'error' {
  if (score == null || score >= threshold)
    return 'neutral'
  if (score < 50)
    return 'error'
  return 'warning'
}

const categoryGridClass = computed(() => categories.length >= 5
  ? 'sm:grid-cols-5'
  : 'sm:grid-cols-4')
const oddMobileSpanClass = computed(() => categories.length % 2 === 1
  ? 'last:col-span-2 sm:last:col-span-1'
  : '')
</script>

<template>
  <div
    data-ui="UiScoreSummaryBand"
    class="grid grid-cols-1 gap-px overflow-hidden rounded-lg border border-default bg-(--ui-border) lg:grid-cols-12"
  >
    <div class="flex flex-col justify-between gap-3 bg-default px-4 py-3.5 lg:col-span-4 xl:col-span-3">
      <template v-if="loading">
        <div class="flex items-center gap-3.5">
          <UiSkeleton type="circle" :base="52" class="shrink-0" />
          <div class="min-w-0 flex-1 space-y-2">
            <UiSkeleton type="block" class="h-3 w-16" />
            <UiSkeleton type="block" class="h-4 w-32" />
          </div>
        </div>
        <div class="space-y-2">
          <UiSkeleton type="block" class="h-1.5 w-full rounded-full" />
          <div class="flex gap-3">
            <UiSkeleton type="block" class="h-3 w-16" />
            <UiSkeleton type="block" class="h-3 w-20" />
          </div>
        </div>
      </template>
      <template v-else>
        <div class="flex items-center gap-3.5">
          <div class="relative inline-flex shrink-0 items-center justify-center">
            <UiProgressCircle
              :percent="overallScore ?? 0"
              :size="52"
              :stroke-size="4"
              rounded
              :color="heroGaugeColor"
              :label="overallLabel"
            />
            <span class="absolute numerals-display text-lg font-semibold tracking-tight text-highlighted">
              {{ overallScore ?? '—' }}
            </span>
          </div>
          <div class="min-w-0">
            <p class="text-xs font-medium text-muted">
              {{ overallLabel }}
            </p>
            <p class="mt-0.5 text-sm font-medium text-highlighted">
              {{ summaryText }}
            </p>
          </div>
        </div>

        <div v-if="segments.length" class="space-y-2">
          <UiSegmentedBar
            :segments="segments"
            :show-legend="false"
            :selectable="interactive"
            height="xs"
            label="Page score distribution"
            @select="emit('selectSegment', $event)"
          />
          <div class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs">
            <component
              :is="interactive ? 'button' : 'span'"
              v-for="seg in segments"
              :key="seg.key"
              :type="interactive ? 'button' : undefined"
              class="inline-flex items-center gap-1 rounded px-0.5 text-muted"
              :class="interactive ? 'transition-colors hover:text-highlighted cursor-pointer' : ''"
              @click="interactive ? emit('selectSegment', seg.key) : undefined"
            >
              <span class="size-1.5 shrink-0 rounded-full" :style="{ backgroundColor: seg.color }" aria-hidden="true" />
              <span>{{ seg.value }} {{ seg.label.toLowerCase() }}</span>
            </component>
          </div>
        </div>
      </template>
    </div>

    <nav
      aria-label="Category scores"
      class="grid grid-cols-2 gap-px bg-(--ui-border) lg:col-span-8 xl:col-span-9"
      :class="categoryGridClass"
    >
      <template v-if="loading">
        <div
          v-for="i in 5"
          :key="i"
          class="flex flex-col justify-between gap-2.5 bg-default px-4 py-3.5 last:col-span-2 sm:last:col-span-1"
        >
          <UiSkeleton type="block" class="h-3 w-20" />
          <UiSkeleton type="block" class="h-6 w-10" />
          <div class="space-y-1.5">
            <UiSkeleton type="block" class="h-[3px] w-full rounded-full" />
            <UiSkeleton type="block" class="h-3 w-14" />
          </div>
        </div>
      </template>
      <template v-else>
        <component
          :is="interactive ? 'button' : 'div'"
          v-for="cat in categories"
          :key="cat.key"
          :type="interactive ? 'button' : undefined"
          class="group flex min-w-0 flex-col justify-between gap-2.5 bg-default px-4 py-3.5 text-left"
          :class="[
            oddMobileSpanClass,
            interactive ? 'cursor-pointer transition-colors duration-150 hover:bg-elevated/50 focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary' : '',
          ]"
          @click="interactive ? emit('selectCategory', cat.key) : undefined"
        >
          <span class="flex w-full items-center justify-between gap-1 text-xs font-medium text-muted">
            <span class="truncate">{{ cat.label }}</span>
            <UiIcon
              v-if="interactive"
              name="chevron-right"
              class="size-3 shrink-0 text-dimmed opacity-0 transition-opacity duration-150 group-hover:opacity-100"
              aria-hidden="true"
            />
          </span>
          <span class="numerals-display text-2xl leading-none font-semibold tracking-tight text-highlighted">
            {{ cat.displayValue ?? cat.score ?? '—' }}
          </span>
          <span class="w-full space-y-1.5">
            <UiMeter
              :value="cat.score ?? 0"
              :max="100"
              :threshold="threshold"
              :tone="meterToneFor(cat.score)"
              size="xs"
              :label="`${cat.label} score`"
            />
            <span v-if="cat.belowThresholdCount != null" class="inline-flex items-center gap-1.5 text-xs text-muted">
              <span
                v-if="cat.belowThresholdCount > 0"
                class="size-1.5 shrink-0 rounded-full"
                :class="(cat.poorCount ?? 0) > 0 ? 'bg-error' : 'bg-warning'"
                aria-hidden="true"
              />
              <span>{{ cat.belowThresholdCount > 0 ? `${cat.belowThresholdCount} < ${threshold}` : `All ${threshold}+` }}</span>
            </span>
            <span v-else-if="cat.sublabel" class="block truncate text-xs text-muted">
              {{ cat.sublabel }}
            </span>
          </span>
        </component>
      </template>
    </nav>
  </div>
</template>
