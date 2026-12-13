<script setup lang="ts" generic="T extends object">
import type { UiIcon as UiIconName } from '../../shared/ui-icons'
import type { ViewState } from '../../shared/view-state'
import { computed, onMounted, ref } from 'vue'
import { NuxtLink } from '#components'
import { readFailureCopy } from '../../composables/design-system-config'
import { widgetFailureCopy } from '../../shared/widget-failure'
import { getIconColor } from '../../utils/icon-color'

type UiDataListRouteTarget = string | Record<string, unknown>
interface UiDataListKeyFields {
  id?: string | number
  key?: string | number
  path?: string
  url?: string
}

const {
  title,
  icon,
  iconColor,
  tooltip,
  metricLabel,
  state,
  items,
  loading,
  error,
  onRetry,
  loadingCount = 5,
  viewMoreTo,
  viewMoreLabel = 'View all',
  emptyIcon,
  emptyText = 'No data available',
  barValue,
  barTotal,
  barColor = 'bg-pro',
  itemTo,
  subtle = false,
  headerClass = 'px-1',
} = defineProps<{
  title?: string
  icon?: UiIconName
  iconColor?: string
  /** Render the title as a quieter sub-tier (smaller + muted) for nested lists. */
  subtle?: boolean
  /** Classes for the header, including its horizontal padding. */
  headerClass?: string
  tooltip?: string
  metricLabel?: string
  /**
   * The read behind the list, built with `listViewState`. When set, it decides
   * every branch and `items`, `loading` and `error` are ignored. The list
   * shows its empty copy only for `empty`, so a failed read or a read still in
   * flight can never say "No data".
   */
  state?: ViewState<readonly T[]>
  items?: T[]
  loading?: boolean
  /**
   * The caught value of the read behind `items`, for classification only (see
   * UiWidgetState). With no rows, the list shows the failure instead of the
   * empty copy, so a failed read never says "No data". With rows, a failure
   * notice sits above the rows still in hand.
   */
  error?: unknown
  /** Run the read again. Bind with `@retry`; shown when a retry can fix the failure. */
  onRetry?: () => void
  loadingCount?: number
  viewMoreTo?: UiDataListRouteTarget
  viewMoreLabel?: string
  emptyIcon?: UiIconName
  emptyText?: string
  /** Accessor fn to get bar value from item. When set, renders a % fill bar behind each row. */
  barValue?: (item: T) => number
  /**
   * Denominator for the bar fill. Omit it (the default) and the bars are
   * max-relative: the largest row fills 100% and every other row is drawn in
   * proportion to it, so the list reads as magnitude. Pass an explicit value to
   * mean something else — `100` for rows that already hold percentages, or the
   * sum of a wider set when the bar must read as share-of-total.
   */
  barTotal?: number
  /** Bar color class (default: 'bg-pro') */
  barColor?: string
  /** Accessor fn for row link target. When set, each row becomes a NuxtLink with a trailing chevron. */
  itemTo?: (item: T) => UiDataListRouteTarget | undefined | null
}>()

defineSlots<{
  'default'?: (props: { item: T, index: number }) => unknown
  /**
   * The list's identity mark, in place of `icon`. A list that reads through
   * one Source passes its `UiSourceLogos` here, so the header names where the
   * rows came from instead of decorating the title.
   */
  'mark'?: () => unknown
  'header-trailing'?: () => unknown
  'empty'?: () => unknown
  'footer'?: () => unknown
}>()

// Treat SSR as loading to avoid hydration mismatch when data arrives client-side
const hydrated = ref(false)
onMounted(() => { hydrated.value = true })

