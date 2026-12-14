<script setup lang="ts">
import { useResizeObserver } from '@vueuse/core'
import { computed, onMounted, ref, useTemplateRef } from 'vue'

const {
  name = 'UiTableFrame',
  bordered = false,
  rowHover = false,
  scrolled = false,
  compact = false,
  contained = false,
  // No default on purpose. `role="region"` is a LANDMARK: several unlabelled
  // tables on one page would each announce the same generic name, which is the
  // exact failure landmark navigation exists to avoid. Unnamed frames fall back
  // to `role="group"`, which stays keyboard-scrollable without polluting the
  // landmark rotor.
  scrollLabel,
} = defineProps<{
  name?: string
  bordered?: boolean
  rowHover?: boolean
  scrolled?: boolean
  /** Compact inline table chrome: muted sentence-case header bar, no spacer gap. */
  compact?: boolean
  /**
   * The frame is its own scroll box, as in `UiTable fill`: the header sticks
   * to the frame's top. Otherwise the header sticks to the page, below the
   * sticky page header.
   */
  contained?: boolean
  scrollLabel?: string
}>()

// Any overflow other than `visible` makes the frame a scroll box, and a sticky
// header sticks to its nearest scroll box. A frame with no bounded height never
// scrolls, so the header never stuck. So the frame scrolls only while its table
// is wider than it: then the table scrolls sideways inside the frame and the
// header scrolls with it. A table that fits leaves the frame `visible`, and the
// header sticks to the page. A breakpoint cannot decide this: a table in a
// narrow card overflows at any width.
const frame = useTemplateRef<HTMLElement>('frame')
const table = computed(() => frame.value?.querySelector<HTMLElement>(':scope > table') ?? null)
// Scroll until measured, so a wide table never spills over the page first.
const overflowing = ref(true)

function measure(): void {
  const el = frame.value
  if (el)
    overflowing.value = el.scrollWidth > el.clientWidth + 1
}

useResizeObserver([frame, table], measure)
onMounted(measure)
</script>

<template>
  <div
    ref="frame"
    :data-ui="name"
    :data-bordered="bordered || undefined"
    :data-row-hover="rowHover || undefined"
    :data-scrolled="scrolled || undefined"
    :data-compact="compact || undefined"
    :data-contained="contained || undefined"
    :data-overflowing="overflowing || undefined"
    :aria-label="scrollLabel"
    :role="scrollLabel ? 'region' : 'group'"
    tabindex="0"
    class="w-full overscroll-x-contain"
    :class="[
      contained ? 'overflow-auto' : overflowing ? 'overflow-x-auto' : 'overflow-x-visible',
      bordered ? 'rounded-xl border border-default bg-[var(--ui-table-bg,var(--ui-bg))]' : '',
    ]"
  >
    <slot />
  </div>
</template>

<style scoped>
/*
 * The page header publishes its height as --ui-table-sticky-top
 * (`useTableStickyOffset`), so the table header stops below it, and a
 * page change scrolls the table top to just below it.
 */
[data-ui] {
  scroll-margin-top: var(--ui-table-sticky-top, 0px);
}

[data-contained] {
  scroll-margin-top: 0;
}

:deep(table) {
  width: 100%;
  border-collapse: collapse;
}

:deep(thead) {
  position: sticky;
  inset-block-start: var(--ui-table-sticky-top, 0px);
  z-index: 10;
  background: var(--ui-table-head-bg, var(--ui-bg));
}

:deep(thead th) {
  border-block-end: 1px solid var(--ui-border);
  background: var(--ui-table-head-bg, var(--ui-bg));
}

/*
 * A frame that scrolls (contained, or sideways because its table is wider
 * than it) is the header's scroll box, so the page header's offset does not
 * apply: inside the frame it would push the header down over the first rows.
 */
[data-contained] :deep(thead),
[data-overflowing] :deep(thead) {
  inset-block-start: 0;
}

/*
 * A frame that no longer scrolls no longer clips its corners, so the header's
 * own background would square off the rounded border. Round the outer header
 * cells to sit inside it.
 */
