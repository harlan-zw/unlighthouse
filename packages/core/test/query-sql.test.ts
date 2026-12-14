import type { HandlerCtx } from '../src/api/handlers'
import { DatabaseSync } from 'node:sqlite'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { createHandlers } from '../src/api/handlers'
import { createLibsqlSqlExecutor, createSqliteSqlExecutor, createStorage, prepareReadOnlySql, sanitizeSqlErrorMessage } from '../src/storage'
import { INIT_SQL_STATEMENTS } from '../src/storage/drizzle'
import { memoryStorage } from '../src/storage/memory'

const querySql = createHandlers()['query.sql']

function makeCtx(storage: HandlerCtx['storage']): HandlerCtx {
  return {
    core: {} as HandlerCtx['core'],
    auditor: {} as HandlerCtx['auditor'],
    storage,
    config: { site: 'https://example.com' } as HandlerCtx['config'],
    version: 'test',
  }
}

describe('read-only SQL guardrails (prepareReadOnlySql)', () => {
  it('accepts valid SELECT and WITH queries and strips a single trailing semicolon', () => {
    expect(prepareReadOnlySql('SELECT 1')).toBe('SELECT 1')
    expect(prepareReadOnlySql('  SELECT * FROM scan_routes;  ')).toBe('SELECT * FROM scan_routes')
    expect(prepareReadOnlySql('SELECT 1 FROM scans; -- trailing comment')).toBe('SELECT 1 FROM scans -- trailing comment')
    expect(prepareReadOnlySql('WITH r AS (SELECT * FROM scan_routes) SELECT * FROM r')).toBe(
      'WITH r AS (SELECT * FROM scan_routes) SELECT * FROM r',
    )
  })

  it('allows blocked keywords inside string literals, quoted identifiers, and replace() function calls', () => {
    expect(prepareReadOnlySql(`SELECT 'DROP TABLE scans; DELETE FROM sites' AS msg`)).toContain('DROP TABLE')
    expect(prepareReadOnlySql(`SELECT 1 AS "delete", 2 AS \`drop\`, 3 AS [update]`)).toContain('"delete"')
    expect(prepareReadOnlySql(`SELECT 1 FROM scan_routes WHERE path LIKE '%insert%'`)).toContain('%insert%')
    expect(prepareReadOnlySql(`SELECT replace(path, '/', '') AS slug FROM scan_routes`)).toContain('replace(')
  })

  it.each([
    ['empty query', '   '],
    ['multi-statement', 'SELECT 1; SELECT 2'],
    ['DDL drop', 'DROP TABLE scans'],
    ['DML delete', 'DELETE FROM scan_routes'],
    ['DML insert', 'INSERT INTO sites VALUES ("1","a","https://a.com",null,"2026-01-01")'],
    ['DML update', 'UPDATE scans SET status = "complete"'],
    ['DML replace', 'REPLACE INTO sites VALUES ("1","a","https://a.com",null,"2026-01-01")'],
    ['PRAGMA', 'PRAGMA table_info(scans)'],
    ['ATTACH', 'ATTACH DATABASE ":memory:" AS other'],
    ['CTE write', 'WITH x AS (SELECT 1) INSERT INTO sites VALUES ("1","a","b",null,"c")'],
    ['escape string bypass', String.raw`SELECT E'\\'; DROP TABLE scans; --`],
    ['SQLite backslash-quote smuggle', String.raw`SELECT E'\'; DROP TABLE scans; --'`],
    ['dollar quote bypass', `SELECT $$ok$$; DROP TABLE scans`],
    ['dollar quote smuggle', `SELECT $tag$; DROP TABLE scans; $tag$`],
    ['nested block comment bypass', `SELECT /* /* */ */ 1; DROP TABLE scans`],
    ['SQLite non-nesting block comment smuggle', `SELECT /* /* */ ; DROP TABLE scans /* */`],
    ['CR-only line comment bypass', `SELECT 1 -- comment\r; DROP TABLE scans`],
    ['CR quote-smuggling bypass', `SELECT 1 -- comment\r'\n; DROP TABLE scans; --'`],
    ['unterminated block comment', `SELECT /* never closed`],
    ['unterminated string literal', `SELECT 'never closed`],
    ['unterminated double-quoted identifier', `SELECT "never closed`],
    ['unterminated backtick identifier', 'SELECT `never closed'],
    ['unterminated bracket identifier', 'SELECT [never closed'],
  ])('rejects %s', (_label, sql) => {
    expect(() => prepareReadOnlySql(sql)).toThrow()
  })

  it('rejects queries exceeding 16,384 characters', () => {
    const huge = `SELECT '${'a'.repeat(16_400)}'`
    expect(() => prepareReadOnlySql(huge)).toThrow(/maximum length/i)
  })

  it('sanitizes control characters and caps error messages', () => {
    const dirty = new Error(`bad\u0000query\n\t${'x'.repeat(500)}`)
    const clean = sanitizeSqlErrorMessage(dirty)
    // eslint-disable-next-line no-control-regex -- asserting control bytes are stripped
    expect(clean).not.toMatch(/[\u0000-\u001F\u007F]/)
    expect(clean.length).toBeLessThanOrEqual(400)
  })
})

