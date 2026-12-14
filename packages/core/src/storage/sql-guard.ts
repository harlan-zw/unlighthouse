// Read-only SQL guardrails and schema metadata for `query.sql`.
// Ported from nuxtseo.com's single-pass SQL lexer (`search-sql-query.ts`) and
// extended for SQLite quoted identifiers (backticks and square brackets).

import type { SqlColumnInfo, SqlExecutor, SqlQueryResult, SqlTableInfo } from '@unlighthouse/contracts'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'

export const MAX_SQL_LENGTH = 16_384
export const DEFAULT_SQL_LIMIT = 100
export const MAX_SQL_LIMIT = 1000
export const MAX_SQL_ERROR_CHARS = 400

const DOLLAR_TAG_RE = /^\$(?:[A-Z_\u0080-\uFFFF][\w\u0080-\uFFFF]*)?\$/i
const IDENT_START_RE = /^[A-Z_\u0080-\uFFFF]/i
const IDENT_CONT_RE = /^[\w$\u0080-\uFFFF]/
const ALLOWED_START_RE = /^\s*(?:SELECT|WITH)\b/i
const DISALLOWED_STATEMENT_KEYWORDS = /\b(?:INSERT|UPDATE|DELETE|DROP|CREATE|ALTER|ATTACH|DETACH|COPY|EXPORT|IMPORT|INSTALL|LOAD|PRAGMA|TRUNCATE|MERGE|GRANT|REVOKE|VACUUM|REINDEX|ANALYZE|CHECKPOINT|CALL|EXECUTE|BEGIN|COMMIT|ROLLBACK|SAVEPOINT|RELEASE)\b|\bREPLACE\s+INTO\b/i
// eslint-disable-next-line no-control-regex -- intentionally stripping NUL and ASCII control bytes
const CONTROL_CHARS_RE = /[\u0000-\u001F\u007F]+/g

export const UNLIGHTHOUSE_TABLE_GRAIN: Record<string, string> = {
  sites: 'One row per persisted site origin.',
  scans: 'One row per scan run, including summary JSON and CI metadata.',
  scan_routes: 'One row per (scan_id, url, device) with category scores (0..1) and lab metrics (lcp, cls, inp, fcp, ttfb, tbt, si).',
  pack_runs: 'One row per (scan_id, pack_name, pack_version) with cached Check report JSON (queryable via json_extract / json_each).',
  comparisons: 'One row per scan comparison summary (improved, regressed, unchanged, new_urls, removed_urls).',
  comparison_diffs: 'One row per changed (comparison_id, url, device) with metric_diffs JSON and severity.',
  assertions: 'One row per evaluated CI assertion against a scan.',
  scan_crux: 'One row per (scan_id, form_factor) storing 25-week Chrome UX Report (CrUX) field history JSON in series_json.',
}

export const UNLIGHTHOUSE_SQL_NOTES: readonly string[] = [
  'Category scores in scan_routes (score_performance, score_accessibility, score_seo, score_best_practices, score_agentic_browsing) use 0..1 floats (0.95 = 95).',
  'LCP, FCP, TTFB, TBT, SI, and INP in scan_routes are in milliseconds; CLS is unitless.',
  'Use SQLite JSON functions (json_extract, json_each) to query scans.summary, pack_runs.report, comparison_diffs.metric_diffs, and scan_crux.series_json.',
  'Read-only SELECT and WITH queries only. Multiple statements and write/DDL/PRAGMA statements are rejected.',
]

type MaskedSqlResult
  = | { _tag: 'Ok', masked: string }
    | { _tag: 'InvalidInput', message: string }

/**
 * Single-pass SQL lexer that masks comments, string literals (standard `'...'`,
 * `E'...'`/`e'...'` escape strings, and `$tag$...$tag$` dollar quotes), and
 * quoted identifiers (`"..."`, `` `...` ``, `[...]`) while preserving exact
 * character offsets and line endings. Fails closed on unterminated constructs.
 */
