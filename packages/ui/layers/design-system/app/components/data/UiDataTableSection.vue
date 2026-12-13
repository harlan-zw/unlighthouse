<script lang="ts">
export interface UiDataTableSectionCopy {
  filteredSearch: string
  filteredFilters: string
  clearFilters: string
  clearSearch: string
}

export const UI_DATA_TABLE_SECTION_COPY: UiDataTableSectionCopy = {
  filteredSearch: 'No {items} match “{q}”',
  filteredFilters: 'No {items} match these filters',
  clearFilters: 'Clear filters',
  clearSearch: 'Clear search',
}
</script>

<script setup lang="ts" generic="T extends object">
import type { RowSelectionState, SortingState } from '@tanstack/vue-table'
import type { UiTableColumn, UiTableRowId, UiTableSize } from '../../shared/table'
import type { UiIcon as UiIconName } from '../../shared/ui-icons'
import { refDebounced } from '@vueuse/core'
import { computed, ref, watch } from 'vue'
import { formatGroupedNumber } from '../../composables/formatting'
import { listViewState } from '../../shared/view-state'

const {
  pending = false,
  rows,
  total,
  columns,
  error,
  pageSize = 25,
  searchable = true,
  searchPlaceholder = 'Search…',
  emptyIcon = 'search',
  emptyTitle = 'No results found',
  emptyDescription = '',
  itemLabel = 'items',
  manualPagination = true,
  manualSorting = false,
  rowHover = true,
  rowClickable = false,
  rowId,
  label,
  filtersActive = false,
  formatTotal,
  onClearFilters,
  loadMore = false,
  hasMore = false,
  loadingMore = false,
  loadedCount,
  tableSize = 'md',
  initialExpandedRowId,
  copy,
} = defineProps<{
  pending?: boolean
  rows: T[]
  total: number
  columns: UiTableColumn<T>[]
  error?: unknown
  pageSize?: number
  searchable?: boolean
  searchPlaceholder?: string
  emptyIcon?: UiIconName
  emptyTitle?: string
  emptyDescription?: string
  itemLabel?: string
  manualPagination?: boolean
  manualSorting?: boolean
  rowHover?: boolean
  rowClickable?: boolean
  rowId?: UiTableRowId<T>
  /** Accessible name for the table (passed through to <caption>). */
  label?: string
  /**
   * Whether any non-search filter is currently active. A read that answers
   * with no rows while a filter or search is active is a filtered empty: it
   * names the filters and offers one action to clear them.
   */
  filtersActive?: boolean
  /**
   * Clears every non-search filter. Bound with `@clear-filters`. When set, a
   * filtered empty offers "Clear filters", which also clears the search.
   */
  onClearFilters?: () => void
  /** Number formatter for the load-more "Showing X of Y" line. Defaults to `formatGroupedNumber`. */
  formatTotal?: (n: number) => string
  /**
   * Accumulating mode: rows grow by pages and a "Load more" button replaces
   * the numbered pager. A table never shows both.
   */
  loadMore?: boolean
  /** More rows exist past the loaded ones. */
  hasMore?: boolean
  /** The next page is loading: the button spins and the loaded rows stay undimmed. */
  loadingMore?: boolean
  /** Rows loaded so far. Defaults to the row count. */
  loadedCount?: number
  tableSize?: UiTableSize
  /** Row id to open when the rows first arrive, e.g. from a deep link. */
  initialExpandedRowId?: string
  /**
   * Words a site can reword. `{items}` is the item label and `{q}` the search.
   * Unset keys keep the defaults.
   */
  copy?: Partial<UiDataTableSectionCopy>
}>()

const emit = defineEmits<{
  retry: []
  sortColumn: [column: string]
  rowClick: [row: T]
  loadMore: []
}>()

defineSlots<{
  'stats'?: () => unknown
  'filters-leading'?: () => unknown
  'filters-trailing'?: () => unknown
  'notices'?: () => unknown
  'error'?: (props: { error: unknown }) => unknown
  /** Replaces the notice over kept rows after a failed refresh. */
  'refresh-error'?: (props: { error: unknown }) => unknown
  'empty'?: () => unknown
  'empty-actions'?: () => unknown
  'body'?: (props: { rows: T[], pending: boolean }) => unknown
  'expanded-component'?: (props: { row: T }) => unknown
  'actions'?: (props: { row: T }) => unknown
  'pagination-leading'?: () => unknown
  'footer'?: () => unknown
}>()

