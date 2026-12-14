<script setup lang="ts" generic="T extends object">
import type {
  Column,
  ColumnFiltersState,
  ColumnVisibilityState,
  ExpandedState,
  Row,
  RowSelectionState,
  SortingState,
} from '@tanstack/vue-table'
import type { UiTableColumn, UiTableFeatures, UiTableProps, UiTableSlots } from '../../shared/table'
import { FlexRender, functionalUpdate, useTable } from '@tanstack/vue-table'
import { useIntersectionObserver } from '@vueuse/core'
import { computed, ref, toRef, useId, useTemplateRef, watch } from 'vue'
import { resolveUiTablePageSize, resolveUiTableRowId, uiTableCellSizeClass, uiTableCellSlotName, uiTableFeatures, uiTableSkeletonSizeClass, uiTableVisibleFromClass } from '../../shared/table'
import { uiTableExport } from '../../shared/table-export'

const {
  data,
  columns,
  selected,
  controlledSelection = false,
  rowHover = false,
  rowClickable = false,
  enableSorting = false,
  manualSorting = false,
  pageSize,
  ignoreHeader,
  size = 'md',
  loading = false,
  loadingRows = 5,
  rowId,
  manualPagination = false,
  disablePagination = false,
  total,
  rowClass,
  activeRowId,
  initialExpandedRowId,
  expandedRowId,
  label,
  bordered = false,
  paginationPreset = 'default',
  fill = false,
  exportFilename,
} = defineProps<UiTableProps<T>>()

const emit = defineEmits<{
  'rowSelectionChange': [value: RowSelectionState]
  'rowClick': [row: T]
  'update:page': [page: number]
  'sortColumn': [column: string]
}>()

const slots = defineSlots<UiTableSlots<T>>()

const selectedModel = defineModel<RowSelectionState>('selected')
const pageModel = defineModel<number>('page', { default: 1 })
const sortingModel = defineModel<SortingState>('sorting', {
  default: () => [],
})
const tableInstanceId = useId()

const columnFilters = ref<ColumnFiltersState>([])
const columnVisibility = ref<ColumnVisibilityState>({})
const rowSelection = ref(selected || {})
const expanded = ref<ExpandedState>({})
const controlledExpansion = computed<ExpandedState>(() => expandedRowId
  ? { [expandedRowId]: true }
  : {})
// Unset, a table pages at 25 once it reaches 50 rows and shows every row below
// that (DESIGN.md). It used to page at 10, so a 12-row table hid two rows.
const resolvedPageSize = computed(() => resolveUiTablePageSize(pageSize, data.length, manualPagination))
// Client mode reads the page from `v-model:page`, so a page restored from the
// URL lands on that page rather than on page 1.
const pagination = ref({
  pageIndex: manualPagination
    ? 0
    : Math.max(0, pageModel.value - 1),
  pageSize: resolvedPageSize.value,
})

// Props are read live, never copied once. A copy kept the first `pageSize` in
// the row slice while the pager counted pages of the new size, and kept the
// first `selected` after the parent cleared it.
watch(resolvedPageSize, (size) => {
  pagination.value = { ...pagination.value, pageSize: size }
})
// A new size from the caller starts again at page 1. A size that follows the
// row count does not: rows arriving after mount would reset a restored page.
watch(() => pageSize, () => {
  pagination.value = { pageIndex: 0, pageSize: resolvedPageSize.value }
  if (!manualPagination)
    pageModel.value = 1
})
watch(() => selected, (value) => {
  if (!controlledSelection)
    rowSelection.value = value ?? {}
})
watch(pageModel, (page) => {
  if (!manualPagination && page - 1 !== pagination.value.pageIndex) {
    pagination.value = {
      ...pagination.value,
      pageIndex: Math.max(0, page - 1),
    }
  }
})

watch(() => initialExpandedRowId, (value) => {
  expanded.value = value
    ? { [value]: true }
    : {}
}, { immediate: true })

function getSortDirection(columnId: string): 'asc' | 'desc' | false {
  const entry = sortingModel.value.find(s => s.id === columnId)
  if (!entry)
    return false
  return entry.desc ? 'desc' : 'asc'
}

function getAriaSort(columnId: string): 'ascending' | 'descending' | 'none' {
  const dir = getSortDirection(columnId)
  if (dir === 'asc')
    return 'ascending'
  if (dir === 'desc')
    return 'descending'
  return 'none'
}

/**
 * The direction one more click on a header selects. The first click follows
 * TanStack's first direction: largest first for numbers and dates, A to Z for
 * text, unless the column sets `sortDescFirst`. The second click flips it and
 * the third clears the sort. A first click that showed the smallest clicks
 * first read as an empty table.
 */
