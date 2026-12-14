import type { Cell, ColumnDef, Row, RowSelectionState } from '@tanstack/table-core'
import {
  columnFilteringFeature,
  columnOrderingFeature,
  columnVisibilityFeature,
  createExpandedRowModel,
  createFilteredRowModel,
  createPaginatedRowModel,
  createSortedRowModel,
  rowExpandingFeature,
  rowPaginationFeature,
  rowSelectionFeature,
  rowSortingFeature,
  sortFn_alphanumeric,
  sortFn_datetime,
  sortFn_text,
  tableFeatures,
} from '@tanstack/table-core'

export type UiTableSize = 'xs' | 'sm' | 'md'
export type UiTableAlign = 'left' | 'center' | 'right'

export const uiTableCellSizeClass: Record<UiTableSize, string> = {
  xs: 'h-11 py-1 sm:h-8',
  sm: 'h-11 py-1 sm:h-10',
  md: 'h-11 py-2 sm:h-10',
}

export const uiTableSkeletonSizeClass: Record<UiTableSize, string> = {
  xs: 'h-4',
  sm: 'h-4',
  md: 'h-6',
}

export type UiTableVisibleFrom = 'sm' | 'md' | 'lg' | 'xl' | '2xl'

export interface UiTableCellProps {
  align?: UiTableAlign
  numeric?: boolean
  visibleFrom?: UiTableVisibleFrom
}

export interface UiTableColumnMeta extends UiTableCellProps {
  noPadding?: boolean
  stableData?: boolean
  tooltip?: string
  headClass?: string
  cellClass?: string
  rowHeader?: boolean
  ui?: { td?: { base?: string } }
}

export const uiTableFeatures = tableFeatures({
  columnFilteringFeature,
  filteredRowModel: createFilteredRowModel(),
  columnOrderingFeature,
  columnVisibilityFeature,
  rowExpandingFeature,
  expandedRowModel: createExpandedRowModel(),
  rowPaginationFeature,
  paginatedRowModel: createPaginatedRowModel(),
  rowSelectionFeature,
  rowSortingFeature,
  sortedRowModel: createSortedRowModel(),
  // Auto sorting picks one of these names for a string or Date column. Left
  // unregistered, it falls back to a plain `<` compare, so "Page2" sorts
  // before "page1" and "page10" before "page2".
  sortFns: {
    alphanumeric: sortFn_alphanumeric,
    datetime: sortFn_datetime,
    text: sortFn_text,
  },
})

export type UiTableFeatures = typeof uiTableFeatures
export type UiTableColumn<T extends object> = ColumnDef<UiTableFeatures, T, unknown> & UiTableColumnMeta
export type UiTableRowId<T> = string | ((row: T) => string)

/**
 * A row's id: the `rowId` key or function, else the row's own `id`. A row with
 * no usable id falls back to its index. Without that fallback every such row
 * shared the id "", so selection, expansion and keys collided across rows. The
 * fallback is prefixed: a bare index collided with a real id such as "1".
 */
export function resolveUiTableRowId<T extends object>(row: T, index: number, rowId?: UiTableRowId<T>): string {
  const record = row as Record<string, unknown>
  const id = rowId === undefined
    ? record.id
    : typeof rowId === 'function'
      ? rowId(row)
      : record[rowId]
  if (typeof id === 'string' && id !== '')
    return id
  if (typeof id === 'number')
    return String(id)
  return `__index:${index}`
}

export const uiTableVisibleFromClass: Record<UiTableVisibleFrom, string> = {
  'sm': 'hidden sm:table-cell',
  'md': 'hidden md:table-cell',
  'lg': 'hidden lg:table-cell',
  'xl': 'hidden xl:table-cell',
  '2xl': 'hidden 2xl:table-cell',
}

/**
 * `UiTable`'s props. They live in this module, not the SFC, so a consumer that
 * wraps the table can name them in its own `defineProps`. The Vue SFC compiler
 * resolves a type from a package `.ts` file; it cannot resolve one from a
 * package `.vue` file.
 */
export interface UiTableProps<T extends object> {
  data: T[]
  columns: UiTableColumn<T>[]
  selected?: RowSelectionState
  controlledSelection?: boolean
  rowHover?: boolean
  rowClickable?: boolean
  enableSorting?: boolean
  /** Caller owns sort state; UiTable emits @sortColumn and bypasses client-side sorting. */
  manualSorting?: boolean
  /**
   * Rows per page. Unset, a table pages at 25 once it reaches 50 rows and
   * shows every row below that. A server-paged table defaults to 25.
   */
  pageSize?: number
  ignoreHeader?: boolean
  size?: UiTableSize
  loading?: boolean
  loadingRows?: number
  rowId?: UiTableRowId<T>
  manualPagination?: boolean
  disablePagination?: boolean
  total?: number
  /** Accessible name for the table. Rendered as a visually-hidden <caption>. */
  label: string
  /** Draw the canonical rounded table surface. */
  bordered?: boolean
  /** Pagination density. Compact renders previous, page position, and next only. */
  paginationPreset?: 'default' | 'compact'
  /** Fill the caller's available height and keep pagination pinned to the bottom. */
  fill?: boolean
  /** Extra classes applied per data row — e.g. a selection highlight. */
  rowClass?: (row: T) => string
  /** Row id presented as the active item in a click-through table. */
  activeRowId?: string
  /** Row id to open when the table first receives deep-linked evidence. */
  initialExpandedRowId?: string
  /** Caller owns expansion. Pass null to collapse all rows and handle row clicks. */
  expandedRowId?: string | null
  /**
   * Show Export CSV and Export JSON, saving to this file name without the
   * extension. The export holds every filtered and sorted row, not one page.
   * Ignored with `manualPagination`: mount `UiTableExport` with every row.
   */
  exportFilename?: string
}

