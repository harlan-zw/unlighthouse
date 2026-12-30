// Every file in fixtures/old-databases holds the tables that one version of
// Unlighthouse created, with stored scans, and rows that a deleted scan left.

import type { SqliteMigrationDatabase } from '@unlighthouse/core/storage/drizzle'
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { INIT_SQL_STATEMENTS, upgradeSqliteSchema } from '@unlighthouse/core/storage/drizzle'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'

const fixtures = resolve(import.meta.dirname, 'fixtures/old-databases')
const versions = readdirSync(fixtures).map(file => file.replace(/\.sql$/, ''))
const TABLES = [
  'sites',
  'scans',
  'scan_routes',
  'pack_runs',
  'comparisons',
  'comparison_diffs',
  'assertions',
  'scan_crux',
]

let dir: string
const opened: DatabaseSync[] = []
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'unlighthouse-upgrade-'))
})
afterEach(() => {
  for (const db of opened.splice(0)) {
    if (db.isOpen)
      db.close()
  }
  rmSync(dir, { recursive: true, force: true })
})

function open(path: string): DatabaseSync {
  const db = new DatabaseSync(path, { timeout: 50, enableForeignKeyConstraints: false })
  // Skip fsync: the bytes in the files are the same without it.
  db.exec('PRAGMA synchronous = OFF')
  opened.push(db)
  return db
}

/** An old database file, in the journal mode that the CLI sets. */
function oldDatabase(version: string): string {
  const path = join(dir, 'db.sqlite')
  const db = open(path)
  db.exec('PRAGMA journal_mode = WAL')
  db.exec(readFileSync(join(fixtures, `${version}.sql`), 'utf8'))
  db.close()
  return path
}

type Rows = Record<string, Record<string, unknown>[]>

function rowsOf(db: DatabaseSync): Rows {
  return Object.fromEntries(TABLES.map((table) => {
    const exists = db.prepare('SELECT 1 FROM sqlite_master WHERE name = ?').get(table)
    return [
      table,
      exists
        ? db.prepare(`SELECT * FROM ${table} ORDER BY 1, 2`).all().map(row => ({ ...row }))
        : [],
    ]
  }))
}

function schemaOf(db: DatabaseSync): Record<string, string[]> {
  const objects = db.prepare(`SELECT name FROM sqlite_master WHERE name NOT LIKE 'sqlite_%' ORDER BY name`).all() as { name: string }[]
  return {
    objects: objects.map(object => object.name),
    ...Object.fromEntries(TABLES.map((table) => {
      const columns = db.prepare(`PRAGMA table_info(${table})`).all() as { name: string, pk: number }[]
      return [
        table,
        columns.map(column => `${column.name}:${column.pk}`).sort(),
      ]
    })),
  }
}

/** What an upgrade must keep: each old row whose parent exists, with each old value. */
function expectKept(before: Rows, after: Rows): void {
  const scans = new Set(before.scans!.map(scan => scan.scan_id))
  const known = (value: unknown) => value === null || scans.has(value)
  const comparisons = before.comparisons!.filter(row => known(row.base_scan_id) && known(row.current_scan_id))
  const kept: Rows = {
    sites: before.sites!,
    scans: before.scans!.map(scan => scan.site_id === 'deleted-site'
      ? { ...scan, site_id: null }
      : scan),
    scan_routes: before.scan_routes!.filter(row => known(row.scan_id)),
    pack_runs: before.pack_runs!.filter(row => known(row.scan_id)),
    comparisons,
    comparison_diffs: before.comparison_diffs!.filter(row => comparisons.some(comparison => comparison.id === row.comparison_id)),
    assertions: before.assertions!.filter(row => known(row.scan_id)),
    scan_crux: before.scan_crux!.filter(row => known(row.scan_id)),
  }
  for (const table of TABLES) {
    expect(after[table], table).toHaveLength(kept[table]!.length)
    expect(after[table], table).toEqual(kept[table]!.map(row => expect.objectContaining(row)))
  }
}

const fresh = open(':memory:')
upgradeSqliteSchema(fresh)
const currentSchema = schemaOf(fresh)

