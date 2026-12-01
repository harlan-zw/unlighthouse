import { ArrowDownIcon, ArrowUpDownIcon, ArrowUpIcon, ChevronLeftIcon, ChevronRightIcon, ChevronsLeftIcon, ChevronsRightIcon } from 'lucide-react'
import { useMemo, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Button } from '@/components/ui/button.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table.tsx'
import { cn } from '@/lib/utils.ts'
import { formatCount } from '../format.ts'
import { EmptyState, Spinner } from './controls.tsx'

export type SortOrder = 'asc' | 'desc'

export interface SortState {
  key: string
  order: SortOrder
}

export interface Column<T> {
  key: string
  header: ReactNode
  title?: string
  render: (row: T) => ReactNode
  sortValue?: (row: T) => string | number | null
  sortable?: boolean
  defaultOrder?: SortOrder
  align?: 'left' | 'right' | 'center'
  className?: string
  hideBelow?: 'sm' | 'md'
}

export interface Pagination {
  offset: number
  limit: number
  total: number
  onChange: (offset: number) => void
}

interface DataTableProps<T> {
  columns: Column<T>[]
  rows: T[] | undefined
  rowKey: (row: T) => string
  caption: string
  loading?: boolean
  empty?: ReactNode
  sort?: SortState | null
  onSortChange?: (sort: SortState) => void
  defaultSort?: SortState
  onRowActivate?: (row: T) => void
  pagination?: Pagination
}

const ALIGN = { left: 'text-left', right: 'text-right', center: 'text-center' } as const
const HIDE = { sm: 'max-sm:hidden', md: 'max-md:hidden' } as const

function compare(a: string | number | null, b: string | number | null): number {
  if (a === b)
    return 0
  if (a === null)
    return 1
  if (b === null)
    return -1
  if (typeof a === 'number' && typeof b === 'number')
    return a - b
  return String(a).localeCompare(String(b), 'en', { numeric: true })
}

function cellClass<T>(column: Column<T>): string {
  return cn(ALIGN[column.align ?? 'left'], column.hideBelow && HIDE[column.hideBelow], column.className)
}

