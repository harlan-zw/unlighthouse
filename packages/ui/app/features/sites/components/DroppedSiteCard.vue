<script setup lang="ts">
import type { SiteHomeRow } from '~/features/sites/home'
import type { IssueCount } from '~/features/sites/issue-line'
import SiteStatusLine from '~/features/sites/components/SiteStatusLine.vue'
import { issueSummary } from '~/features/sites/issue-line'
import { CATEGORY_LABELS } from '~/utils/brand-spark'

// A site that got worse: the only card on the home screen that shows numbers.
const { row, to, livePercent = null, issues = null } = defineProps<{
  row: SiteHomeRow
  to: string
  livePercent?: number | null
  issues?: IssueCount | null
}>()

const MAX_DROPS = 3
const shown = computed(() => row.drops.slice(0, MAX_DROPS))
const hidden = computed(() => row.drops.length - shown.value.length)
</script>

<template>
  <div
    data-site-card
    class="relative grid items-center gap-x-10 gap-y-6 rounded-(--ui-card-radius) border border-default bg-(--ui-card-bg) p-6 transition-colors hover:border-accented has-[a:focus-visible]:outline-2 has-[a:focus-visible]:outline-offset-2 has-[a:focus-visible]:outline-(--ui-text-highlighted) sm:p-8 lg:grid-cols-[auto_1fr_auto]"
  >
    <ScoreMark :scores="row.cats" bloom :width="128" class="max-lg:-ml-2" />
    <div class="min-w-0">
      <h3 class="flex items-start gap-2.5">
        <UiFavicon :domain="row.slug" :size="20" decorative class="mt-[3px] shrink-0" />
        <NuxtLink :to="to" class="text-site min-w-0 text-highlighted outline-none after:absolute after:inset-0 after:rounded-(--ui-card-radius)">
          <HostName :host="row.name" />
        </NuxtLink>
      </h3>
      <SiteStatusLine :row="row" :live-percent="livePercent" :issues="issueSummary(issues)" class="mt-2" />
    </div>
    <div class="flex flex-wrap items-end gap-x-10 gap-y-5">
      <dl class="flex flex-wrap gap-x-10 gap-y-5">
        <div v-for="drop in shown" :key="drop.category" class="flex flex-col-reverse">
          <dt class="mt-2 flex items-center gap-1.5 text-sm text-default">
            <CategorySpark :category="drop.category" :size="13" />
            {{ CATEGORY_LABELS[drop.category] }}
          </dt>
          <dd class="flex items-end gap-2.5">
            <span class="text-count" :class="drop.to < 50 ? 'text-error' : 'text-highlighted'">{{ drop.to }}</span>
            <span class="text-sm text-muted">was {{ drop.from }}</span>
            <UiSparkColumns
              :data="drop.trend"
              :columns="drop.trend.length"
              :width="drop.trend.length * 9"
              :height="32"
              :tone="drop.to < 50 ? 'error' : 'neutral'"
              :aria-label="`${CATEGORY_LABELS[drop.category]}, oldest scan first: ${drop.trend.join(', ')}`"
            />
          </dd>
        </div>
      </dl>
      <p v-if="hidden" class="text-sm text-muted">
        and {{ hidden }} more
      </p>
    </div>
    <div class="[@media(hover:none)]:absolute [@media(hover:none)]:top-2 [@media(hover:none)]:right-2 [@media(hover:hover)]:contents">
      <slot name="menu" />
    </div>
  </div>
</template>
