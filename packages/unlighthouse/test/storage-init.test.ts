import type { Logger } from '@unlighthouse/contracts'
import { chmodSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { testHandlerCtx, testScanId, testUrl } from '../../../test/helpers/contracts'
import { initStorage } from '../src/cli/storage-init'

it('preserves stored data when reopening the initialized local database', async () => {
  const outputPath = await mkdtemp(join(tmpdir(), 'unlighthouse-storage-'))
  try {
    const first = await initStorage({
      outputPath,
      env: { UNLIGHTHOUSE_BLOBS_DRIVER: 'memory' },
    })
    await first.storage.sites.create({
      id: 'site',
      name: 'Test',
      url: 'http://localhost',
      group: null,
      createdAt: new Date().toISOString(),
    })
    if (!('close' in first.sqliteDb))
      throw new Error('Expected local SQLite')
    first.sqliteDb.close()
    const second = await initStorage({
      outputPath,
      env: { UNLIGHTHOUSE_BLOBS_DRIVER: 'memory' },
    })
    try {
      expect(await second.storage.sites.get('site')).toMatchObject({ name: 'Test', url: 'http://localhost' })
    }
    finally {
      if ('close' in second.sqliteDb)
        second.sqliteDb.close()
    }
  }
  finally {
    await rm(outputPath, { recursive: true, force: true })
  }
})

it('resolves sibling blobs directory when an explicit file dbUrl has no local blobs folder', async () => {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-storage-sibling-'))
  try {
    const dbDir = join(root, 'shared')
    const clientDir = join(root, 'localhost', 'abcd')
    const shotKey = 'scans/scan-1/screenshots/hash-mobile.webp'
    const shotDir = join(dbDir, 'blobs', 'scans', 'scan-1', 'screenshots')
    await mkdir(shotDir, { recursive: true })
    await mkdir(clientDir, { recursive: true })
    const bytes = new Uint8Array([82, 73, 70, 70])
    await writeFile(join(shotDir, 'hash-mobile.webp'), bytes)

    const { storage, sqliteDb } = await initStorage({
      outputPath: clientDir,
      dbUrl: `file:${join(dbDir, 'db.sqlite')}`,
    })
    try {
      const actual = await storage.blobs.get(shotKey)
      expect(actual).not.toBeNull()
      expect(new Uint8Array(actual!)).toEqual(bytes)
    }
    finally {
      if ('close' in sqliteDb)
        sqliteDb.close()
    }
  }
  finally {
    await rm(root, { recursive: true, force: true })
  }
})

describe('the local scan history', () => {
  let outputPath: string
  let path: string
  const opened: DatabaseSync[] = []

  beforeEach(async () => {
    outputPath = await mkdtemp(join(tmpdir(), 'unlighthouse-history-'))
    path = join(outputPath, 'db.sqlite')
  })
  afterEach(async () => {
    for (const db of opened.splice(0)) {
      if (db.isOpen)
        db.close()
    }
    await rm(outputPath, { recursive: true, force: true })
  })

  async function open(logger?: Logger) {
    const { storage, sqliteDb } = await initStorage({
      outputPath,
      env: { UNLIGHTHOUSE_BLOBS_DRIVER: 'memory' },
      logger,
    })
    if (!(sqliteDb instanceof DatabaseSync))
      throw new TypeError('Expected local SQLite')
    opened.push(sqliteDb)
    return { storage, db: sqliteDb }
  }

  function openRaw(file = path) {
    const db = new DatabaseSync(file)
    opened.push(db)
    return db
  }

  /** The file that 1.0.0-beta.6 left: two stored scans, no `execution_layer`. */
  function writeOldDatabase() {
    const db = openRaw()
    db.exec('PRAGMA journal_mode = WAL; PRAGMA foreign_keys = OFF')
    db.exec(readFileSync(resolve(import.meta.dirname, '../../core/test/fixtures/old-databases/1.0.0-beta.6.sql'), 'utf8'))
    db.close()
  }

  const count = (db: DatabaseSync, table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n
  const scan = (scanId: string) => ({
    scanId: testScanId(scanId),
    siteId: null,
    site: testUrl('https://example.com'),
    mode: 'site' as const,
    device: 'mobile' as const,
    status: 'complete' as const,
    startedAt: '2026-01-01T00:00:00.000Z',
    completedAt: null,
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: null,
  })
  const route = (pathname: string) => ({
    url: testUrl(`https://example.com${pathname}`),
    path: pathname,
    routeName: null,
    scorePerformance: 1,
    scoreAccessibility: null,
    scoreSeo: null,
    scoreBestPractices: null,
    scoreAgenticBrowsing: null,
    lcp: null,
    cls: null,
    inp: null,
    fcp: null,
    ttfb: null,
    tbt: null,
    si: null,
    lighthouseVersion: '13.0.0',
    capturedAt: '2026-01-01T00:00:00.000Z',
    device: 'mobile' as const,
  })

  it('shows only the new routes and reports after a scan is deleted and imported again', async () => {
    const { storage, db } = await open()
    const handlers = createHandlers()
    const ctx = testHandlerCtx(storage)
    const scanId = testScanId('ci')
    await handlers['scan.import'].run({
      scan: scan('ci'),
      routes: [
        route('/a'),
        route('/removed'),
      ],
    }, ctx)
    expect(await handlers['pack.run'].run({ scanId, pack: 'overview' }, ctx)).toMatchObject({
      report: { routesScanned: 2 },
    })

    await handlers['scan.delete'].run({ scanId }, ctx)
    expect([
      count(db, 'scan_routes'),
      count(db, 'pack_runs'),
    ]).toEqual([0, 0])

    await handlers['scan.import'].run({
      scan: scan('ci'),
      routes: [
        route('/a'),
      ],
    }, ctx)
    expect((await storage.routes.listForScan(scanId)).items.map(item => item.path)).toEqual(['/a'])
    expect(await handlers['pack.run'].run({ scanId, pack: 'overview' }, ctx)).toMatchObject({
      report: { routesScanned: 1 },
    })
  })

  it('removes the rows that a deleted scan left behind', async () => {
    writeOldDatabase()
    const { storage, db } = await open()
    expect((await storage.scans.list({})).total).toBe(2)
    expect(db.prepare('SELECT DISTINCT scan_id FROM scan_routes ORDER BY 1').all().map(row => row.scan_id)).toEqual(['kept-1', 'kept-2'])
    expect(db.prepare('PRAGMA foreign_key_check').all()).toEqual([])
  })

  it('keeps an old database when another process holds the lock', async () => {
    writeOldDatabase()
    const other = openRaw()
    other.exec('BEGIN IMMEDIATE')
    await expect(open()).rejects.toThrow(/Cannot open the scan history at .*db\.sqlite: database is locked\. The stored scans are unchanged\./)
    other.exec('ROLLBACK')
    expect(count(other, 'scans')).toBe(2)
    other.close()

    expect((await (await open()).storage.scans.list({})).total).toBe(2)
  }, 20_000)

  it('keeps an old database that it cannot write', async () => {
    writeOldDatabase()
    chmodSync(path, 0o444)
    await expect(open()).rejects.toThrow('attempt to write a readonly database')
    // SQLite gives the files that it creates beside the database the same mode.
    for (const file of readdirSync(outputPath))
      chmodSync(join(outputPath, file), 0o644)
    expect((await (await open()).storage.scans.list({})).total).toBe(2)
  })

  it('keeps a file that is not a database', async () => {
    const content = 'not a database, but somebody put it here'
    await writeFile(path, content)
    await expect(open()).rejects.toThrow('file is not a database')
    expect(statSync(path).size).toBe(content.length)
  })

  it('renames a database that has a schema it cannot upgrade, and starts a new one', async () => {
    const old = openRaw()
    old.exec(`CREATE TABLE scans (scan_id text PRIMARY KEY NOT NULL); INSERT INTO scans VALUES ('precious'); CREATE VIRTUAL TABLE scan_routes USING fts5(scan_id, url, device)`)
    old.close()
    const warnings: string[] = []
    const logger = {
      info: () => {},
      debug: () => {},
      warn: (message: string) => warnings.push(message),
      error: () => {},
      withTag: () => logger,
    } as unknown as Logger

    expect((await (await open(logger)).storage.scans.list({})).total).toBe(0)

    const aside = readdirSync(outputPath).filter(file => file.endsWith('.bak'))
    expect(aside).toHaveLength(1)
    expect(warnings).toEqual([
      expect.stringContaining(aside[0]!),
    ])
    expect(openRaw(join(outputPath, aside[0]!)).prepare('SELECT scan_id FROM scans').all()).toEqual([
      { scan_id: 'precious' },
    ])
  })

  it('does not rename a database that another process has open', async () => {
    const other = openRaw()
    other.exec(`PRAGMA journal_mode = WAL; CREATE TABLE scans (scan_id text PRIMARY KEY NOT NULL); INSERT INTO scans VALUES ('precious'); CREATE VIRTUAL TABLE scan_routes USING fts5(scan_id, url, device)`)
    await expect(open()).rejects.toThrow('another process has the file open')
    expect(readdirSync(outputPath).filter(file => file.endsWith('.bak'))).toEqual([])
    expect(count(other, 'scans')).toBe(1)
  })
})
