import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { expect, it } from 'vitest'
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