/** What a `#<column id>-cell` slot receives: the TanStack row and cell, and the cell's value. */
export interface UiTableCellSlotProps<T extends object> {
  row: Row<UiTableFeatures, T>
  cell: Cell<UiTableFeatures, T, unknown>
  value: unknown
}

/**
 * `UiTable`'s slots. A `#<column id>-cell` slot draws that column's cells and
 * wins over the column's `cell` renderer. A column with no slot keeps its
 * renderer. `#empty` replaces the zero-rows line.
 */
export type UiTableSlots<T extends object> = {
  [K in `${string}-cell`]?: (props: UiTableCellSlotProps<T>) => unknown
} & {
  'empty'?: () => unknown
  'expanded-component'?: (props: { row: T }) => unknown
  'actions'?: (props: { row: T }) => unknown
  'tfoot'?: () => unknown
}

/** The slot name that draws one column's cells. */
export function uiTableCellSlotName(columnId: string): `${string}-cell` {
  return `${columnId}-cell`
}

/**
 * Rows per page once a client-side table pages. DESIGN.md: 50 rows and more
 * paginate, 25 to a page. A shorter table shows every row with no pager.
 */
export const UI_TABLE_PAGE_SIZE = 25
export const UI_TABLE_PAGINATE_FROM = 50

/**
 * The page size a table uses: the caller's own size, else 25 once the table
 * reaches 50 rows, else every row. A server-paged table always gets 25.
 */
export function resolveUiTablePageSize(pageSize: number | undefined, rowCount: number, serverPaged: boolean): number {
  if (pageSize !== undefined)
    return pageSize
  if (serverPaged || rowCount >= UI_TABLE_PAGINATE_FROM)
    return UI_TABLE_PAGE_SIZE
  return Math.max(rowCount, 1)
}

/** The rows one page shows, as COPY.md's pager range: `26–50 of 340`. */
export function uiTablePageRange(page: number, pageSize: number, total: number): { start: number, end: number, total: number } {
  if (total <= 0)
    return { start: 0, end: 0, total: 0 }
  const start = Math.min((Math.max(page, 1) - 1) * pageSize + 1, total)
  return {
    start,
    end: Math.min(start + pageSize - 1, total),
    total,
  }
}

/**
 * A pager button target. `sm:` is a viewport width and says nothing about the
 * pointer: a touch tablet is wide and still needs the 44px target, so the
 * size drops only for a precise pointer.
 */
export const uiTablePagerTargetClass = 'min-h-11 min-w-11 justify-center [@media(pointer:fine)]:min-h-8 [@media(pointer:fine)]:min-w-8'

const UI_TABLE_FRAME_SELECTOR = '[data-ui="UiTable"], [data-ui="UiTableShell"]'

/**
 * After the user changes page, the new rows start at the top of the table,
 * but the pager sits below them. Bring the table top into view and move focus
 * to the table, so the next Tab and the screen reader start on the new rows.
 * The frame is the last table before the pager, found from the pager upward.
 */
export function returnToTableTop(pager: Element): void {
  let frame: HTMLElement | undefined
  for (let scope = pager.parentElement; scope && !frame; scope = scope.parentElement) {
    const before = [
      ...scope.querySelectorAll<HTMLElement>(UI_TABLE_FRAME_SELECTOR),
    ]
      .filter(candidate => candidate.compareDocumentPosition(pager) & Node.DOCUMENT_POSITION_FOLLOWING)
    frame = before.at(-1)
  }
  if (!frame)
    return
  // Focus first: a focus call during a smooth scroll cancels the scroll.
  frame.focus({ preventScroll: true })
  // A table whose top is already on screen stays still. `scroll-margin-top`
  // holds the sticky page header height, the line the top must sit below.
  const stickyLine = Number.parseFloat(getComputedStyle(frame).scrollMarginTop) || 0
  if (frame.getBoundingClientRect().top >= stickyLine)
    return
  const reduceMotion = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true
  frame.scrollIntoView({
    block: 'start',
    behavior: reduceMotion ? 'auto' : 'smooth',
  })
}