// One state decides every branch. A `state` prop wins. The loose props map
// onto the same union, so both paths share one template and the empty copy
// can only follow a read that answered with no rows.
const view = computed<ViewState<readonly T[]>>(() => {
  if (state)
    return state
  if (loading || (!hydrated.value && !items?.length))
    return { _tag: 'loading' }
  if (!items?.length) {
    return error == null
      ? { _tag: 'empty' }
      : { _tag: 'error', error }
  }
  return {
    _tag: 'data',
    data: items,
    refreshing: false,
    refreshError: error ?? null,
  }
})
const isLoading = computed(() => view.value._tag === 'loading')
// A read in flight over rows already shown: keep them, dim them, mark busy.
const isRefreshing = computed(() => view.value._tag === 'data' && view.value.refreshing)
const rows = computed<readonly T[]>(() => view.value._tag === 'data'
  ? view.value.data
  : [])
const copy = readFailureCopy()
const failure = computed(() => {
  if (view.value._tag === 'error')
    return widgetFailureCopy(view.value.error, copy.failures)
  if (view.value._tag === 'data' && view.value.refreshError != null)
    return widgetFailureCopy(view.value.refreshError, copy.failures)
  return null
})

// Default denominator is the LARGEST row, not the sum: dividing by the sum
// squashes even a dominant row into a third of the track (4.8K of 14K = 34%)
// and renders the tail as slivers, so the bars carry no magnitude. Max-relative
// puts the top row at 100% and scales the rest against it. An explicit
// `barTotal` still wins — that's the share-of-total / already-a-percentage case.
const computedBarTotal = computed(() => {
  if (barTotal != null)
    return barTotal
  if (!barValue || !rows.value.length)
    return 0
  return rows.value.reduce((max, item) => Math.max(max, barValue!(item)), 0)
})

function barPct(item: T): number {
  if (!barValue)
    return 0
  const total = computedBarTotal.value
  return total > 0
    ? (barValue(item) / total) * 100
    : 0
}

const hasSemanticColor = computed(() => !!iconColor)
const iconClasses = computed(() => hasSemanticColor.value
  ? getIconColor(iconColor!)
  : null)
const titleClass = computed(() => subtle ? 'text-xs font-medium text-muted' : 'text-sm font-medium')

function itemKey(item: T, index: number): string | number {
  const row = item as UiDataListKeyFields
  return row.id ?? row.key ?? row.path ?? row.url ?? index
}
</script>

