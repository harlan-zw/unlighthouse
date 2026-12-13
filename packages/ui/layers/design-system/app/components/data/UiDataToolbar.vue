<script setup lang="ts">
import { createReusableTemplate } from '@vueuse/core'
import { computed, useSlots, useTemplateRef } from 'vue'
import { useEdgeFade } from '../../composables/useEdgeFade'
import { usePortfolioChartSync } from '../../composables/usePortfolioChartSync'

// `DefineMenu` is a second root node, so attrs bind to the toolbar explicitly.
defineOptions({ inheritAttrs: false })

// Shared data page toolbar: the page's options as ONE `role="toolbar"` element
// of at most two lines at every width.
//
//  - Line 1, data scope: `#scope` (date range and compare, search type or data
//    source, filters) then `#chips` (one condition chip per applied filter)
//    on the left, `#mode` ("Show as") on the right.
//  - Line 2, view: `#metrics` (the metric chips, which are the chart legend) on
//    the left, `#layout` (layout toggle, Collapse all) on the right.
//
// Labels drop by the toolbar's own container width (`data-toolbar`), not the
// viewport: controls mark labels `data-toolbar-label`, short labels
// `data-toolbar-short`, detail suffixes `data-toolbar-detail`, and collapsible
// chevrons `data-toolbar-chevron`.
const {
  label,
  overflow = true,
  compareLabel = null,
  refreshing,
  loading = false,
} = defineProps<{
  /** Accessible name of the toolbar. */
  label: string
  /** Offer the ⋯ menu below `sm`. Turn off when it would be empty (one site and no comparison). */
  overflow?: boolean
  /** The drawn comparison ("Previous period"): the ⋯ menu adds the period key. Null when none is drawn. */
  compareLabel?: string | null
  /** Show a subtle 1.5px SWR progress hairline along the bottom edge while views refetch in place. */
  refreshing?: boolean
  /** Render the zero-CLS cold-load skeleton matching this toolbar's slot layout. */
  loading?: boolean
}>()

defineSlots<{
  scope?: () => unknown
  mode?: () => unknown
  chips?: () => unknown
  metrics?: () => unknown
  layout?: (props: { placement: 'inline' | 'menu' }) => unknown
}>()
const portfolioSync = usePortfolioChartSync()
const isRefreshing = computed(() => Boolean(refreshing || portfolioSync?.refreshing.value))

const slots = useSlots()
// No metric chips: below `sm` the toolbar is one line and "Show as" lives in ⋯.
const modeInMenu = computed(() => !slots.metrics && !!slots.mode)
const showMenu = computed(() => modeInMenu.value || (overflow && (!!slots.layout || !!compareLabel)))
// Line 2 only shows below `sm` when it holds metrics. Without them the ⋯ menu
// sits on line 1, or a toolbar with only `#layout` had no menu on a phone.
const menuOnLine1 = computed(() => showMenu.value && !slots.metrics)
const [DefineMenu, ReuseMenu] = createReusableTemplate()

const metricsEl = useTemplateRef<HTMLElement>('metricsEl')
const { fadeStart, fadeEnd } = useEdgeFade(metricsEl)
const scopeEl = useTemplateRef<HTMLElement>('scopeEl')
const { fadeStart: scopeFadeStart, fadeEnd: scopeFadeEnd } = useEdgeFade(scopeEl)
</script>