function scanAndMaskSqlForGuard(sql: string): MaskedSqlResult {
  const masked = sql.split('')
  const blank = (from: number, to: number): void => {
    for (let index = from; index < to && index < masked.length; index++) {
      if (masked[index] !== '\n' && masked[index] !== '\r')
        masked[index] = ' '
    }
  }

  let i = 0
  while (i < sql.length) {
    const c = sql[i]!

    // Line comment: ends at LF (\n) or CR (\r).
    if (c === '-' && sql[i + 1] === '-') {
      let j = i + 2
      while (j < sql.length && sql[j] !== '\n' && sql[j] !== '\r')
        j++
      blank(i, j)
      i = j
      continue
    }

    // Nested block comment: /* /* */ */
    if (c === '/' && sql[i + 1] === '*') {
      let depth = 1
      let j = i + 2
      while (j < sql.length && depth > 0) {
        if (sql[j] === '/' && sql[j + 1] === '*') {
          depth++
          j += 2
        }
        else if (sql[j] === '*' && sql[j + 1] === '/') {
          depth--
          j += 2
        }
        else {
          j++
        }
      }
      if (depth > 0)
        return { _tag: 'InvalidInput', message: 'Unterminated block comment in SQL query.' }
      blank(i, j)
      i = j
      continue
    }

    // Escape string literal: E'...' / e'...'
    if ((c === 'E' || c === 'e') && sql[i + 1] === '\'') {
      let j = i + 2
      let closed = false
      while (j < sql.length) {
        if (sql[j] === '\\') {
          j += 2
          continue
        }
        if (sql[j] === '\'') {
          if (sql[j + 1] === '\'') {
            j += 2
            continue
          }
          closed = true
          j++
          break
        }
        j++
      }
      if (!closed)
        return { _tag: 'InvalidInput', message: 'Unterminated escape string literal in SQL query.' }
      blank(i, j)
      i = j
      continue
    }

    // Standard single-quoted string literal: '...' (handles '' escapes).
    if (c === '\'') {
      let j = i + 1
      let closed = false
      while (j < sql.length) {
        if (sql[j] === '\'') {
          if (sql[j + 1] === '\'') {
            j += 2
            continue
          }
          closed = true
          j++
          break
        }
        j++
      }
      if (!closed)
        return { _tag: 'InvalidInput', message: 'Unterminated string literal in SQL query.' }
      blank(i, j)
      i = j
      continue
    }

    // Double-quoted identifier: "..." (handles "" escapes).
    if (c === '"') {
      let j = i + 1
      let closed = false
      while (j < sql.length) {
        if (sql[j] === '"') {
          if (sql[j + 1] === '"') {
            j += 2
            continue
          }
          closed = true
          j++
          break
        }
        j++
      }
      if (!closed)
        return { _tag: 'InvalidInput', message: 'Unterminated double-quoted identifier in SQL query.' }
      blank(i, j)
      i = j
      continue
    }

    // SQLite backtick-quoted identifier: `...` (handles `` escapes).
    if (c === '`') {
      let j = i + 1
      let closed = false
      while (j < sql.length) {
        if (sql[j] === '`') {
          if (sql[j + 1] === '`') {
            j += 2
            continue
          }
          closed = true
          j++
          break
        }
        j++
      }
      if (!closed)
        return { _tag: 'InvalidInput', message: 'Unterminated backtick-quoted identifier in SQL query.' }
      blank(i, j)
      i = j
      continue
    }

    // SQLite bracket-quoted identifier: [...]
    if (c === '[') {
      const close = sql.indexOf(']', i + 1)
      if (close === -1)
        return { _tag: 'InvalidInput', message: 'Unterminated bracket-quoted identifier in SQL query.' }
      blank(i, close + 1)
      i = close + 1
      continue
    }

    // Dollar-quoted string literal: $$...$$ or $tag$...$tag$.
    if (c === '$') {
      const tagMatch = DOLLAR_TAG_RE.exec(sql.slice(i))
      if (tagMatch) {
        const tag = tagMatch[0]
        const close = sql.indexOf(tag, i + tag.length)
        if (close === -1)
          return { _tag: 'InvalidInput', message: 'Unterminated dollar-quoted string literal in SQL query.' }
        const end = close + tag.length
        blank(i, end)
        i = end
        continue
      }
      i++
      continue
    }

    // Consume full unquoted identifiers so `tableE'...'` or `foo$bar$` never misparses.
    if (IDENT_START_RE.test(c)) {
      let j = i + 1
      while (j < sql.length && IDENT_CONT_RE.test(sql[j]!))
        j++
      i = j
      continue
    }

    i++
  }

  return {
    _tag: 'Ok',
    masked: masked.join(''),
  }
}

