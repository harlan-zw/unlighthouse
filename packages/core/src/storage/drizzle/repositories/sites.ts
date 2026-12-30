// Sites repository — Drizzle backing for the `sites` table introduced by
// the multi-site management commit. Mirrors the memory adapter's shape so the
// Storage port stays adapter-agnostic.

import type { SiteInsert, SiteRecord, SiteRepository } from '@unlighthouse/contracts'
import type { SiteRowInsert } from '@unlighthouse/contracts/drizzle'
import type { DrizzleDatabase, IdempotentWriteExecutor } from '../types'
import { sites } from '@unlighthouse/contracts/drizzle'
import { eq } from 'drizzle-orm'

function insertToRow(site: SiteInsert): SiteRowInsert {
  return {
    id: site.id,
    name: site.name,
    url: site.url,
    group: site.group ?? null,
    createdAt: site.createdAt,
  }
}

export function createSiteRepository(db: DrizzleDatabase, retryIdempotentWrite?: IdempotentWriteExecutor): SiteRepository {
  const write = retryIdempotentWrite ?? (async <T>(operation: () => Promise<T>) => operation())
  return {
    async list(): Promise<SiteRecord[]> {
      return db.select<SiteRecord>().from(sites)
    },

    async get(id: string): Promise<SiteRecord | null> {
      const [row] = await db.select<SiteRecord>().from(sites).where(eq(sites.id, id)).limit(1)
      return row ?? null
    },

    async getByUrl(url: string): Promise<SiteRecord | null> {
      const [row] = await db.select<SiteRecord>().from(sites).where(eq(sites.url, url)).limit(1)
      return row ?? null
    },

    async create(site: SiteInsert): Promise<SiteRecord> {
      const [row] = await db.insert<SiteRecord>(sites).values(insertToRow(site)).returning()
      if (!row)
        throw new Error(`Site insert returned no row: ${site.id}`)
      return row
    },

    async ensure(site: SiteInsert): Promise<SiteRecord> {
      await write(async () => { await db.insert(sites).values(insertToRow(site)).onConflictDoNothing() })
      const row = await this.get(site.id)
      if (!row)
        throw new Error(`Site disappeared while it was registered: ${site.id}`)
      return row
    },

    async update(id: string, patch: Partial<Omit<SiteRecord, 'id'>>): Promise<SiteRecord | null> {
      const updates: Record<string, unknown> = {}
      if (patch.name !== undefined)
        updates.name = patch.name
      if (patch.url !== undefined)
        updates.url = patch.url
      if (patch.group !== undefined)
        updates.group = patch.group ?? null
      if (patch.createdAt !== undefined)
        updates.createdAt = patch.createdAt
      if (Object.keys(updates).length === 0)
        return this.get(id)
      const [row] = await write(async () => db.update<SiteRecord>(sites).set(updates).where(eq(sites.id, id)).returning())
      return row ?? null
    },

    async delete(id: string): Promise<boolean> {
      const result = await write(async () => db.delete(sites).where(eq(sites.id, id)).returning({ id: sites.id }))
      return Array.isArray(result) && result.length > 0
    },
  }
}