describe('query.sql handler over node:sqlite', () => {
  let db: DatabaseSync
  let ctx: HandlerCtx

  beforeEach(() => {
    db = new DatabaseSync(':memory:')
    for (const stmt of INIT_SQL_STATEMENTS) {
      try {
        db.exec(stmt)
      }
      catch (err) {
        if (!/duplicate column name/i.test(String(err)))
          throw err
      }
    }

    db.exec(`
      INSERT INTO scans (scan_id, site, mode, device, status, started_at)
      VALUES ('scan-1', 'https://example.com', 'site', 'mobile', 'complete', '2026-12-14T00:00:00Z');

      INSERT INTO scan_routes (scan_id, url, device, path, score_performance, score_accessibility, lcp, cls, lighthouse_version, captured_at, lhr_blob_key)
      VALUES
        ('scan-1', 'https://example.com/', 'mobile', '/', 0.92, 1.0, 2100, 0.01, '13.7.0', '2026-12-14T00:00:01Z', 'k1'),
        ('scan-1', 'https://example.com/pricing', 'mobile', '/pricing', 0.65, 0.95, 3900, 0.12, '13.7.0', '2026-12-14T00:00:02Z', 'k2'),
        ('scan-1', 'https://example.com/docs', 'mobile', '/docs', 0.88, 0.98, 2400, 0.02, '13.7.0', '2026-12-14T00:00:03Z', 'k3');

      INSERT INTO scan_crux (scan_id, hostname, form_factor, series_json, fetched_at)
      VALUES ('scan-1', 'example.com', 'PHONE', '{"lcp":[{"value":2800,"time":1700000000000}]}', 1700000000);
    `)

    const base = memoryStorage()
    const storage = createStorage({
      rows: {
        sites: base.sites,
        scans: base.scans,
        routes: base.routes,
        reports: base.reports,
        comparisons: base.comparisons,
        packRuns: base.packRuns,
        sql: createSqliteSqlExecutor({ db: db as never }),
      },
      blobs: base.blobs,
    })
    ctx = makeCtx(storage)
  })

  afterEach(() => {
    db.close()
  })

  it('introspects schema across all Unlighthouse tables including scan_crux', async () => {
    const res = await querySql.run({ schema: true }, ctx)
    expect(res.mode).toBe('schema')
    if (res.mode !== 'schema')
      return
    const byName = new Map(res.tables.map(t => [t.name, t]))
    expect(byName.get('scan_routes')?.rowCount).toBe(3)
    expect(byName.get('scan_crux')?.rowCount).toBe(1)
    expect(byName.get('scan_crux')?.grain).toContain('CrUX')
    expect(byName.get('scan_routes')?.columns.some(c => c.name === 'lcp')).toBe(true)
    expect(res.notes.length).toBeGreaterThan(0)
  })

  it('executes cross-table JOIN queries with SQLite JSON functions and reports truncation', async () => {
    const res = await querySql.run({
      sql: `
        SELECT r.path, r.lcp, c.form_factor, json_extract(c.series_json, '$.lcp[0].value') AS field_lcp
        FROM scan_routes r
        JOIN scan_crux c ON c.scan_id = r.scan_id
        ORDER BY r.lcp DESC
      `,
      limit: 2,
    }, ctx)
    expect(res.mode).toBe('query')
    if (res.mode !== 'query')
      return
    expect(res.meta.rowCount).toBe(2)
    expect(res.meta.truncated).toBe(true)
    expect(res.meta.engine).toBe('sqlite')
    expect(res.rows[0]).toMatchObject({
      path: '/pricing',
      lcp: 3900,
      form_factor: 'PHONE',
      field_lcp: 2800,
    })
  })

  it('rejects mutually exclusive or missing inputs', async () => {
    await expect(querySql.run({}, ctx)).rejects.toThrow(/Provide a read-only/i)
    await expect(querySql.run({ schema: true, sql: 'SELECT 1' }, ctx)).rejects.toThrow(/not both/i)
  })

  it('returns NOT_SUPPORTED when storage has no SQL executor', async () => {
    const memCtx = makeCtx(memoryStorage())
    await expect(querySql.run({ schema: true }, memCtx)).rejects.toThrow(/SQLite or libSQL/i)
  })

  it('executes createLibsqlSqlExecutor queries inside a read-only transaction when supported', async () => {
    const calls: string[] = []
    const executor = createLibsqlSqlExecutor({
      execute: async () => {
        calls.push('direct')
        return { columns: [], rows: [] }
      },
      transaction: async (mode) => {
        calls.push(`tx:${mode}`)
        return {
          execute: async (sql) => {
            calls.push(`tx.execute:${sql.includes('SELECT 1')
              ? 'ok'
              : 'other'}`)
            return {
              columns: ['n'],
              rows: [
                [1],
              ],
            }
          },
          close: async () => {
            calls.push('tx.close')
          },
        }
      },
    })

    const res = await executor.query('SELECT 1 AS n', { limit: 10 })
    expect(res.rows).toEqual([
      { n: 1 },
    ])
    expect(calls).toEqual(['tx:read', 'tx.execute:ok', 'tx.close'])
  })
})