const text = computed<UiDataTableSectionCopy>(() => ({
  ...UI_DATA_TABLE_SECTION_COPY,
  ...copy,
}))
function fill(template: string, values: Record<string, string>): string {
  return template.replace(/\{(\w+)\}/g, (match, key: string) => values[key] ?? match)
}

function formatCount(n: number) {
  return formatTotal
    ? formatTotal(n)
    : formatGroupedNumber(n)
}
const loaded = computed(() => loadedCount ?? rows.length)

const search = defineModel<string>('search', { default: '' })
const page = defineModel<number>('page', { default: 1 })
const sorting = defineModel<SortingState>('sorting', {
  default: () => [],
})
const rowSelection = defineModel<RowSelectionState>('rowSelection')
const rowSelectionEnabled = computed(() => rowSelection.value !== undefined)
const searchDraft = ref(search.value)
const debouncedSearch = refDebounced(searchDraft, 300)
const isDebouncing = computed(() => searchDraft.value !== search.value)

// One state decides every branch. A refetch over rows already shown stays
// `data` with `refreshing`, so rows dim in place and never flash to skeletons.
// A failed refresh stays `data` with `refreshError`, so rows never vanish.
// Loading the next page is not a refetch: the loaded rows stay as they are.
const view = computed(() => listViewState({ pending: pending && !loadingMore, error, data: rows }))
const refreshing = computed(() => view.value._tag === 'data' && view.value.refreshing)
const refreshError = computed(() => view.value._tag === 'data'
  ? view.value.refreshError
  : null)
const showTable = computed(() => view.value._tag === 'loading' || view.value._tag === 'data')
const showPagination = computed(() => !loadMore && rows.length > 0 && total > pageSize)
const showLoadMore = computed(() => loadMore && rows.length > 0 && view.value._tag === 'data')
// A filter or search hides every row: a different claim from "no data".
const filteredEmpty = computed(() => view.value._tag === 'empty' && (searchDraft.value !== '' || filtersActive))
const canClearFilters = computed(() => filtersActive && Boolean(onClearFilters))

function clearFilters() {
  commitSearch('')
  onClearFilters?.()
}

watch(search, (value) => {
  if (value !== searchDraft.value)
    searchDraft.value = value
})

watch(debouncedSearch, (value) => {
  if (value !== search.value)
    search.value = value
})

function commitSearch(value = searchDraft.value) {
  searchDraft.value = value
  if (search.value !== value)
    search.value = value
}

function onSearchEscape(e: KeyboardEvent) {
  if (searchDraft.value !== '') {
    e.preventDefault()
    commitSearch('')
  }
  else {
    ;(e.target as HTMLInputElement | null)?.blur()
  }
}
</script>