/** Validate and normalize a read-only SQL query, stripping a single trailing semicolon. */
export function prepareReadOnlySql(rawSql: string): string {
  const trimmed = rawSql.trim()
  if (!trimmed) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: 'SQL query cannot be empty.',
    })
  }
  if (trimmed.length > MAX_SQL_LENGTH) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: `SQL query exceeds maximum length of ${MAX_SQL_LENGTH} characters.`,
    })
  }

  const scan = scanAndMaskSqlForGuard(trimmed)
  if (scan._tag === 'InvalidInput') {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: scan.message,
    })
  }

  // Allow at most one trailing semicolon (ignoring trailing comments/whitespace).
  let normalizedSql = trimmed
  let maskedWithoutTrailing = scan.masked
  const trailingSemi = /;\s*$/.exec(scan.masked)
  if (trailingSemi) {
    const semiOffset = trailingSemi.index
    normalizedSql = `${trimmed.slice(0, semiOffset)}${trimmed.slice(semiOffset + 1)}`.trim()
    maskedWithoutTrailing = `${scan.masked.slice(0, semiOffset)} ${scan.masked.slice(semiOffset + 1)}`
  }

  if (maskedWithoutTrailing.includes(';')) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: 'Multiple SQL statements are not allowed. Submit a single SELECT or WITH query.',
    })
  }

  if (!ALLOWED_START_RE.test(maskedWithoutTrailing)) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: 'Only read-only SELECT and WITH queries are allowed.',
    })
  }

  const blocked = DISALLOWED_STATEMENT_KEYWORDS.exec(maskedWithoutTrailing)
  if (blocked) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: `Disallowed SQL keyword "${blocked[0].toUpperCase()}". Only read-only SELECT and WITH queries are allowed.`,
    })
  }

  return normalizedSql
}

/** Sanitize engine error messages (strip NUL/control bytes, single line, capped length). */
export function sanitizeSqlErrorMessage(err: unknown): string {
  const raw = err instanceof Error
    ? err.message
    : String(err)
  const cleaned = raw.replace(CONTROL_CHARS_RE, ' ').replace(/\s+/g, ' ').trim()
  if (!cleaned)
    return 'SQL query execution failed.'
  return cleaned.length > MAX_SQL_ERROR_CHARS
    ? `${cleaned.slice(0, MAX_SQL_ERROR_CHARS - 1)}…`
    : cleaned
}

function inferColumnType(rows: Record<string, unknown>[], name: string): string {
  for (const row of rows) {
    const v = row[name]
    if (v === null || v === undefined)
      continue
    if (typeof v === 'number') {
      return Number.isInteger(v)
        ? 'INTEGER'
        : 'REAL'
    }
    if (typeof v === 'boolean')
      return 'BOOLEAN'
    if (typeof v === 'bigint')
      return 'INTEGER'
    if (v instanceof Uint8Array)
      return 'BLOB'
    return 'TEXT'
  }
  return 'UNKNOWN'
}

function normaliseCell(value: unknown): unknown {
  if (typeof value === 'bigint')
    return Number(value)
  if (value instanceof Uint8Array)
    return `<blob:${value.byteLength}B>`
  return value
}

export interface NodeSqliteLike {
  prepare: (sql: string) => {
    iterate: () => IterableIterator<Record<string, unknown>>
    all: () => Record<string, unknown>[]
    columns?: () => Array<{ name: string, type?: string | null }>
  }
  exec: (sql: string) => void
  close: () => void
}

/**
 * Create a read-only SQL executor over a `node:sqlite` `DatabaseSync` handle
 * or on-disk SQLite path. Opens a dedicated read-only connection when given a
 * file path, or temporarily sets `PRAGMA query_only = ON` on an existing
 * in-memory database handle.
 */