function nextSortDirection(column: Column<UiTableFeatures, T, unknown>): 'asc' | 'desc' | false {
  const first = column.getFirstSortDir()
  const current = getSortDirection(column.id)
  if (!current)
    return first
  if (current === first) {
    return first === 'asc'
      ? 'desc'
      : 'asc'
  }
  return false
}

function toggleSort(column: Column<UiTableFeatures, T, unknown>) {
  if (manualSorting) {
    emit('sortColumn', column.id)
    return
  }
  const next = nextSortDirection(column)
  sortingModel.value = next
    ? [
        { id: column.id, desc: next === 'desc' },
      ]
    : []
}

function setClientPage(page: number) {
  table.setPageIndex(page - 1)
  pageModel.value = page
  emit('update:page', page)
}

function getTextAlignClass(align?: 'left' | 'center' | 'right', numeric = false): string {
  if (numeric)
    return 'text-right tabular-nums'
  if (align === 'center')
    return 'text-center'
  if (align === 'right')
    return 'text-right'
  return 'text-left'
}

function rowExpansionStateId(row: Row<UiTableFeatures, T>): string {
  return `${tableInstanceId}-row-${row.index}-expansion-state`
}

const nestedControlSelector = 'a, button, input, select, textarea, [role="button"], [role="link"], [contenteditable="true"]'

function eventTargetsNestedControl(event: Event): boolean {
  return event.target instanceof Element
    && event.target !== event.currentTarget
    && event.target.closest(nestedControlSelector) !== null
}

function activateRow(row: T, tanstackRow: Row<UiTableFeatures, T>) {
  if (!rowClickable)
    return
  emit('rowClick', row)
  if (slots['expanded-component'] && expandedRowId === undefined) {
    if (tanstackRow.getIsExpanded())
      expanded.value = {}
    else
      expanded.value = { [tanstackRow.id]: true }
  }
}

function onRowClick(e: MouseEvent, row: T, tanstackRow: Row<UiTableFeatures, T>) {
  if (eventTargetsNestedControl(e))
    return
  activateRow(row, tanstackRow)
}

function onRowKeydown(e: KeyboardEvent, row: T, tanstackRow: Row<UiTableFeatures, T>) {
  if (eventTargetsNestedControl(e))
    return
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault()
    activateRow(row, tanstackRow)
  }
}

// Optional trailing actions column (row buttons/menus). Rendered outside the
// TanStack column model so callers express rich actions as a slot, not a cell
// render fn. `colSpan` accounts for it in the empty/skeleton rows.
const hasActions = computed(() => !!slots.actions)
const colSpan = computed(() => columns.length + (hasActions.value ? 1 : 0))

function uiColumnDef(column: Column<UiTableFeatures, T, unknown>): UiTableColumn<T> {
  return column.columnDef as UiTableColumn<T>
}

const table = useTable<UiTableFeatures, T>({
  features: uiTableFeatures,
  data: toRef(() => data),
  columns: toRef(() => columns),
  enableSorting,
  manualSorting,
  // `disablePagination` mounts every row. Left to the client row model it
  // still sliced rows to `pageSize` and hid the rest with no pager to reach them.
  manualPagination: manualPagination || disablePagination,
  // The table owns expansion. TanStack's default reset cleared it on the first
  // data change, so `initialExpandedRowId` died when rows loaded after mount
  // and every refetch collapsed the open row.
  autoResetExpanded: false,
  ...(manualPagination && total != null && { rowCount: total }),
  onPaginationChange(u) {
    pagination.value = functionalUpdate(u, pagination.value)
    // TanStack resets the page when the data changes; the parent model follows.
    const page = pagination.value.pageIndex + 1
    if (!manualPagination && page !== pageModel.value)
      pageModel.value = page
  },
  onSortingChange: u => sortingModel.value = functionalUpdate(u, sortingModel.value),
  onColumnFiltersChange: u => columnFilters.value = functionalUpdate(u, columnFilters.value),
  onColumnVisibilityChange: u => columnVisibility.value = functionalUpdate(u, columnVisibility.value),
  getRowId: (row, index) => resolveUiTableRowId(row, index, rowId),
  onRowSelectionChange(u) {
    const target = controlledSelection ? selectedModel : rowSelection
    target.value = functionalUpdate(u, target.value ?? {})
    // Emitted from the user's change in both modes. A watch on the internal
    // copy never fired in controlled mode, and echoed prop syncs back up.
    emit('rowSelectionChange', target.value)
  },
  onExpandedChange(u) {
    if (expandedRowId === undefined)
      expanded.value = functionalUpdate(u, expanded.value)
  },
  state: {
    get pagination() { return pagination.value },
    get sorting() { return sortingModel.value },
    get columnFilters() { return columnFilters.value },
    get columnVisibility() { return columnVisibility.value },
    get rowSelection() {
      return controlledSelection
        ? selectedModel.value ?? {}
        : rowSelection.value
    },
    get expanded() {
      return expandedRowId === undefined
        ? expanded.value
        : controlledExpansion.value
    },
  },
})

