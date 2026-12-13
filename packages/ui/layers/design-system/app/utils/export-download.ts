/**
 * CSV and JSON exports for data lists and tables (ADR-0076).
 * VISION principle 7 (independence): every data list ships a way out. One
 * serialiser for every surface, so no page re-inlines its own `toCsv`.
 *
 * The serialisers are pure. Only `downloadCsv` and `downloadJson` touch the DOM.
 */

/** One exported column: the header a spreadsheet shows, and the cell value. */
export interface ExportColumn<T> {
  /** The JSON key. Falls back to `header`. */
  readonly key?: string
  readonly header: string
  readonly value: (row: T) => unknown
}

/**
 * A spreadsheet runs a cell that starts with one of these as a formula, so a
 * row value such as `=HYPERLINK(...)` from a crawled page would execute on open.
 * Tab and carriage return start a formula in some spreadsheets too (OWASP CSV
 * injection).
 */
const FORMULA_PREFIX = /^[=+\-@\t\r]/

function cellText(value: unknown): string {
  if (value === null || value === undefined)
    return ''
  if (value instanceof Date) {
    return Number.isNaN(value.getTime())
      ? ''
      : value.toISOString()
  }
  if (typeof value === 'object')
    return JSON.stringify(value)
  return String(value)
}

/**
 * One quoted CSV cell. A text cell that starts with a formula character gets a
 * leading apostrophe, so the spreadsheet shows it as text. A finite number
 * stays a number, so `-12` still sorts and sums as a number.
 */
export function csvCell(value: unknown): string {
  const text = cellText(value)
  const isNumber = typeof value === 'number' && Number.isFinite(value)
  const safe = !isNumber && FORMULA_PREFIX.test(text)
    ? `'${text}`
    : text
  return `"${safe.replace(/"/g, '""')}"`
}

/**
 * Serialise rows to CSV over the given ordered columns. The first line holds the
 * headers. Lines end with CRLF (RFC 4180). Pure.
 */
export function tableToCsv<T>(rows: readonly T[], columns: readonly ExportColumn<T>[]): string {
  const lines = [
    columns.map(column => csvCell(column.header)).join(','),
    ...rows.map(row => columns.map(column => csvCell(column.value(row))).join(',')),
  ]
  return `${lines.join('\r\n')}\r\n`
}

/** Serialise rows to records keyed by each column's key, else its header. Pure. */
export function tableToRecords<T>(rows: readonly T[], columns: readonly ExportColumn<T>[]): Record<string, unknown>[] {
  return rows.map(row => Object.fromEntries(columns.map(column => [
    column.key ?? column.header,
    column.value(row),
  ])))
}

/** Columns from row keys, for rows whose keys are already their headers. */
export function keyColumns<T>(keys: readonly (keyof T & string)[]): ExportColumn<T>[] {
  return keys.map(key => ({
    header: key,
    value: row => row[key],
  }))
}

/** Serialise rows to CSV over the given ordered keys. Pure. */
export function rowsToCsv<T>(rows: readonly T[], keys: readonly (keyof T & string)[]): string {
  return tableToCsv(rows, keyColumns(keys))
}

function triggerDownload(filename: string, content: string, mime: string): void {
  const blob = new Blob([content], { type: mime })
  const url = URL.createObjectURL(blob)
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

/**
 * Download CSV text. The byte order mark makes Excel read the file as UTF-8,
 * so a non-ASCII query or URL keeps its characters.
 */
export function downloadCsvText(filename: string, csv: string): void {
  triggerDownload(filename, `\uFEFF${csv}`, 'text/csv;charset=utf-8')
}

/** Serialise rows to CSV over the given ordered keys and download it. */
export function downloadCsv<T>(filename: string, rows: readonly T[], keys: readonly (keyof T & string)[]): void {
  downloadCsvText(filename, rowsToCsv(rows, keys))
}

/** Serialise any value to pretty JSON and download it. */
export function downloadJson(filename: string, data: unknown): void {
  triggerDownload(filename, JSON.stringify(data, null, 2), 'application/json')
}