export function createSqliteSqlExecutor(opts: {
  openReadOnly?: () => NodeSqliteLike
  db?: NodeSqliteLike
}): SqlExecutor {
  const withDb = <T>(fn: (db: NodeSqliteLike) => T): T => {
    if (opts.openReadOnly) {
      const ro = opts.openReadOnly()
      try {
        return fn(ro)
      }
      finally {
        ro.close()
      }
    }
    if (!opts.db)
      throw new Error('SQLite executor requires either openReadOnly or db.')
    opts.db.exec('PRAGMA query_only = ON;')
    try {
      return fn(opts.db)
    }
    finally {
      opts.db.exec('PRAGMA query_only = OFF;')
    }
  }

  return {
    engine: 'sqlite',
    async query(sql: string, { limit }): Promise<SqlQueryResult> {
      const started = performance.now()
      return withDb((db) => {
        const stmt = db.prepare(sql)
        const declaredCols = typeof stmt.columns === 'function'
          ? stmt.columns().map(c => ({ name: c.name, type: c.type || 'UNKNOWN' }))
          : null

        const rows: Record<string, unknown>[] = []
        let truncated = false
        for (const rawRow of stmt.iterate()) {
          if (rows.length >= limit) {
            truncated = true
            break
          }
          const clean: Record<string, unknown> = {}
          for (const [k, v] of Object.entries(rawRow))
            clean[k] = normaliseCell(v)
          rows.push(clean)
        }

        const columns: SqlColumnInfo[] = declaredCols && declaredCols.length > 0
          ? declaredCols.map(c => ({
              name: c.name,
              type: c.type !== 'UNKNOWN'
                ? c.type
                : inferColumnType(rows, c.name),
            }))
          : rows.length > 0
            ? Object.keys(rows[0]!).map(name => ({
                name,
                type: inferColumnType(rows, name),
              }))
            : []

        return {
          columns,
          rows,
          rowCount: rows.length,
          truncated,
          queryMs: Math.round((performance.now() - started) * 100) / 100,
          engine: 'sqlite',
        }
      })
    },
    async schema(): Promise<SqlTableInfo[]> {
      return withDb((db) => {
        const tableRows = db.prepare(
          `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
        ).all()

        const tables: SqlTableInfo[] = []
        for (const row of tableRows) {
          const name = String(row.name)
          const safeName = name.replaceAll('"', '""')
          const colRows = db.prepare(`PRAGMA table_info("${safeName}")`).all()
          let rowCount: number | null = null
          try {
            const countRow = db.prepare(`SELECT COUNT(*) AS count FROM "${safeName}"`).all()[0]
            rowCount = countRow
              ? Number(countRow.count)
              : 0
          }
          catch {
            rowCount = null
          }
          tables.push({
            name,
            grain: UNLIGHTHOUSE_TABLE_GRAIN[name] ?? `SQLite table "${name}".`,
            rowCount,
            columns: colRows.map(col => ({
              name: String(col.name),
              type: String(col.type || 'ANY'),
              nullable: Number(col.notnull) === 0,
              primaryKey: Number(col.pk) > 0,
            })),
          })
        }
        return tables
      })
    },
  }
}

export interface LibsqlLikeClient {
  execute: (sql: string) => Promise<{
    columns: string[]
    columnTypes?: string[]
    rows: Array<Record<string, unknown> | unknown[]>
  }>
}

/** Create a read-only SQL executor over a `@libsql/client` instance. */
export function createLibsqlSqlExecutor(client: LibsqlLikeClient): SqlExecutor {
  return {
    engine: 'libsql',
    async query(sql: string, { limit }): Promise<SqlQueryResult> {
      const started = performance.now()
      const wrapped = `SELECT * FROM (${sql}\n) LIMIT ${limit + 1}`
      const res = await client.execute(wrapped)
      const colNames = res.columns ?? []
      const colTypes = res.columnTypes ?? []
      const rawRows = res.rows ?? []
      const truncated = rawRows.length > limit
      const slice = truncated
        ? rawRows.slice(0, limit)
        : rawRows
      const rows: Record<string, unknown>[] = slice.map((raw) => {
        const obj: Record<string, unknown> = {}
        if (Array.isArray(raw)) {
          colNames.forEach((name, idx) => {
            obj[name] = normaliseCell(raw[idx])
          })
        }
        else {
          for (const name of colNames)
            obj[name] = normaliseCell(raw[name])
        }
        return obj
      })
      const columns: SqlColumnInfo[] = colNames.map((name, idx) => ({
        name,
        type: colTypes[idx] || inferColumnType(rows, name),
      }))
      return {
        columns,
        rows,
        rowCount: rows.length,
        truncated,
        queryMs: Math.round((performance.now() - started) * 100) / 100,
        engine: 'libsql',
      }
    },
    async schema(): Promise<SqlTableInfo[]> {
      const tableRes = await client.execute(
        `SELECT name FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' ORDER BY name`,
      )
      const tables: SqlTableInfo[] = []
      for (const row of tableRes.rows) {
        const name = String(Array.isArray(row)
          ? row[0]
          : row.name)
        const safeName = name.replaceAll('"', '""')
        const infoRes = await client.execute(`PRAGMA table_info("${safeName}")`)
        let rowCount: number | null = null
        try {
          const countRes = await client.execute(`SELECT COUNT(*) AS count FROM "${safeName}"`)
          const first = countRes.rows[0]
          rowCount = first
            ? Number(Array.isArray(first)
                ? first[0]
                : first.count)
            : 0
        }
        catch {
          rowCount = null
        }
        tables.push({
          name,
          grain: UNLIGHTHOUSE_TABLE_GRAIN[name] ?? `SQLite table "${name}".`,
          rowCount,
          columns: infoRes.rows.map((col) => {
            const rec = Array.isArray(col)
              ? {
                  name: col[1],
                  type: col[2],
                  notnull: col[3],
                  pk: col[5],
                }
              : col
            return {
              name: String(rec.name),
              type: String(rec.type || 'ANY'),
              nullable: Number(rec.notnull) === 0,
              primaryKey: Number(rec.pk) > 0,
            }
          }),
        })
      }
      return tables
    },
  }
}