<template>
  <div data-ui="UiDataTableSection" class="flex flex-col gap-4">
    <slot name="stats" />

    <!-- Filter row -->
    <div v-if="searchable || $slots['filters-leading'] || $slots['filters-trailing']" class="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3 sm:gap-4">
      <div class="flex items-center gap-1.5 flex-wrap">
        <slot name="filters-leading" />
      </div>
      <div class="flex w-full items-center gap-3 sm:w-auto">
        <slot name="filters-trailing" />
        <UInput
          v-if="searchable"
          v-model="searchDraft"
          type="search"
          class="w-full sm:w-56"
          :placeholder="searchPlaceholder"
          leading-icon="search"
          autocomplete="off"
          size="sm"
          :ui="{ base: 'min-h-11 sm:min-h-0 sm:h-8 transition-[width] duration-200 focus-within:w-72' }"
          aria-label="Filter rows"
          data-inp-target="data-table-search"
          @keydown.enter="commitSearch()"
          @keydown.escape="onSearchEscape"
        >
          <template #trailing>
            <UiIcon
              v-if="isDebouncing"
              name="loading"
              class="size-3.5 animate-spin text-dimmed"
              aria-hidden="true"
            />
            <UiButton
              v-else-if="searchDraft !== ''"
              purpose="quiet"
              icon="close"
              size="xs"
              class="min-h-11 min-w-11 rounded-lg sm:min-h-0 sm:min-w-0"
              :aria-label="text.clearSearch"
              @click="commitSearch('')"
            />
          </template>
        </UInput>
      </div>
    </div>

    <slot name="notices" />

    <!-- Failed with no rows in hand: the classified failure, never the empty
         copy and never the wire message. -->
    <div v-if="view._tag === 'error'" class="rounded-xl border border-dashed border-default bg-[var(--ui-bg-elevated)]/5">
      <slot name="error" :error="view.error">
        <UiWidgetState :state="view" @retry="emit('retry')" />
      </slot>
    </div>

    <!-- Filtered empty: a filter or search hides every row. One quiet line
         outside the table names that and offers one action, so it never reads
         as "no data" (data UI lab 4A). -->
    <div
      v-else-if="filteredEmpty"
      role="status"
      data-testid="table-empty-state"
      class="grid justify-items-start gap-2 rounded-lg border border-dashed border-default px-4 py-3.5"
    >
      <slot name="empty">
        <p class="text-sm font-medium text-highlighted text-balance">
          {{ searchDraft
            ? fill(text.filteredSearch, { items: itemLabel, q: searchDraft })
            : fill(text.filteredFilters, { items: itemLabel }) }}
        </p>
        <slot name="empty-actions">
          <UiButton v-if="canClearFilters" size="sm" purpose="secondary" @click="clearFilters()">
            {{ text.clearFilters }}
          </UiButton>
          <UiButton v-else-if="searchDraft" size="sm" purpose="secondary" @click="commitSearch('')">
            {{ text.clearSearch }}
          </UiButton>
        </slot>
      </slot>
    </div>

    <!-- Empty: only a read that answered with no rows, and no filter, reaches this branch. -->
    <div v-else-if="view._tag === 'empty'" role="status" data-testid="table-empty-state" class="rounded-xl border border-dashed border-default bg-[var(--ui-bg-elevated)]/5 py-16">
      <slot name="empty">
        <div class="text-center max-w-sm mx-auto px-4">
          <UiIcon :name="emptyIcon" class="size-7 text-dimmed mb-3 inline-block" aria-hidden="true" />
          <h3 class="text-sm font-semibold text-default mb-1">
            {{ emptyTitle }}
          </h3>
          <p v-if="emptyDescription" class="text-sm text-muted">
            {{ emptyDescription }}
          </p>
          <slot name="empty-actions" />
        </div>
      </slot>
    </div>

    <!-- Body: defaults to the table; pass #body to render an alternate view
         (e.g. a card grid) while keeping the search / empty / pagination chrome. -->
    <template v-else-if="showTable">
      <slot v-if="refreshError" name="refresh-error" :error="refreshError">
        <UiRefreshNotice :error="refreshError" @retry="emit('retry')" />
      </slot>
      <div class="relative transition-opacity duration-150" :class="refreshing && 'opacity-60'" :aria-busy="refreshing || undefined">
        <UiRefreshHairline v-if="refreshing" />
        <slot name="body" :rows="rows" :pending="pending">
          <UiTable
            v-model:sorting="sorting"
            v-model:selected="rowSelection"
            :data="rows"
            :columns="columns"
            :page-size="pageSize"
            :row-hover="rowHover"
            :row-clickable="rowClickable"
            :manual-pagination="manualPagination"
            :manual-sorting="manualSorting"
            :enable-sorting="manualSorting"
            :total="total"
            :row-id="rowId"
            :label="label ?? itemLabel"
            :loading="view._tag === 'loading'"
            :controlled-selection="rowSelectionEnabled"
            :size="tableSize"
            :initial-expanded-row-id="initialExpandedRowId"
            bordered
            disable-pagination
            @sort-column="(c: string) => emit('sortColumn', c)"
            @row-click="(r: T) => emit('rowClick', r)"
          >
            <template v-if="$slots['expanded-component']" #expanded-component="{ row }">
              <slot name="expanded-component" :row="row" />
            </template>
            <template v-if="$slots.actions" #actions="{ row }">
              <slot name="actions" :row="row" />
            </template>
          </UiTable>
        </slot>
      </div>
    </template>

    <!-- Load more (accumulating): replaces the numbered pager. -->
    <div v-if="showLoadMore" data-testid="load-more" class="flex flex-col items-center gap-3 pt-2">
      <p class="text-sm text-muted tabular-nums">
        Showing <span class="font-medium text-default">{{ formatCount(loaded) }}</span>
        <template v-if="total > loaded">
          of <span class="font-medium text-default">{{ formatCount(total) }}</span>
        </template>
        {{ itemLabel }}
      </p>
      <UiButton v-if="hasMore" purpose="secondary" size="sm" :loading="loadingMore" @click="emit('loadMore')">
        Load more
      </UiButton>
    </div>

    <!-- Pagination (sibling: applies to the table and any #body view). The
         pager names the visible range unless the caller fills its caption. -->
    <UiTablePagination
      v-else-if="showPagination"
      v-model:page="page"
      :page-size="pageSize"
      :total="total"
    >
      <template v-if="$slots['pagination-leading']" #default>
        <slot name="pagination-leading" />
      </template>
    </UiTablePagination>

    <slot name="footer" />
  </div>
</template>
