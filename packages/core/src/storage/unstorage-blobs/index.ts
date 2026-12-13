import type { BlobPutOptions, BlobStore } from '@unlighthouse/contracts'
import type { Driver, Storage as UnstorageInstance } from 'unstorage'
import { createStorage as createUnstorage } from 'unstorage'

export interface UnstorageBlobsOptions {
  /** An unstorage driver instance (fsDriver, s3Driver, r2BindingDriver, etc.). */
  driver: Driver
  /**
   * Check and enforce per-blob TTL metadata sidecars on `get`/`has`/`list` (default: `true`).
   * Set `false` when callers never store expiring blobs to skip a second metadata read per blob.
   */
  ttlEnabled?: boolean
}

/**
 * Wrap an unstorage driver as a `BlobStore`. All bytes are stored via the
 * underlying driver's raw-item API (`getItemRaw` / `setItemRaw`), preserving
 * gzipped payloads without text-encoding round-trips.
 */
export function unstorageBlobs(opts: UnstorageBlobsOptions): BlobStore {
  const store: UnstorageInstance = createUnstorage({ driver: opts.driver })
  const ttlEnabled = opts.ttlEnabled !== false
  const keysWithMeta = new Set<string>()

  async function isExpired(key: string): Promise<boolean> {
    if (!ttlEnabled)
      return false
    const meta = await store.getMeta(key)
    const expiresAt = typeof meta.expiresAt === 'number'
      ? meta.expiresAt
      : null
    if (expiresAt == null)
      return false
    keysWithMeta.add(key)
    if (expiresAt > Date.now())
      return false
    await store.removeItem(key, { removeMeta: true })
    keysWithMeta.delete(key)
    return true
  }

  return {
    async put(key: string, data: Uint8Array, putOptions?: BlobPutOptions): Promise<void> {
      // unstorage accepts Buffer/Uint8Array via setItemRaw on binary-capable drivers.
      await store.setItemRaw(key, data)
      if (putOptions?.ttl !== undefined || putOptions?.contentType !== undefined) {
        await store.setMeta(key, {
          ...(putOptions.ttl !== undefined
            ? { ttl: putOptions.ttl, expiresAt: Date.now() + putOptions.ttl * 1000 }
            : {}),
          ...(putOptions.contentType !== undefined
            ? { contentType: putOptions.contentType }
            : {}),
        }).catch(async (error) => {
          // Do not leave an object whose requested retention/metadata contract
          // was silently dropped.
          let cleanupError: unknown
          await store.removeItem(key, { removeMeta: true }).catch((cause) => { cleanupError = cause })
          keysWithMeta.delete(key)
          if (cleanupError !== undefined)
            throw new AggregateError([error, cleanupError], `Blob metadata write and rollback both failed for ${key}`)
          throw error
        })
        keysWithMeta.add(key)
      }
      else if (ttlEnabled && keysWithMeta.has(key)) {
        // Clear any prior TTL/contentType sidecar without writing an empty `{}` sidecar for fresh keys.
        await store.removeMeta(key)
        keysWithMeta.delete(key)
      }
    },
    async get(key: string): Promise<Uint8Array | null> {
      if (await isExpired(key))
        return null
      const raw = await store.getItemRaw(key)
      if (raw == null)
        return null
      // A Node Buffer is a Uint8Array subclass, so this branch also handles it.
      if (raw instanceof Uint8Array)
        return raw
      if (raw instanceof ArrayBuffer)
        return new Uint8Array(raw)
      if (ArrayBuffer.isView(raw))
        return new Uint8Array(raw.buffer, raw.byteOffset, raw.byteLength)
      if (typeof raw === 'string')
        return new TextEncoder().encode(raw)
      // Last resort: serialise.
      return new TextEncoder().encode(JSON.stringify(raw))
    },
    async has(key: string): Promise<boolean> {
      if (await isExpired(key))
        return false
      return store.hasItem(key)
    },
    async delete(key: string): Promise<void> {
      const hadMeta = keysWithMeta.delete(key)
      await store.removeItem(key, hadMeta
        ? { removeMeta: true }
        : undefined)
    },
    async list(prefix: string): Promise<string[]> {
      // getKeys returns keys under the base; pass the prefix so drivers that
      // support it (fs, r2) scope the walk natively.
      const keys = (await store.getKeys(prefix)).filter(key => !key.endsWith('$'))
      const live: string[] = []
      for (const key of keys) {
        if (!await isExpired(key))
          // unstorage normalises path separators to `:` internally. BlobStore
          // callers own slash-delimited namespaces and must see their keys in
          // the same form they passed to put().
          live.push(key.replaceAll(':', '/'))
      }
      return live
    },
  }
}