<template>
  <DefineMenu>
    <UiPopover :content="{ align: 'end', side: 'bottom', sideOffset: 8 }">
      <button
        type="button"
        aria-label="View options"
        class="sm:hidden ml-auto shrink-0 inline-flex items-center justify-center size-11 rounded-lg border border-default text-muted hover:text-default hover:border-accented transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary"
      >
        <UiIcon name="more-horizontal" class="size-4" aria-hidden="true" />
      </button>
      <template #panel>
        <div class="p-1.5 flex flex-col gap-1" :class="modeInMenu ? 'w-72' : 'w-64'" role="group" aria-label="View options">
          <div v-if="modeInMenu" class="order-first flex flex-col items-start gap-2 px-2 py-1 text-sm text-default">
            Show as
            <slot name="mode" />
          </div>
          <slot name="layout" placement="menu" />
          <div v-if="compareLabel" class="px-2 pt-2 pb-1 space-y-1.5 text-xs text-muted" :class="$slots.layout || modeInMenu ? 'mt-1 border-t border-default' : ''">
            <p class="flex items-center gap-3">
              <span class="w-5 border-t-2 border-current text-default" aria-hidden="true" />
              Selected period
            </p>
            <p class="flex items-center gap-3">
              <span class="w-5 border-t-2 border-dashed border-current" aria-hidden="true" />
              {{ compareLabel }}
            </p>
          </div>
        </div>
      </template>
    </UiPopover>
  </DefineMenu>

  <UiFilterBarSkeleton
    v-if="loading"
    v-bind="$attrs"
    :label="label"
    :show-search="false"
    :show-mode="!!$slots.mode"
    :show-metrics="!!$slots.metrics"
  />

  <!-- Give focus rings room inside both scroll areas. Negative margins keep the controls aligned. -->
  <div v-else v-bind="$attrs" role="toolbar" :aria-label="label" class="ui-data-toolbar relative flex flex-col gap-2 min-w-0">
    <div class="flex items-center gap-2 min-w-0">
      <!-- Line 1 never wraps and never slides under `#mode`: if the scope
           still does not fit once labels and chevrons drop, it scrolls.
           Its controls never shrink, so no label breaks onto two lines. -->
      <div
        ref="scopeEl"
        class="ui-edge-fade -m-0.5 flex items-center gap-2 min-w-0 overflow-x-auto p-0.5 *:shrink-0"
        :data-fade-start="scopeFadeStart || undefined"
        :data-fade-end="scopeFadeEnd || undefined"
      >
        <slot name="scope" />
        <!-- Condition chips sit in the same row, after the filter menu, so
             a filter reads as part of the scope it narrows. -->
        <div v-if="$slots.chips" data-toolbar-chips class="hidden sm:flex items-center gap-1.5 shrink-0">
          <slot name="chips" />
        </div>
      </div>
      <div v-if="$slots.mode" class="ml-auto items-center gap-2 shrink-0" :class="modeInMenu ? 'hidden sm:flex' : 'flex'">
        <slot name="mode" />
      </div>
      <!-- Without metrics, the layout controls keep to line 1, right-aligned. -->
      <div v-if="$slots.layout && !$slots.metrics" class="hidden sm:flex items-center gap-2 shrink-0" :class="!$slots.mode && 'ml-auto'">
        <slot name="layout" placement="inline" />
      </div>
      <ReuseMenu v-if="menuOnLine1" />
    </div>

    <!-- Below `sm` line 1 scrolls, so an applied filter there could sit out of
         view. The chips get their own wrapping line instead: a filtered view
         always shows what filters it. -->
    <div v-if="$slots.chips" data-toolbar-chips-row class="flex flex-wrap items-center gap-1.5 sm:hidden">
      <slot name="chips" />
    </div>

    <div v-if="$slots.metrics" class="flex items-center gap-2 min-w-0">
      <div
        v-if="$slots.metrics"
        ref="metricsEl"
        class="ui-edge-fade -m-0.5 min-w-0 flex-1 overflow-x-auto p-0.5"
        :data-fade-start="fadeStart || undefined"
        :data-fade-end="fadeEnd || undefined"
      >
        <slot name="metrics" />
      </div>
      <div v-if="$slots.layout" class="hidden sm:flex items-center gap-2 shrink-0 ml-auto">
        <slot name="layout" placement="inline" />
      </div>
      <ReuseMenu v-if="showMenu && !menuOnLine1" />
    </div>

    <div
      v-if="isRefreshing"
      aria-hidden="true"
      class="pointer-events-none absolute inset-x-0 -bottom-1 h-[1.5px] overflow-hidden rounded-full"
    >
      <div class="ui-swr-hairline h-full w-2/5" />
    </div>
  </div>
</template>

<style scoped>
.ui-data-toolbar {
  container: data-toolbar / inline-size;
}

/* Narrow row: iconed controls drop their labels and the date range shows its
   short label, so line 1 never wraps. 40rem is line 1 at full labels. */
@container data-toolbar (width < 40rem) {
  .ui-data-toolbar :deep([data-toolbar-label]) {
    display: none;
  }
  .ui-data-toolbar :deep([data-toolbar-short]) {
    display: inline;
  }
  .ui-data-toolbar :deep([data-toolbar-chevron]) {
    display: none;
  }
}

/* Wide row: the date range adds its resolved days. */
@container data-toolbar (width >= 56rem) {
  .ui-data-toolbar :deep([data-toolbar-detail]) {
    display: inline;
  }
}
</style>