const currentPage = computed(() => table.atoms.pagination.get().pageIndex + 1)
const paginationTotal = computed(() => manualPagination
  ? total ?? 0
  : data.length)
const paginationPage = computed(() => manualPagination ? pageModel.value : currentPage.value)
const showPagination = computed(() => !disablePagination && paginationTotal.value > resolvedPageSize.value)

function setPaginationPage(page: number): void {
  if (manualPagination) {
    pageModel.value = page
    emit('update:page', page)
    return
  }
  setClientPage(page)
}

// Exposed so callers can reach the TanStack instance (e.g. a column-visibility
// menu via `getAllLeafColumns()`).
defineExpose({ table })

// Sticky-header shadow: a zero-height sentinel sits at the top of the wrapper;
// once it scrolls out through the top the sticky thead has reached the edge, so
// we lift it. IntersectionObserver fires only on crossing — no per-scroll
// `getBoundingClientRect()` reflow (the old window-scroll listener ran a
// querySelector + layout read on every tick, for every mounted table).
const sentinelEl = useTemplateRef<HTMLElement>('sentinelEl')
const isScrolled = ref(false)

useIntersectionObserver(sentinelEl, ([entry]) => {
  if (entry)
    isScrolled.value = !entry.isIntersecting
})

// Dev guard: pagination (default + manual) bounds the rendered rows, but
// `disablePagination` mounts every row. Warn before that becomes a perf problem
// so the caller paginates or caps the list rather than virtualizing blindly.
if (import.meta.dev) {
  const ROW_WARN_THRESHOLD = 150
  let warned = false
  watch(() => disablePagination && data.length, () => {
    if (disablePagination && data.length > ROW_WARN_THRESHOLD && !warned) {
      warned = true
      console.warn(`[UiTable] rendering ${data.length} rows with disablePagination — every row mounts to the DOM. Paginate, cap the list, or split it to keep rendering performant.`)
    }
  }, { immediate: true })
}
</script>

