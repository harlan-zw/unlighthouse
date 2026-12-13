import type { ExportColumn } from '../utils/export-download'

/** The part of a TanStack row an export reads. */
export interface ExportableRow {
  getValue: <TValue>(columnId: string) => TValue
}

/** The part of a TanStack table an export reads. */
export interface ExportableTable<R extends ExportableRow> {
  getPrePaginatedRowModel: () => { rows: R[] }
  getVisibleLeafColumns: () => ReadonlyArray<{
    id: string
    accessorFn?: unknown
    columnDef: { header?: unknown }
  }>
}

/**
 * Every row of a client-side table after its filters and sort, before paging,
 * with one export column per visible data column. A display column with no
 * accessor, such as row actions, is left out. A column whose header is not a
 * plain string exports under its column id.
 *
 * Pagination is the only thing an export skips: a user who exports page 1 of 4
 * expects the whole table.
 */
export function uiTableExport<R extends ExportableRow>(table: ExportableTable<R>): { rows: R[], columns: ExportColumn<R>[] } {
  const columns = table.getVisibleLeafColumns()
    .filter(column => column.accessorFn !== undefined)
    .map((column): ExportColumn<R> => ({
      key: column.id,
      header: typeof column.columnDef.header === 'string' && column.columnDef.header !== ''
        ? column.columnDef.header
        : column.id,
      value: row => row.getValue(column.id),
    }))
  return { rows: table.getPrePaginatedRowModel().rows, columns }
}
