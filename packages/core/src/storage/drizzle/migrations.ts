// Runtime upgrade for a local SQLite database that an older version wrote.
//
// `INIT_SQL_STATEMENTS` is the only list of tables, indexes, and added columns.
// The upgrade compares the file with that list, so a new column needs one ALTER
// there and nothing here. `MIGRATIONS` holds what a list of names cannot say.
//
// The whole upgrade is one transaction. After a crash, a lock, or a full disk
// the file holds the old schema with every row, and the next open tries again.

import { INIT_SQL_STATEMENTS } from './init-sql'

export interface SqliteMigrationDatabase {
  exec: (sql: string) => unknown
  prepare: (sql: string) => {
    get: (...params: string[]) => unknown
    all: () => unknown[]
  }
}

/**
 * Run synchronous SQL work atomically, without a native package dependency.
 * It takes the write lock first. A deferred transaction that reads and then
 * writes fails at once when another process wrote in between.
 */
export function runSqliteTransaction<T>(db: Pick<SqliteMigrationDatabase, 'exec'>, operation: () => T): T {
  db.exec('BEGIN IMMEDIATE')
  try {
    const result = operation()
    db.exec('COMMIT')
    return result
  }
  catch (error) {
    try {
      db.exec('ROLLBACK')
    }
    catch {
      // SQLite rolls back by itself after a full disk or an I/O error, and then
      // refuses this ROLLBACK. The first error is the one that says why.
    }
    throw error
  }
}

function columnsOf(db: SqliteMigrationDatabase, table: string): string[] {
  const rows = db.prepare(`PRAGMA table_info(\`${table}\`)`).all() as Array<{ name: string }>
  return rows.map(row => row.name.toLowerCase())
}

type InitStatement
  = | { adds: 'object', name: string, sql: string }
    | { adds: 'column', table: string, column: string, sql: string }

function parseInitStatement(sql: string): InitStatement {
  const object = /^CREATE (?:TABLE|INDEX) IF NOT EXISTS `(\w+)`/.exec(sql)
  if (object)
    return { adds: 'object', name: object[1]!, sql }
  const column = /^ALTER TABLE `(\w+)` ADD COLUMN `(\w+)`/.exec(sql)
  if (column) {
    return {
      adds: 'column',
      table: column[1]!,
      column: column[2]!,
      sql,
    }
  }
  throw new Error(`The schema upgrade cannot check this statement in INIT_SQL_STATEMENTS: ${sql}`)
}

interface Migration {
  /** Stable name for logging. */
  id: string
  /** `schema` runs before the missing tables and columns are added, `data` after. */
  phase: 'schema' | 'data'
  /** True if the migration should run against this db. Read only. */
  needs: (db: SqliteMigrationDatabase) => boolean
  /** Apply the change. The caller owns the transaction. */
  apply: (db: SqliteMigrationDatabase) => void
}

// The rows that a deleted parent leaves behind on a connection that does not
// enforce foreign keys. `migrations/sqlite/0007_storage_integrity.sql` holds the
// same rules for D1. Comparisons come before their diffs. A row with no parent
// at all is valid, and `NULL NOT IN` an empty table is true, so test for NULL.
function orphan(column: string, parent: string, key: string) {
  return `(\`${column}\` IS NOT NULL AND \`${column}\` NOT IN (SELECT \`${key}\` FROM \`${parent}\`))`
}
const UNKNOWN_SITE = orphan('site_id', 'sites', 'id')
const DELETED_SCAN = orphan('scan_id', 'scans', 'scan_id')
const ORPHAN_ROWS: ReadonlyArray<readonly [table: string, condition: string]> = [
  ['comparisons', `${orphan('base_scan_id', 'scans', 'scan_id')} OR ${orphan('current_scan_id', 'scans', 'scan_id')}`],
  [
    'comparison_diffs',
    orphan('comparison_id', 'comparisons', 'id'),
  ],
  ['scan_routes', DELETED_SCAN],
  ['pack_runs', DELETED_SCAN],
  ['assertions', DELETED_SCAN],
  ['scan_crux', DELETED_SCAN],
]

