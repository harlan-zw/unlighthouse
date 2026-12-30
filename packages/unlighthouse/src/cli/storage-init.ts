import type { Logger } from '@unlighthouse/contracts'
import type { UnhealableSchema } from '@unlighthouse/core/storage/drizzle'
import type { Driver } from 'unstorage'
import { existsSync, renameSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { createLibsqlSqlExecutor, createSqliteSqlExecutor, createStorage } from '@unlighthouse/core/storage'
import { drizzleStorage, INIT_SQL_STATEMENTS, upgradeSqliteSchema } from '@unlighthouse/core/storage/drizzle'
import { unstorageBlobs } from '@unlighthouse/core/storage/unstorage-blobs'
import fsDriver from 'unstorage/drivers/fs'
import { downloadDependencies } from '../runtime-download'
import { createLibsqlDriver } from './libsql'
import { createNativeSqliteDriver } from './sqlite'

export interface InitStorageOptions {
  /**
   * Default base directory used when no DB URL is configured and as the
   * blob root. Persisted scans live under `<outputPath>/db.sqlite` +
   * `<outputPath>/blobs/...` for the local CLI.
   */
  outputPath: string
  /**
   * Override for the storage URL. When omitted, reads `UNLIGHTHOUSE_DB_URL`
   * from env, then falls back to `file:<outputPath>/db.sqlite`.
   *
   * Supported schemes:
   *   - `file:/abs/path/to.sqlite`  — node:sqlite (default for CLI)
   *   - `libsql://host[?authToken=...]` — remote libSQL / Turso
   *   - `libsql+http://host` / `libsql+https://host` — explicit HTTP transport
   *   - bare absolute or relative path — same as `file:` (convenience)
   *
   * Additional schemes (postgres://, mysql://) throw a clear "not yet
   * supported" error.
   */
  dbUrl?: string
  /** Host environment translated by this creation-layer adapter. */
  env?: NodeJS.ProcessEnv
  logger?: Logger
}

type ParsedDbUrl
  = | { scheme: 'file', path: string }
    | { scheme: 'libsql', url: string, authToken?: string }

function taggedLogger(logger: Logger | undefined, tag: string): Logger | undefined {
  return logger?.withTag(tag)
}

function errorMessage(error: unknown): string {
  return error instanceof Error
    ? error.message
    : String(error)
}

// Tiny parser instead of `new URL()` because file:/abs/path doesn't
// round-trip cleanly through URL (it normalises double slashes, host vs
// path edge cases differ across runtimes). For just the schemes we
// support today, a manual prefix check is clearer.
function parseDbUrl(raw: string, env: NodeJS.ProcessEnv): ParsedDbUrl {
  if (raw.startsWith('file:')) {
    return {
      scheme: 'file',
      path: raw.slice('file:'.length),
    }
  }

  if (raw.startsWith('libsql:') || raw.startsWith('libsql+http:') || raw.startsWith('libsql+https:')) {
    // Auth token can travel as ?authToken=... in the URL OR via the
    // dedicated env var. URL parser handles either query-string layout.
    // Fall back: bare libsql:// without a query string is fine for
    // local-file libsql or unauthenticated dev instances.
    let authToken: string | undefined
    let url = raw.replace(/^libsql\+(https?):/, '$1:')
    try {
      const u = new URL(url)
      authToken = u.searchParams.get('authToken') ?? undefined
      u.searchParams.delete('authToken')
      url = u.toString()
    }
    catch (_err) {
      // Malformed URL — let the libsql client surface the real error
      // when it tries to connect.
    }
    return {
      scheme: 'libsql',
      url,
      authToken: authToken ?? env.UNLIGHTHOUSE_DB_AUTH_TOKEN,
    }
  }

  if (raw.startsWith('postgres:') || raw.startsWith('postgresql:') || raw.startsWith('mysql:')) {
    throw new Error(
      `UNLIGHTHOUSE_DB_URL scheme not yet supported in this build: ${raw.split(':')[0]}:. `
      + `Only file: and libsql: URLs work today.`,
    )
  }

  // Bare path → treat as file URL. Lets users set UNLIGHTHOUSE_DB_URL=/var/lib/u/db.sqlite
  // without ceremony.
  if (raw.startsWith('/') || raw.startsWith('./') || /^[a-z]:[\\/]/i.test(raw))
    return { scheme: 'file', path: raw }

  throw new Error(`UNLIGHTHOUSE_DB_URL is not a recognised URL or path: ${raw}`)
}

// Build the unstorage Driver instance for blob storage based on env. The
// row store and the blob store can be picked independently — most hosted
// users want SQLite-on-Turso for rows and S3/R2 for the LHR + screenshot
// blobs (they're MBs each and don't belong in the DB).
//
// Driver dispatch:
//   - fs (default): local files under <outputPath>/blobs
//   - s3:           any S3-compatible (AWS, Cloudflare R2, MinIO,
//                   Backblaze B2). Endpoint + creds via env.
//   - memory:       in-process only; tests + ephemeral CI use.
async function buildBlobDriver(
  outputPath: string,
  logger: InitStorageOptions['logger'],
  env: NodeJS.ProcessEnv,
  explicitDbFilePath?: string,
): Promise<Driver> {
  const driverName = (env.UNLIGHTHOUSE_BLOBS_DRIVER ?? 'fs').toLowerCase()

  if (driverName === 'fs') {
    const defaultBase = join(outputPath, 'blobs')
    const siblingBase = explicitDbFilePath
      ? join(dirname(explicitDbFilePath), 'blobs')
      : undefined
    const base = env.UNLIGHTHOUSE_BLOBS_BASE
      ?? (!existsSync(defaultBase) && siblingBase && existsSync(siblingBase)
        ? siblingBase
        : defaultBase)
    logger?.debug?.(`[blobs] fs driver: base=${base}`)
    return fsDriver({ base })
  }

  if (driverName === 'memory') {
    const { default: memoryDriver } = await import('unstorage/drivers/memory')
    logger?.debug?.(`[blobs] memory driver`)
    return memoryDriver()
  }

  if (driverName === 's3') {
    // Required: bucket. Everything else is optional/inferred — region
    // defaults to the SDK default, endpoint stays empty for real AWS,
    // creds fall through to the SDK's standard chain (env, ~/.aws,
    // instance profile) when explicit ones aren't set.
    const bucket = env.UNLIGHTHOUSE_BLOBS_S3_BUCKET
    if (!bucket) {
      throw new Error(
        'UNLIGHTHOUSE_BLOBS_DRIVER=s3 requires UNLIGHTHOUSE_BLOBS_S3_BUCKET. '
        + 'Optionally set UNLIGHTHOUSE_BLOBS_S3_REGION, _ENDPOINT (R2/MinIO), '
        + '_ACCESS_KEY_ID, _SECRET_ACCESS_KEY, _PREFIX.',
      )
    }
    const resolve = await downloadDependencies(['unstorage', 'aws4fetch'], { logger, env })
    const { default: s3Driver } = await import(resolve('unstorage/drivers/s3')) as typeof import('unstorage/drivers/s3')
    const region = env.UNLIGHTHOUSE_BLOBS_S3_REGION ?? 'auto'
    // The unstorage S3 driver requires an explicit endpoint URL. For
    // real AWS we derive the standard regional endpoint when one wasn't
    // provided; R2 / MinIO / Backblaze users always set this explicitly.
    const endpoint = env.UNLIGHTHOUSE_BLOBS_S3_ENDPOINT
      ?? (region !== 'auto'
        ? `https://s3.${region}.amazonaws.com`
        : '')
    if (!endpoint) {
      throw new Error(
        'UNLIGHTHOUSE_BLOBS_DRIVER=s3 needs either an explicit endpoint '
        + '(UNLIGHTHOUSE_BLOBS_S3_ENDPOINT, e.g. https://<uid>.r2.cloudflarestorage.com) '
        + 'or a real AWS region via UNLIGHTHOUSE_BLOBS_S3_REGION.',
      )
    }
    const s3Opts: Parameters<typeof s3Driver>[0] = {
      accessKeyId: env.UNLIGHTHOUSE_BLOBS_S3_ACCESS_KEY_ID ?? '',
      secretAccessKey: env.UNLIGHTHOUSE_BLOBS_S3_SECRET_ACCESS_KEY ?? '',
      bucket,
      region,
      endpoint,
    }
    logger?.debug?.(`[blobs] s3 driver: bucket=${bucket} region=${region} endpoint=${endpoint}`)
    return s3Driver(s3Opts)
  }

  throw new Error(
    `UNLIGHTHOUSE_BLOBS_DRIVER='${driverName}' not supported. `
    + `Built-ins: fs (default), s3, memory.`,
  )
}

// libsql-backed storage. Returns the same shape as the node:sqlite
// path so callers don't branch on driver. Two notable differences:
//
//   1. The runtime upgrade (upgradeSqliteSchema) needs the
//      node:sqlite sync API for schema introspection (PRAGMA
//      table_info, prepared statements). We skip it for libsql and log
//      a warning — operators wiring Turso start with a fresh DB, so
//      INIT_SQL_STATEMENTS is enough. Schema bumps post-deploy need a
//      separate migration plan.
//
//   2. The returned `sqliteDb` is the libsql Client (not a better-
//      sqlite3 instance). Callers that poke `sqliteDb` directly will
//      need to branch; today nothing does.
async function initLibsqlStorage(
  parsed: Extract<ParsedDbUrl, { scheme: 'libsql' }>,
  outputPath: string,
  logger: InitStorageOptions['logger'],
  env: NodeJS.ProcessEnv,
) {
  // Dynamic imports so users on the file: path don't pay the load cost
  // for libsql, and so a missing peer dep surfaces with a useful error
  // rather than a top-level Cannot find module.
  const resolve = await downloadDependencies(['@libsql/client'], { logger, env })
  const { createClient } = await import(resolve('@libsql/client/web')) as typeof import('@libsql/client/web')

  logger?.debug?.(`Connecting to libsql: ${parsed.url}`)
  const client = createClient({
    url: parsed.url,
    authToken: parsed.authToken,
  })

  // Execute each INIT statement sequentially. `executeMultiple` would be
  // faster but most of these are CREATE IF NOT EXISTS, so failures from
  // duplicates need per-statement handling.
  for (const stmt of INIT_SQL_STATEMENTS) {
    try {
      await client.execute(stmt)
    }
    catch (err) {
      const msg = errorMessage(err)
      if (!/already exists|duplicate column name/i.test(msg))
        logOperationalWarn('storage.migration_statement_failed', err, { driver: 'libsql', statement: stmt }, logger)
    }
  }

  logger?.info?.('[storage] libsql: schema applied. Runtime migrations skipped; schema bumps require manual upgrade.')

  const drizzleDb = createLibsqlDriver(client)
  const drizzleAdapter = drizzleStorage({
    driver: drizzleDb,
    logger: taggedLogger(logger, 'storage/drizzle'),
  })

  const storage = createStorage({
    rows: {
      ...drizzleAdapter,
      sql: createLibsqlSqlExecutor(client),
      db: drizzleAdapter.db,
    },
    blobs: unstorageBlobs({ driver: await buildBlobDriver(outputPath, logger, env), ttlEnabled: false }),
  })

  // `sqliteDb` is the libsql Client for libsql-backed setups. Shape is
  // not interface-compatible with node:sqlite — flagged in the
  // returned tuple type so consumers know what they're getting.
  return {
    sqliteDb: client,
    drizzleDb,
    drizzleAdapter,
    storage,
  }
}

function databaseBlocked(path: string, cause: unknown): Error {
  return new Error(
    `Cannot open the scan history at ${path}: ${errorMessage(cause)}. The stored scans are unchanged. `
    + `Stop other Unlighthouse processes. Make sure that the file, and any -wal and -shm file beside it, is writable. `
    + `Make sure that the disk has free space. Then try again.`,
    { cause },
  )
}

type OpenedDatabase = { db: DatabaseSync } | { unhealable: UnhealableSchema }

function tryOpenLocalDatabase(path: string, logger: InitStorageOptions['logger']): OpenedDatabase {
  const existed = existsSync(path)
  let db: DatabaseSync | undefined
  try {
    db = new DatabaseSync(path, { timeout: 5000 })
    db.exec('PRAGMA journal_mode = WAL; PRAGMA synchronous = NORMAL; PRAGMA temp_store = MEMORY;')
  }
  catch (error) {
    db?.close()
    throw databaseBlocked(path, error)
  }

  const upgrade = upgradeSqliteSchema(db)
  if (upgrade._tag === 'current') {
    if (existed && upgrade.applied.length)
      logger?.info?.(`[storage] upgraded the scan history: ${upgrade.applied.join(', ')}`)
    return { db }
  }
  db.close()
  if (upgrade._tag === 'blocked')
    throw databaseBlocked(path, upgrade.cause)
  return { unhealable: upgrade.proof }
}

/**
 * Rename a database so that a new one can take its place. The caller has closed
 * its connection. The file holds stored scans, so nothing here deletes it.
 */
function setAsideDatabase(path: string, proof: UnhealableSchema): string {
  // SQLite removes the -wal file when the last connection closes. If it is still
  // there, another process has the database open and the rows are in two files.
  if (existsSync(`${path}-wal`))
    throw databaseBlocked(path, new Error(`${proof.message}, and another process has the file open`))
  const aside = `${path}.${new Date().toISOString().replace(/[:.]/g, '-')}.bak`
  renameSync(path, aside)
  return aside
}

function openLocalDatabase(path: string, logger: InitStorageOptions['logger']): DatabaseSync {
  const opened = tryOpenLocalDatabase(path, logger)
  if ('db' in opened)
    return opened.db

  const aside = setAsideDatabase(path, opened.unhealable)
  logger?.warn?.(
    `[storage] Cannot upgrade the scan history: ${opened.unhealable.message}. The old file is now ${aside}. Unlighthouse starts with an empty history.`,
  )
  const fresh = tryOpenLocalDatabase(path, logger)
  if ('db' in fresh)
    return fresh.db
  throw databaseBlocked(path, new Error(fresh.unhealable.message))
}

export async function initStorage({ outputPath, dbUrl, env = {}, logger }: InitStorageOptions) {
  const explicitDbUrl = dbUrl ?? env.UNLIGHTHOUSE_DB_URL
  const url = explicitDbUrl ?? `file:${join(outputPath, 'db.sqlite')}`
  const parsed = parseDbUrl(url, env)

  if (parsed.scheme === 'libsql')
    return initLibsqlStorage(parsed, outputPath, logger, env)

  // file: scheme (default) — node:sqlite, sync API, runtime migrations.
  logger?.debug?.(`Opening SQLite (file): ${parsed.path}`)

  const sqliteDb = openLocalDatabase(parsed.path, logger)
  const drizzleDb = createNativeSqliteDriver(sqliteDb)
  const drizzleAdapter = drizzleStorage({
    driver: drizzleDb,
    logger: taggedLogger(logger, 'storage/drizzle'),
  })

  const explicitDbFilePath = explicitDbUrl && parsed.scheme === 'file'
    ? parsed.path
    : undefined
  const sqlExecutor = createSqliteSqlExecutor({
    openReadOnly: parsed.path === ':memory:'
      ? undefined
      : () => new DatabaseSync(parsed.path, { readOnly: true, timeout: 5000 }) as never,
    db: parsed.path === ':memory:'
      ? sqliteDb as never
      : undefined,
  })
  const storage = createStorage({
    rows: { ...drizzleAdapter, sql: sqlExecutor, db: drizzleAdapter.db },
    blobs: unstorageBlobs({ driver: await buildBlobDriver(outputPath, logger, env, explicitDbFilePath), ttlEnabled: false }),
  })

  return {
    sqliteDb,
    drizzleDb,
    drizzleAdapter,
    storage,
  }
}
