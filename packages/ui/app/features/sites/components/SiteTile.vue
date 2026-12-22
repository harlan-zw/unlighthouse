<script setup lang="ts">
import type { SiteHomeRow } from '~/features/sites/home'
import type { IssueCount } from '~/features/sites/issue-line'
import SiteStatusLine from '~/features/sites/components/SiteStatusLine.vue'
import { issueNews, issueSummary } from '~/features/sites/issue-line'
import { CATEGORY_LABELS, SPARK_ORDER } from '~/utils/brand-spark'

// A steady site: who it is and its mark. The scores wait for hover or focus.
const { row, to, livePercent = null, issues = null } = defineProps<{
  row: SiteHomeRow
  to: string
  livePercent?: number | null
  issues?: IssueCount | null
}>()

const scored = computed(() => SPARK_ORDER.filter(category => row.cats[category] != null))
</script>

<template>
  <div
    data-site-card
    class="relative flex w-full items-center justify-between gap-3 rounded-(--ui-card-radius) border border-default bg-(--ui-card-bg) py-5 pr-4 pl-5 [@media(hover:none)]:pr-1.5 transition-colors hover:border-accented has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-(--ui-text-highlighted)"
  >
    <div class="min-w-0 flex-1">
      <h3 class="flex min-w-0 items-center gap-2">
        <UiFavicon :domain="row.slug" :size="16" decorative class="shrink-0" />
        <UiTooltip trigger-as="child" side="bottom" align="start" :side-offset="12" :disabled="!scored.length">
          <NuxtLink
            :to="to"
            :title="scored.length ? undefined : row.name"
            class="text-site min-w-0 truncate text-[1.0625rem]! text-highlighted outline-none after:absolute after:inset-0 after:rounded-(--ui-card-radius)"
          >
            {{ row.name }}
          </NuxtLink>
          <template #text>
            <span class="block pb-1.5 font-medium">{{ row.name }}</span>
            <span v-for="category in scored" :key="category" class="flex items-center gap-2">
              <CategorySpark :category="category" :size="12" />
              <span class="flex-1 pr-6">{{ CATEGORY_LABELS[category] }}</span>
              <span class="tabular-nums" :class="row.cats[category]! < 0.5 ? 'text-error' : ''">{{ Math.round(row.cats[category]! * 100) }}</span>
            </span>
            <span v-if="issueSummary(issues)" class="mt-1.5 block border-t border-default pt-1.5">{{ issueSummary(issues) }}</span>
          </template>
        </UiTooltip>
      </h3>
      <SiteStatusLine :row="row" :live-percent="livePercent" :issues="issueNews(issues)" class="mt-1" />
      <!-- A tooltip needs a pointer that hovers, so touch gets the scores in place. -->
      <ul v-if="scored.length" class="mt-2 hidden flex-wrap gap-x-3 gap-y-1 text-xs text-default [@media(hover:none)]:flex">
        <li v-for="category in scored" :key="category" class="flex items-center gap-1">
          <CategorySpark :category="category" :size="11" />
          <span class="sr-only">{{ CATEGORY_LABELS[category] }}</span>
          <span :class="row.cats[category]! < 0.5 ? 'text-error' : ''">{{ Math.round(row.cats[category]! * 100) }}</span>
        </li>
      </ul>
    </div>
    <ScoreMark v-if="scored.length" :scores="row.cats" :width="64" />
    <slot name="menu" />
  </div>
</template>