<template>
  <div class="w-full" :class="fill && 'flex h-full min-h-0 flex-col'">
    <UiTableExport
      v-if="exportFilename && !manualPagination"
      class="mb-2"
      :filename="exportFilename"
      :rows="() => uiTableExport(table).rows"
      :columns="uiTableExport(table).columns"
    />
    <UiTableFrame
      name="UiTable"
      :class="fill && 'min-h-0 flex-1'"
      :bordered="bordered"
      :contained="fill"
      :row-hover="rowHover || rowClickable"
      :scrolled="isScrolled"
      :scroll-label="label ? `${label} table scroll area` : undefined"
    >
      <div ref="sentinelEl" aria-hidden="true" class="h-px w-full" />
      <table class="w-full" :data-size="size" :aria-busy="loading || undefined">
        <caption v-if="label" class="sr-only">
          {{ label }}
        </caption>
        <thead v-if="!ignoreHeader">
          <tr v-for="headerGroup in table.getHeaderGroups()" :key="headerGroup.id" class="h-10">
            <th
              v-for="header in headerGroup.headers"
              :key="header.id"
              class="text-label ui-table-head text-left whitespace-nowrap border-b border-default bg-default"
              :class="[
                uiColumnDef(header.column).noPadding ? '' : header.column.getCanSort() ? 'px-2' : 'px-3',
                getTextAlignClass(uiColumnDef(header.column).align, uiColumnDef(header.column).numeric),
                uiColumnDef(header.column).visibleFrom ? uiTableVisibleFromClass[uiColumnDef(header.column).visibleFrom!] : '',
                uiColumnDef(header.column).headClass,
              ]"
              :aria-sort="header.column.getCanSort() ? getAriaSort(header.column.id) : undefined"
              scope="col"
            >
              <UiTableHeaderCell
                :header="header"
                :sort-direction="getSortDirection(header.column.id)"
                :next-sort-direction="manualSorting || !header.column.getCanSort() ? undefined : nextSortDirection(header.column)"
                @sort="toggleSort(header.column)"
              />
            </th>
            <th v-if="hasActions" class="w-px border-b border-default bg-default" scope="col">
              <span class="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody>
          <template v-if="table.getRowModel().rows?.length">
            <tr class="spacer" />
            <template v-for="row in table.getRowModel().rows" :key="row.id">
              <tr
                :data-state="(row.getIsSelected() || row.id === activeRowId) && 'selected'"
                :data-expanded="row.getIsExpanded()"
                :data-row-id="row.id"
                :tabindex="rowClickable ? 0 : undefined"
                :aria-describedby="rowClickable && slots['expanded-component'] ? rowExpansionStateId(row) : undefined"
                :aria-selected="row.getIsSelected() || row.id === activeRowId ? true : undefined"
                :class="[
                  rowClickable && 'cursor-pointer focus-visible:outline-2 focus-visible:-outline-offset-2 focus-visible:outline-primary',
                  rowClass?.(row.original),
                ]"
                @click="onRowClick($event, row.original, row)"
                @keydown="rowClickable && onRowKeydown($event, row.original, row)"
              >
                <component
                  :is="uiColumnDef(cell.column).rowHeader ? 'th' : 'td'"
                  v-for="cell in row.getVisibleCells()"
                  :key="cell.id"
                  :scope="uiColumnDef(cell.column).rowHeader ? 'row' : undefined"
                  class="ui-table-cell font-normal text-default relative"
                  :class="[
                    uiTableCellSizeClass[size],
                    uiColumnDef(cell.column).noPadding ? '' : cell.column.getCanSort() ? 'px-2' : 'px-3',
                    getTextAlignClass(uiColumnDef(cell.column).align, uiColumnDef(cell.column).numeric),
                    uiColumnDef(cell.column).visibleFrom ? uiTableVisibleFromClass[uiColumnDef(cell.column).visibleFrom!] : '',
                    uiColumnDef(cell.column).cellClass,
                    uiColumnDef(cell.column).ui?.td?.base || '',
                  ]"
                >
                  <span
                    v-if="rowClickable && slots['expanded-component'] && cell.id === row.getVisibleCells()[0]?.id"
                    :id="rowExpansionStateId(row)"
                    class="sr-only"
                  >
                    {{ row.getIsExpanded() ? 'Expanded.' : 'Collapsed.' }}
                    Press Enter or Space to {{ row.getIsExpanded() ? 'collapse' : 'expand' }} row details.
                  </span>
                  <UiSkeleton
                    v-if="loading && !uiColumnDef(cell.column).stableData"
                    :class="[uiTableSkeletonSizeClass[size]]"
                    :index="row.index * columns.length + cell.column.getIndex()"
                    :base="60"
                    :range="50"
                  />
                  <slot
                    v-else-if="slots[uiTableCellSlotName(cell.column.id)]"
                    :name="uiTableCellSlotName(cell.column.id)"
                    :row="row"
                    :cell="cell"
                    :value="cell.getValue()"
                  />
                  <FlexRender v-else :cell="cell" />
                </component>
                <td v-if="hasActions" class="text-right whitespace-nowrap px-3" :class="uiTableCellSizeClass[size]" @click.stop>
                  <slot name="actions" :row="row.original" />
                </td>
              </tr>
              <tr v-if="row.getIsExpanded()" class="expanded-row">
                <td :colspan="colSpan" class="px-2 pb-2">
                  <div class="rounded-lg bg-accented">
                    <slot name="expanded-component" :row="row.original" />
                  </div>
                </td>
              </tr>
            </template>
          </template>

          <template v-else-if="loading">
            <tr class="spacer" />
            <tr v-for="i in loadingRows" :key="`skeleton-${i}`">
              <td
                v-for="(col, j) in columns"
                :key="j"
                class="ui-table-cell px-3"
                :class="[
                  uiTableCellSizeClass[size],
                  getTextAlignClass(col.align, col.numeric),
                  col.visibleFrom ? uiTableVisibleFromClass[col.visibleFrom] : '',
                ]"
              >
                <UiSkeleton class="h-4" :index="i * columns.length + j" :base="60" :range="50" />
              </td>
            </tr>
          </template>

          <tr v-else>
            <td :colspan="colSpan" class="h-24 text-center" role="status">
              <slot name="empty">
                <!-- Neutral: this table does not know whether a filter is active.
                     A filtered empty belongs outside the table (UiDataTableSection). -->
                <span class="text-sm text-muted">No rows</span>
              </slot>
            </td>
          </tr>
        </tbody>
        <slot name="tfoot" />
      </table>
    </UiTableFrame>

    <UiTablePagination
      v-if="showPagination && paginationPreset === 'compact'"
      class="mt-3"
      variant="compact"
      :page="paginationPage"
      :page-size="resolvedPageSize"
      :total="paginationTotal"
      @update:page="setPaginationPage"
    />
    <UiTablePagination
      v-else-if="showPagination && paginationPreset === 'default'"
      class="mt-3"
      :page="paginationPage"
      :page-size="resolvedPageSize"
      :total="paginationTotal"
      @update:page="setPaginationPage"
    />
  </div>
</template>