export function DataTable<T>(props: DataTableProps<T>) {
  const { columns, rows, rowKey, caption, loading, empty, onRowActivate, pagination } = props
  const [localSort, setLocalSort] = useState<SortState | null>(props.defaultSort ?? null)
  const controlled = props.onSortChange !== undefined
  const sort = controlled ? props.sort ?? null : localSort
  const bodyRef = useRef<HTMLTableSectionElement>(null)

  const sorted = useMemo(() => {
    if (!rows || controlled || !sort)
      return rows
    const column = columns.find(c => c.key === sort.key)
    if (!column?.sortValue)
      return rows
    const getter = column.sortValue
    return [...rows].sort((a, b) => {
      const va = getter(a)
      const vb = getter(b)
      if (va === null || vb === null)
        return compare(va, vb)
      return sort.order === 'asc' ? compare(va, vb) : compare(vb, va)
    })
  }, [rows, columns, sort, controlled])

  const toggleSort = (column: Column<T>) => {
    const next: SortState = sort?.key === column.key
      ? { key: column.key, order: sort.order === 'asc' ? 'desc' : 'asc' }
      : { key: column.key, order: column.defaultOrder ?? 'asc' }
    if (controlled)
      props.onSortChange?.(next)
    else
      setLocalSort(next)
  }

  const onRowKeyDown = (event: KeyboardEvent<HTMLTableRowElement>, row: T) => {
    const current = event.currentTarget
    const all = Array.from(bodyRef.current?.querySelectorAll<HTMLTableRowElement>('tr[data-row]') ?? [])
    const index = all.indexOf(current)
    let target: HTMLTableRowElement | undefined
    if (event.key === 'ArrowDown' || event.key === 'j')
      target = all[index + 1]
    else if (event.key === 'ArrowUp' || event.key === 'k')
      target = all[index - 1]
    else if (event.key === 'Home')
      target = all[0]
    else if (event.key === 'End')
      target = all[all.length - 1]
    else if ((event.key === 'Enter' || event.key === ' ') && event.target === current && onRowActivate) {
      event.preventDefault()
      onRowActivate(row)
      return
    }
    if (target) {
      event.preventDefault()
      target.focus()
    }
  }

  const showEmpty = !loading && sorted && sorted.length === 0
  const showLoading = loading && (!sorted || sorted.length === 0)

  return (
    <div className="min-w-0">
      <Table aria-busy={loading ? true : undefined} aria-rowcount={pagination ? pagination.total : undefined} className={cn(loading && sorted && sorted.length > 0 && 'opacity-60 transition-opacity')}>
        <caption className="sr-only">{caption}</caption>
        <TableHeader>
          <TableRow className="hover:bg-transparent">
            {columns.map((column) => {
              const sortable = column.sortable ?? Boolean(column.sortValue)
              const active = sort?.key === column.key
              const Icon = !active ? ArrowUpDownIcon : sort.order === 'asc' ? ArrowUpIcon : ArrowDownIcon
              return (
                <TableHead
                  key={column.key}
                  scope="col"
                  className={cn('h-9 px-3 text-xs font-medium text-muted-foreground first:pl-4 last:pr-4 md:first:pl-6 md:last:pr-6', cellClass(column))}
                  aria-sort={active ? (sort.order === 'asc' ? 'ascending' : 'descending') : undefined}
                  title={column.title}
                >
                  {sortable
                    ? (
                        <button type="button" className={cn('inline-flex items-center gap-1 rounded-sm outline-none hover:text-foreground focus-visible:ring-2 focus-visible:ring-ring', active && 'text-foreground')} onClick={() => toggleSort(column)}>
                          {column.header}
                          <Icon className={cn('size-3', !active && 'opacity-40')} aria-hidden="true" />
                        </button>
                      )
                    : column.header}
                </TableHead>
              )
            })}
          </TableRow>
        </TableHeader>
        <TableBody ref={bodyRef}>
          {sorted?.map(row => (
            <TableRow
              key={rowKey(row)}
              data-row=""
              tabIndex={0}
              className={cn('h-11 outline-none focus-visible:bg-muted/60', onRowActivate && 'cursor-pointer')}
              onClick={(event) => {
                if (!onRowActivate)
                  return
                if ((event.target as HTMLElement).closest('a, button, input, select, textarea'))
                  return
                onRowActivate(row)
              }}
              onKeyDown={event => onRowKeyDown(event, row)}
            >
              {columns.map(column => (
                <TableCell key={column.key} className={cn('px-3 first:pl-4 last:pr-4 md:first:pl-6 md:last:pr-6', cellClass(column))}>
                  {column.render(row)}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
      {showLoading && (
        <div className="flex items-center justify-center gap-2 py-10 text-sm text-muted-foreground">
          <Spinner />
          <span>Loading…</span>
        </div>
      )}
      {showEmpty && (empty ?? <EmptyState title="Nothing here" compact />)}
      {pagination && pagination.total > 0 && <PaginationBar {...pagination} />}
    </div>
  )
}

export function PaginationBar({ offset, limit, total, onChange }: Pagination) {
  const page = Math.floor(offset / limit) + 1
  const pages = Math.max(1, Math.ceil(total / limit))
  const from = total === 0 ? 0 : offset + 1
  const to = Math.min(total, offset + limit)
  return (
    <nav className="flex flex-wrap items-center justify-between gap-3 border-t px-4 py-3 text-sm text-muted-foreground md:px-6" aria-label="Pagination">
      <span className="tabular-nums">{`${formatCount(from)}–${formatCount(to)} of ${formatCount(total)}`}</span>
      <span className="flex items-center gap-1">
        <Button variant="ghost" size="icon-sm" disabled={page <= 1} onClick={() => onChange(0)} aria-label="First page"><ChevronsLeftIcon /></Button>
        <Button variant="ghost" size="sm" disabled={page <= 1} onClick={() => onChange(Math.max(0, offset - limit))}><ChevronLeftIcon data-icon="inline-start" />Previous</Button>
        <span className="px-2 tabular-nums">{`${page} / ${pages}`}</span>
        <Button variant="ghost" size="sm" disabled={page >= pages} onClick={() => onChange(offset + limit)}>Next<ChevronRightIcon data-icon="inline-end" /></Button>
        <Button variant="ghost" size="icon-sm" disabled={page >= pages} onClick={() => onChange((pages - 1) * limit)} aria-label="Last page"><ChevronsRightIcon /></Button>
      </span>
    </nav>
  )
}
