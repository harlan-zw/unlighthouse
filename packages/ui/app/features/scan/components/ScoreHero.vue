<script setup lang="ts">
import type { Category } from '@unlighthouse/contracts'
import type { RouteLocationRaw } from 'vue-router'
import type { SegmentedBarItem } from '#layers/design-system/app/components/data/UiSegmentedBar.vue'
import type { CategoryScores } from '~/utils/brand-spark'
import { restrainedScoreColor } from '~/features/scan/score-restraint'
import { SPARK_ORDER } from '~/utils/brand-spark'

// The scan at a glance. The mark and the figures share one left to right order.
export interface HeroCategory {
  key: Category
  label: string
  score: number | null
  display: string | number
  to: RouteLocationRaw
}

const { categories, overall, summary, segments, loading = false } = defineProps<{
  categories: HeroCategory[]
  /** 0 to 1. */
  overall: number | null
  summary: string
  segments: SegmentedBarItem[]
  loading?: boolean
}>()
const emit = defineEmits<{ selectSegment: [key: string | null] }>()

const ordered = computed(() => SPARK_ORDER.flatMap(key => categories.find(category => category.key === key) ?? []))
const scores = computed<CategoryScores>(() => Object.fromEntries(categories.map(category => [category.key, category.score])))
</script>

<template>
  <UiSkeleton v-if="loading" class="h-44 w-full rounded-(--ui-card-radius)" role="status" aria-label="Loading scores" />
  <section
    v-else
    aria-label="Scan scores"
    class="grid gap-x-10 gap-y-6 rounded-(--ui-card-radius) border border-default bg-(--ui-card-bg) p-5 sm:p-6 lg:grid-cols-[minmax(20rem,auto)_1fr] lg:items-center"
  >
    <div class="flex items-center gap-5">
      <ScoreMark :scores="scores" :width="124" bloom />
      <div class="min-w-0 flex-1">
        <p class="flex items-baseline gap-2.5">
          <span class="text-count" :class="restrainedScoreColor(overall)">{{ overall == null ? '—' : Math.round(overall * 100) }}</span>
          <span class="text-sm text-muted">site average</span>
        </p>
        <p class="mt-3 text-sm text-default">
          {{ summary }}
        </p>
        <UiSegmentedBar
          v-if="segments.length > 1"
          class="mt-3"
          :segments="segments"
          selectable
          height="xs"
          label="Route score distribution"
          @select="emit('selectSegment', $event)"
        />
      </div>
    </div>
    <nav aria-label="Category scores" class="-mx-2 grid grid-cols-2 gap-y-2 border-default max-lg:border-t max-lg:pt-4 sm:grid-cols-5 lg:mx-0 lg:border-l lg:pl-6">
      <NuxtLink
        v-for="category in ordered"
        :key="category.key"
        :to="category.to"
        class="flex min-h-11 min-w-0 flex-col gap-2 rounded-xl px-3 py-2.5 transition-colors hover:bg-(--ui-hover-bg) focus-visible:outline-2 focus-visible:outline-(--ui-text-highlighted)"
      >
        <span class="flex min-w-0 items-center gap-1.5 text-sm text-muted">
          <CategorySpark :category="category.key" :size="13" />
          <span class="truncate">{{ category.label }}</span>
        </span>
        <span class="text-site text-[1.75rem]!" :class="restrainedScoreColor(category.score)">{{ category.display }}</span>
      </NuxtLink>
    </nav>
  </section>
</template>
