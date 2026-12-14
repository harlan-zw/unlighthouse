<script setup lang="ts">
import type { UiTableCellProps } from '../../shared/table'
import { computed } from 'vue'
import { uiTableVisibleFromClass } from '../../shared/table'

const {
  align = 'left',
  sortable = false,
  noPadding = false,
  numeric = false,
  sortDirection = false,
  ariaLabel,
  visibleFrom,
  colspan,
  title,
} = defineProps<UiTableCellProps & {
  sortable?: boolean
  noPadding?: boolean
  sortDirection?: 'asc' | 'desc' | false
  ariaLabel?: string
  /** Columns this header spans, e.g. a group header over two metric columns. */
  colspan?: number | string
  /** Native tooltip, e.g. what a terse column label measures. */
  title?: string
}>()

const emit = defineEmits<{ sort: [event: MouseEvent] }>()

const resolvedAlign = computed(() => numeric ? 'right' : align)
const justify = computed(() => resolvedAlign.value === 'right'
  ? 'justify-end'
  : resolvedAlign.value === 'center'
    ? 'justify-center'
    : 'justify-start')
// Vertical padding lives here, not on the consumer's <tr>. UiTable sets `h-10`
// on its own header row, but this primitive exists for hand-rolled tables where
// there is no such row — without `py-*` a 10px label's line box is the entire
// header height and the text sits jammed against the bottom border.
//
// A sortable header moves its padding onto the inner button so the whole cell
// is the click target. The button carries the same `px-3` as UiTableTd, or a
// sortable numeric header sits 4px inboard of its own column's digits.
const padClass = computed(() => noPadding || sortable
  ? ''
  : 'px-3 py-2.5')
const sortIcon = computed(() => sortDirection ? 'collapse' : 'sort')
const sortIconClass = computed(() => sortDirection === 'desc'
  ? 'rotate-180'
  : '')
</script>

<template>
  <th
    scope="col"
    :colspan="colspan"
    :title="title"
    class="text-label ui-table-head text-left whitespace-nowrap border-b border-default bg-default"
    :class="[padClass, numeric ? 'text-right tabular-nums' : '', visibleFrom ? uiTableVisibleFromClass[visibleFrom] : '']"
    :aria-sort="sortable ? sortDirection === 'asc' ? 'ascending' : sortDirection === 'desc' ? 'descending' : 'none' : undefined"
  >
    <button
      v-if="sortable"
      type="button"
      class="flex min-h-11 w-full items-center gap-1 rounded px-3 py-2.5 text-label ui-table-head text-muted transition-colors hover:text-default focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-0"
      :class="justify"
      :aria-label="ariaLabel"
      @click="emit('sort', $event)"
    >
      <slot />
      <UiIcon :name="sortIcon" class="size-3 text-dimmed transition-transform duration-150" :class="sortIconClass" aria-hidden="true" />
    </button>
    <div v-else class="flex items-center gap-1" :class="justify">
      <slot />
    </div>
  </th>
</template>