[data-bordered] :deep(thead tr:first-child > th:first-child) {
  border-start-start-radius: calc(0.75rem - 1px);
}

[data-bordered] :deep(thead tr:first-child > th:last-child) {
  border-start-end-radius: calc(0.75rem - 1px);
}

[data-compact] :deep(thead th) {
  background: var(--ui-table-compact-head-bg, var(--ui-bg-muted));
  text-transform: none;
  letter-spacing: 0;
  font-size: 11px;
  font-weight: 560;
  padding-block: 0.4375rem;
}

[data-compact] :deep(tbody > tr.spacer) {
  display: none;
}

[data-compact] :deep(tbody > tr.spacer + tr > :is(th, td)) {
  border-block-start: 0;
}

:deep(tbody > tr.spacer) {
  block-size: 0.25rem;
}

:deep(tbody > tr.spacer + tr > :is(th, td)) {
  border-block-start: 4px solid transparent;
  background-clip: padding-box;
}

:deep(tbody > tr:not(.spacer):not(:last-child) > :is(th, td)) {
  border-block-end: 1px solid var(--ui-border);
}

[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)) {
  transition: background-color 140ms ease-out;
}

[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row):not([data-state='selected']):hover > :is(th, td)),
[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row):not([data-state='selected']):focus-visible > :is(th, td)) {
  background: var(--ui-table-row-hover-bg, var(--ui-hover-bg, var(--ui-bg-muted)));
}

[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row):not([data-state='selected']):hover > :is(th, td):first-child),
[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row):not([data-state='selected']):focus-visible > :is(th, td):first-child) {
  border-start-start-radius: 0.5rem;
  border-end-start-radius: 0.5rem;
}

[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row):not([data-state='selected']):hover > :is(th, td):last-child),
[data-row-hover] :deep(tbody > tr:not(.spacer):not(.expanded-row):not([data-state='selected']):focus-visible > :is(th, td):last-child) {
  border-start-end-radius: 0.5rem;
  border-end-end-radius: 0.5rem;
}

[data-row-hover] :deep(tbody > tr.spacer + tr:hover > :is(th, td)),
[data-row-hover] :deep(tbody > tr.spacer + tr:focus-visible > :is(th, td)) {
  background-clip: border-box;
}

/*
 * One continuous selection band: the fill runs the whole row and only its two
 * end cells round, so the row reads as a single shape rather than a strip of
 * separately rounded cells. Same geometry as the hover treatment above, which
 * is what makes hovering a selected row a no-op instead of a shape change.
 */
:deep(tbody > tr[data-state='selected'] > :is(th, td)) {
  background: color-mix(in srgb, var(--ui-primary) 12%, var(--ui-bg));
  border-radius: 0;
}

:deep(tbody > tr[data-state='selected'] > :is(th, td):first-child) {
  border-start-start-radius: 0.5rem;
  border-end-start-radius: 0.5rem;
}

:deep(tbody > tr[data-state='selected'] > :is(th, td):last-child) {
  border-start-end-radius: 0.5rem;
  border-end-end-radius: 0.5rem;
}

:deep(table[data-size='xs'] tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)) {
  block-size: 2.75rem;
  padding-block: 0.25rem;
}

:deep(table[data-size='sm'] tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)),
:deep(table[data-size='md'] tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)) {
  block-size: 2.75rem;
}

[data-scrolled] :deep(thead) {
  box-shadow: var(--elevation-overlay);
}

:deep(thead) {
  transition: box-shadow 200ms ease-out;
}

/*
 * Rows shrink on a PRECISE pointer, not on a wide screen. A tablet is both wide
 * and touched, and in a click-through table the row is the primary target — a
 * 40px row on a touch device is under the 44px floor.
 */
@media (min-width: 40rem) and (pointer: fine) {
  :deep(table[data-size='xs'] tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)) {
    block-size: 2rem;
  }

  :deep(table[data-size='sm'] tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)),
  :deep(table[data-size='md'] tbody > tr:not(.spacer):not(.expanded-row) > :is(th, td)) {
    block-size: 2.5rem;
  }
}
</style>