it('creates the current schema in an empty database', () => {
  expect(currentSchema.objects).toEqual(expect.arrayContaining([...TABLES, 'idx_scans_site_id', 'idx_scan_routes_scan_path_device']))
  expect(upgradeSqliteSchema(open(':memory:'))._tag).toBe('current')
})

describe.each(versions)('a database from %s', (version) => {
  it('gets the current schema and keeps every row of a stored scan', () => {
    const db = open(oldDatabase(version))
    const before = rowsOf(db)

    expect(upgradeSqliteSchema(db)._tag).toBe('current')

    expect(schemaOf(db)).toEqual(currentSchema)
    expectKept(before, rowsOf(db))
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
    expect(db.prepare('PRAGMA integrity_check').get()).toEqual({ integrity_check: 'ok' })
    // A second open has nothing to do, and deletes cascade from here on.
    expect(upgradeSqliteSchema(db)).toEqual({ _tag: 'current', applied: [] })
    db.exec(`DELETE FROM scans WHERE scan_id = 'kept-1'`)
    expect(rowsOf(db).scan_routes!.map(row => row.scan_id)).toEqual(['kept-2'])
  })

  it('reads a metric that the old version did not store as unknown', () => {
    const db = open(oldDatabase(version))
    const old = db.prepare('PRAGMA table_info(scan_routes)').all().map(column => column.name as string)
    upgradeSqliteSchema(db)
    const nullable = [
      'score_agentic_browsing',
      'auditor',
      'execution_layer',
      'timing_ms',
      'warnings_count',
      'has_runtime_error',
      'report_blob_key',
      'screenshot_blob_key',
    ]
    for (const row of rowsOf(db).scan_routes!) {
      for (const column of nullable.filter(column => !old.includes(column)))
        expect(row[column], column).toBeNull()
    }
  })

  it('survives a crash after any statement', () => {
    const path = oldDatabase(version)
    const db = open(path)
    const before = rowsOf(db)
    // The files on disk after each statement are what a killed process leaves.
    const crashes: string[] = []
    upgradeSqliteSchema({
      prepare: sql => db.prepare(sql) as ReturnType<SqliteMigrationDatabase['prepare']>,
      exec: (sql) => {
        db.exec(sql)
        const crash = join(dir, `crash-${crashes.length}`)
        mkdirSync(crash)
        for (const suffix of ['', '-wal']) {
          if (existsSync(`${path}${suffix}`))
            copyFileSync(`${path}${suffix}`, join(crash, `db.sqlite${suffix}`))
        }
        crashes.push(crash)
      },
    })
    expect(crashes.length).toBeGreaterThan(3)
    for (const crash of crashes) {
      const survivor = open(join(crash, 'db.sqlite'))
      expect(upgradeSqliteSchema(survivor)._tag).toBe('current')
      expect(schemaOf(survivor)).toEqual(currentSchema)
      expectKept(before, rowsOf(survivor))
      survivor.close()
    }
  })

  it('changes nothing while another process holds the write lock', () => {
    const path = oldDatabase(version)
    const db = open(path)
    const before = {
      rows: rowsOf(db),
      schema: schemaOf(db),
    }
    const other = open(path)
    other.exec('BEGIN IMMEDIATE')

    expect(upgradeSqliteSchema(db)).toMatchObject({
      _tag: 'blocked',
      cause: { message: 'database is locked' },
    })
    expect({
      rows: rowsOf(db),
      schema: schemaOf(db),
    }).toEqual(before)

    other.exec('ROLLBACK')
    expect(upgradeSqliteSchema(db)._tag).toBe('current')
    expectKept(before.rows, rowsOf(db))
  })
})

it('changes nothing when the disk is full', () => {
  const db = open(oldDatabase('2026-05-13'))
  const before = {
    rows: rowsOf(db),
    schema: schemaOf(db),
  }
  db.exec(`PRAGMA max_page_count = ${(db.prepare('PRAGMA page_count').get() as { page_count: number }).page_count}`)
  expect(upgradeSqliteSchema(db)).toMatchObject({
    _tag: 'blocked',
    cause: { message: 'database or disk is full' },
  })
  expect({
    rows: rowsOf(db),
    schema: schemaOf(db),
  }).toEqual(before)
})

