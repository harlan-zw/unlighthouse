// Human TTY formatters for `unlighthouse query sql` (mode: 'query' | 'schema').
// Agent / non-TTY mode bypasses these and emits machine-readable NDJSON.

export interface SqlQueryOutputLike {
  mode: 'query'
  columns: Array<{ name: string, type: string }>
  rows: Array<Record<string, unknown>>
  meta: {
    rowCount: number
    truncated: boolean
    queryMs: number
    engine: string
  }
}

export interface SqlSchemaOutputLike {
  mode: 'schema'
  engine: string
  tables: Array<{
    name: string
    grain: string
    rowCount: number | null
    columns: Array<{
      name: string
      type: string
      nullable: boolean
      primaryKey: boolean
    }>
  }>
  notes: string[]
}

export function formatSqlCell(value: unknown): string {
  if (value === null || value === undefined)
    return 'NULL'
  if (typeof value === 'string')
    return value.replace(/\r?\n/g, ' ')
  if (typeof value === 'object')
    return JSON.stringify(value)
  return String(value)
}

export function formatSqlQueryTable(output: SqlQueryOutputLike): string {
  const footerParts = [
    `${output.meta.rowCount} ${output.meta.rowCount === 1
      ? 'row'
      : 'rows'}`,
    ...(output.meta.truncated
      ? ['truncated']
      : []),
    `${output.meta.queryMs}ms`,
    `engine=${output.meta.engine}`,
  ]
  const footer = footerParts.join(' | ')

  if (output.rows.length === 0)
    return `No rows returned.\n${footer}\n`

  const cols = output.columns.length > 0
    ? output.columns.map(c => c.name)
    : Object.keys(output.rows[0]!)
  const formattedRows = output.rows.map(row => cols.map(col => formatSqlCell(row[col])))
  const widths = cols.map((col, idx) =>
    Math.max(col.length, ...formattedRows.map(r => r[idx]!.length)),
  )

  const border = `+${widths.map(w => '-'.repeat(w + 2)).join('+')}+`
  const renderRow = (cells: string[]) =>
    `| ${cells.map((cell, idx) => cell.padEnd(widths[idx]!)).join(' | ')} |`

  const lines = [
    border,
    renderRow(cols),
    border,
    ...formattedRows.map(renderRow),
    border,
    footer,
  ]
  return `${lines.join('\n')}\n`
}

export function formatSqlSchemaText(output: SqlSchemaOutputLike): string {
  const lines: string[] = [`Tables (${output.tables.length}) [engine=${output.engine}]`]
  for (const table of output.tables) {
    const countLabel = table.rowCount === null
      ? 'unknown rows'
      : `${table.rowCount} ${table.rowCount === 1
        ? 'row'
        : 'rows'}`
    lines.push(`\n${table.name}  (${countLabel})`)
    lines.push(`  grain: ${table.grain}`)
    for (const col of table.columns) {
      const flags = [
        ...(col.primaryKey
          ? ['PK']
          : []),
        ...(col.nullable
          ? []
          : ['NOT NULL']),
      ].join(' ')
      lines.push(`  ${col.name.padEnd(24)} ${col.type.padEnd(10)}${flags
        ? ` ${flags}`
        : ''}`)
    }
  }
  if (output.notes.length > 0) {
    lines.push('\nNotes')
    for (const note of output.notes)
      lines.push(`  - ${note}`)
  }
  return `${lines.join('\n')}\n`
}

export function formatQuerySqlHuman(result: unknown): string | null {
  if (!result || typeof result !== 'object' || !('mode' in result))
    return null
  const typed = result as SqlQueryOutputLike | SqlSchemaOutputLike
  if (typed.mode === 'query')
    return formatSqlQueryTable(typed)
  if (typed.mode === 'schema')
    return formatSqlSchemaText(typed)
  return null
}