<template>
  <div class="flex flex-col" :aria-busy="isLoading || isRefreshing">
    <!-- Header -->
    <div v-if="title || icon || $slots.mark || $slots['header-trailing']" class="mb-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-2" :class="headerClass">
      <div v-if="title || icon || $slots.mark" class="flex items-center gap-2">
        <slot name="mark">
          <div v-if="icon && hasSemanticColor" class="p-1 rounded-md" :class="iconClasses!.bg">
            <UiIcon :name="icon" class="size-3.5" :class="iconClasses!.text" />
          </div>
          <UiNavIcon v-else-if="icon" :icon="icon" />
        </slot>
        <!-- UiHelpLabel renders its text through UiTooltip, whose root is a
             reka TooltipProvider with no DOM node — a fallthrough `class` would
             be dropped. Wrap it in a real span so the title size/tone lands. -->
        <span v-if="title && tooltip" :class="titleClass">
          <UiHelpLabel :text="title" :tooltip="tooltip" />
        </span>
        <span v-else-if="title" :class="titleClass">{{ title }}</span>
      </div>
      <div class="flex items-center justify-between gap-3">
        <slot name="header-trailing">
          <span v-if="metricLabel" class="text-sm text-muted">{{ metricLabel }}</span>
        </slot>
        <NuxtLink
          v-if="viewMoreTo"
          :to="viewMoreTo"
          class="inline-flex min-h-11 items-center gap-1 text-xs text-muted hover:text-default transition-colors group/link"
        >
          {{ viewMoreLabel }}
          <UiIcon name="next" class="size-3 transition-transform group-hover/link:translate-x-0.5" aria-hidden="true" />
        </NuxtLink>
      </div>
    </div>

    <div data-ui-surface="card" class="relative rounded-(--ui-datalist-radius) border border-default bg-(--ui-datalist-bg) shadow-(--ui-datalist-shadow) flex flex-col flex-1 overflow-hidden">
      <UiRefreshHairline v-if="isRefreshing" />
      <!-- Loading -->
      <div v-if="isLoading" class="px-3 py-3 space-y-1">
        <UiSkeleton :lines="loadingCount" :base="180" :range="80" />
      </div>

      <!-- Failed with nothing in hand: never the empty copy. -->
      <div
        v-else-if="view._tag === 'error' && failure"
        role="alert"
        data-ui="UiDataList-error"
        class="flex flex-1 items-start gap-2.5 px-3 py-3"
      >
        <UiIcon name="caution" class="mt-0.5 size-4 shrink-0 text-error" aria-hidden="true" />
        <div class="min-w-0 flex-1">
          <p class="text-sm font-medium text-default">
            {{ failure.title }}
          </p>
          <p class="text-sm text-muted">
            {{ failure.body }}
          </p>
          <UiButton v-if="onRetry && failure.retryable" purpose="secondary" size="xs" icon="refresh" class="mt-2" @click="onRetry()">
            {{ copy.retryLabel }}
          </UiButton>
        </div>
      </div>

      <!-- Empty: only a read that answered with no rows reaches this branch. -->
      <div v-else-if="view._tag === 'empty'" class="px-4 py-6 text-center flex-1 flex flex-col items-center justify-center">
        <UiIcon v-if="emptyIcon" :name="emptyIcon" class="size-6 text-muted/40 mb-2" aria-hidden="true" />
        <p class="text-sm text-dimmed">
          <slot name="empty">
            {{ emptyText }}
          </slot>
        </p>
      </div>

      <!-- Items — condensed by default. `min-h-11` keeps the 44px touch target
           on coarse pointers; from `sm` up a row floors at 32px, so a 5-row
           list costs ~60px less height for the same signal. Rows with two-line
           or badge content still grow past the floor on their own. -->
      <!-- A failed refresh keeps the rows in hand and says so above them. -->
      <div
        v-if="view._tag === 'data' && failure"
        role="alert"
        data-ui="UiDataList-error"
        class="flex items-start gap-2.5 border-b border-default px-3 py-2"
      >
        <UiIcon name="caution" class="mt-0.5 size-4 shrink-0 text-error" aria-hidden="true" />
        <p class="min-w-0 flex-1 text-sm text-muted">
          <span class="font-medium text-default">{{ failure.title }}.</span> {{ failure.body }}
        </p>
        <UiButton v-if="onRetry && failure.retryable" purpose="secondary" size="xs" icon="refresh" @click="onRetry()">
          {{ copy.retryLabel }}
        </UiButton>
      </div>
      <div v-if="view._tag === 'data'" class="flex-1 p-1 space-y-0.5 transition-opacity duration-150" :class="isRefreshing && 'opacity-60'">
        <component
          :is="itemTo && itemTo(item) ? NuxtLink : 'div'"
          v-for="(item, index) in rows"
          :key="itemKey(item, index)"
          :to="itemTo ? itemTo(item) || undefined : undefined"
          class="relative flex min-h-11 sm:min-h-8 items-center gap-2 py-1 px-2.5 rounded-lg group hover:bg-accented transition-colors"
        >
          <div
            v-if="barValue"
            class="absolute inset-y-0 left-0 rounded-lg opacity-[0.05] dark:opacity-[0.07] pointer-events-none"
            :class="barColor"
            :style="{ width: `${barPct(item)}%` }"
          />
          <div class="relative flex-1 min-w-0 flex items-center justify-between gap-2">
            <slot :item="item" :index="index" />
          </div>
          <UiIcon
            v-if="itemTo && itemTo(item)"
            name="chevron-right"
            class="size-3.5 text-dimmed shrink-0"
            aria-hidden="true"
          />
        </component>
      </div>

      <!-- Footer -->
      <div v-if="$slots.footer && view._tag === 'data'" class="px-4 pb-3 pt-2">
        <slot name="footer" />
      </div>
    </div>
  </div>
</template>