it('keeps rows that never had a parent when there is no scan', () => {
  const db = open(':memory:')
  upgradeSqliteSchema(db)
  db.exec(`INSERT INTO assertions (type, value, passed, actual) VALUES ('min-score', 0.9, 1, 0.9); INSERT INTO comparisons (improved) VALUES (1)`)
  expect(upgradeSqliteSchema(db)).toEqual({ _tag: 'current', applied: [] })
  expect([rowsOf(db).assertions, rowsOf(db).comparisons].map(rows => rows!.length)).toEqual([1, 1])
})

it('removes the same rows with the D1 migration as with the local upgrade', () => {
  const migrations = resolve(import.meta.dirname, '../migrations/sqlite')
  const local = open(oldDatabase('1.0.0-beta.8'))
  const d1 = open(':memory:')
  d1.exec(readFileSync(join(fixtures, '1.0.0-beta.8.sql'), 'utf8'))

  upgradeSqliteSchema(local)
  for (const statement of readFileSync(join(migrations, '0007_storage_integrity.sql'), 'utf8').split('--> statement-breakpoint'))
    d1.exec(statement)

  expect(rowsOf(d1)).toEqual(rowsOf(local))
})

describe('proof that a schema cannot be upgraded', () => {
  it('comes from a schema that SQLite refuses to change', () => {
    const db = open(':memory:')
    db.exec('CREATE VIRTUAL TABLE scan_routes USING fts5(scan_id, url, device)')
    expect(upgradeSqliteSchema(db)).toMatchObject({
      _tag: 'unhealable',
      proof: {
        message: expect.any(String),
      },
    })
  })

  it.each([
    [
      'a driver error without an SQLite code',
      new Error('duplicate column name: x'),
    ],
    [
      'a read-only file',
      Object.assign(new Error('attempt to write a readonly database'), { errcode: 8 }),
    ],
    [
      'an extended I/O code',
      Object.assign(new Error('disk I/O error'), { errcode: 778 }),
    ],
  ])('never comes from %s', (_name, failure) => {
    const db = open(':memory:')
    expect(upgradeSqliteSchema({
      prepare: sql => db.prepare(sql) as ReturnType<SqliteMigrationDatabase['prepare']>,
      exec: (sql) => {
        if (sql.startsWith('CREATE INDEX'))
          throw failure
        db.exec(sql)
      },
    })).toEqual({ _tag: 'blocked', cause: failure })
    expect(schemaOf(db).objects).toEqual([])
  })

  it('never comes from a failed ROLLBACK, which SQLite reports as a schema error', () => {
    const db = open(':memory:')
    const failure = Object.assign(new Error('database or disk is full'), { errcode: 13 })
    expect(upgradeSqliteSchema({
      prepare: sql => db.prepare(sql) as ReturnType<SqliteMigrationDatabase['prepare']>,
      exec: (sql) => {
        if (sql.startsWith('CREATE INDEX')) {
          db.exec('ROLLBACK')
          throw failure
        }
        db.exec(sql)
      },
    })).toEqual({ _tag: 'blocked', cause: failure })
  })
})

it('adds a column whose only trace is an ALTER in INIT_SQL_STATEMENTS', () => {
  const db = open(':memory:')
  upgradeSqliteSchema(db)
  const added = INIT_SQL_STATEMENTS.flatMap(sql => /^ALTER TABLE `(\w+)` ADD COLUMN `(\w+)`/.exec(sql)?.slice(1).join('.') ?? [])
  db.exec('DROP INDEX idx_scans_site_id')
  for (const name of added)
    db.exec(`ALTER TABLE ${name.replace('.', ' DROP COLUMN ')}`)
  expect(upgradeSqliteSchema(db)).toEqual({
    _tag: 'current',
    applied: ['idx_scans_site_id', ...added].sort((a, b) => Number(!a.includes('.')) - Number(!b.includes('.'))),
  })
  expect(schemaOf(db)).toEqual(currentSchema)
})