const MIGRATIONS: Migration[] = [
  // D-029: the scan_routes key widens from (scan_id, url) to (scan_id, url,
  // device). SQLite cannot widen a key in place, so rebuild the table. The
  // column default gives each old row device='mobile'.
  {
    id: 'd029-scan-routes-device-column',
    phase: 'schema',
    needs: (db) => {
      const columns = columnsOf(db, 'scan_routes')
      return columns.length > 0 && !columns.includes('device')
    },
    apply: (db) => {
      db.exec('ALTER TABLE `scan_routes` RENAME TO `scan_routes_d029_old`')
      for (const statement of INIT_SQL_STATEMENTS.map(parseInitStatement)) {
        if (statement.adds === 'object' && statement.name === 'scan_routes')
          db.exec(statement.sql)
      }
      const added = columnsOf(db, 'scan_routes')
      const shared = columnsOf(db, 'scan_routes_d029_old').filter(column => added.includes(column)).join(', ')
      db.exec(`INSERT INTO \`scan_routes\` (${shared}) SELECT ${shared} FROM \`scan_routes_d029_old\``)
      db.exec('DROP TABLE `scan_routes_d029_old`')
    },
  },
  {
    id: 'orphan-rows',
    phase: 'data',
    needs: (db) => {
      const found = (table: string, condition: string) =>
        db.prepare(`SELECT 1 FROM \`${table}\` WHERE ${condition} LIMIT 1`).get() !== undefined
      return found('scans', UNKNOWN_SITE) || ORPHAN_ROWS.some(([table, condition]) => found(table, condition))
    },
    apply: (db) => {
      db.exec(`UPDATE \`scans\` SET \`site_id\` = NULL WHERE ${UNKNOWN_SITE}`)
      for (const [table, condition] of ORPHAN_ROWS)
        db.exec(`DELETE FROM \`${table}\` WHERE ${condition}`)
    },
  },
]

/** The names of the tables, indexes, and columns that the file does not have. */
function missingSchema(db: SqliteMigrationDatabase): string[] {
  const objects = new Set((db.prepare('SELECT name FROM sqlite_master').all() as Array<{ name: string }>).map(row => row.name))
  return INIT_SQL_STATEMENTS.map(parseInitStatement).flatMap((statement) => {
    if (statement.adds === 'object') {
      return objects.has(statement.name)
        ? []
        : [statement.name]
    }
    // A table that does not exist yet gets the column from its CREATE TABLE.
    return !objects.has(statement.table) || columnsOf(db, statement.table).includes(statement.column)
      ? []
      : [`${statement.table}.${statement.column}`]
  })
}

function applyUpgrade(db: SqliteMigrationDatabase): string[] {
  const applied: string[] = []
  const migrate = (phase: Migration['phase']) => {
    for (const migration of MIGRATIONS) {
      if (migration.phase !== phase || !migration.needs(db))
        continue
      migration.apply(db)
      applied.push(migration.id)
    }
  }

  migrate('schema')
  applied.push(...missingSchema(db))
  for (const statement of INIT_SQL_STATEMENTS.map(parseInitStatement)) {
    if (statement.adds === 'object' || !columnsOf(db, statement.table).includes(statement.column))
      db.exec(statement.sql)
  }
  migrate('data')
  return applied
}

declare const proven: unique symbol

/**
 * Proof that no retry can upgrade this file: SQLite refused a schema statement
 * because of what the file holds. Only `upgradeSqliteSchema` can make one, and
 * a host needs one before it may put the file aside.
 */
export interface UnhealableSchema {
  readonly message: string
  readonly [proven]: true
}

export type SchemaUpgrade
  /** The file has the current schema. `applied` names what changed. */
  = | { _tag: 'current', applied: string[] }
  /** The upgrade did not run. The file is as it was, and nothing shows that it is bad. */
    | { _tag: 'blocked', cause: unknown }
    | { _tag: 'unhealable', proof: UnhealableSchema }

const SQLITE_ERROR = 1

/**
 * SQLite reports a statement that does not fit the schema as SQLITE_ERROR. A
 * lock, a read-only file, a full disk, and an I/O error have their own codes.
 * An error with no code proves nothing.
 */
function isSchemaError(error: unknown): error is Error {
  return error instanceof Error
    && 'errcode' in error
    && typeof error.errcode === 'number'
    && (error.errcode & 0xFF) === SQLITE_ERROR
}

function upgrade(db: SqliteMigrationDatabase): SchemaUpgrade {
  try {
    if (missingSchema(db).length === 0 && !MIGRATIONS.some(migration => migration.needs(db)))
      return { _tag: 'current', applied: [] }
    // A table rebuild and a cleanup work on rows whose parent is missing.
    // SQLite ignores this PRAGMA inside a transaction.
    db.exec('PRAGMA foreign_keys = OFF')
  }
  catch (cause) {
    return { _tag: 'blocked', cause }
  }
  try {
    return {
      _tag: 'current',
      applied: runSqliteTransaction(db, () => applyUpgrade(db)),
    }
  }
  catch (cause) {
    return isSchemaError(cause)
      ? {
          _tag: 'unhealable',
          proof: { message: cause.message } as UnhealableSchema,
        }
      : { _tag: 'blocked', cause }
  }
}

/**
 * Bring a local SQLite database to the current schema and remove rows whose
 * parent is gone. A current file is only read, so this is safe on every open.
 *
 * Every delete in the repositories relies on cascades, so the connection always
 * leaves here with foreign keys on, whatever the driver starts with.
 */
export function upgradeSqliteSchema(db: SqliteMigrationDatabase): SchemaUpgrade {
  try {
    return upgrade(db)
  }
  finally {
    db.exec('PRAGMA foreign_keys = ON')
  }
}
