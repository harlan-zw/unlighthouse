import { unstorageBlobs } from '@unlighthouse/core/storage/unstorage-blobs'
import { afterEach, describe, expect, it, vi } from 'vitest'

function memoryDriver() {
  const data = new Map<string, unknown>()
  return {
    name: 'test-memory',
    getInstance: () => data,
    hasItem: (key: string) => data.has(key),
    getItem: (key: string) => data.get(key) ?? null,
    getItemRaw: (key: string) => data.get(key) ?? null,
    setItem: (key: string, value: unknown) => { data.set(key, value) },
    setItemRaw: (key: string, value: unknown) => { data.set(key, value) },
    removeItem: (key: string) => { data.delete(key) },
    getKeys: () => [
      ...data.keys(),
    ],
  }
}

describe('unstorage BlobStore adapter', () => {
  afterEach(() => {
    vi.restoreAllMocks()
  })

  it('preserves raw ArrayBuffer bytes returned by S3 drivers', async () => {
    const bytes = new Uint8Array([31, 139, 0, 255])
    const driver = {
      ...memoryDriver(),
      getItemRaw: () => bytes.buffer,
    }
    const blobs = unstorageBlobs({ driver })
    expect(await blobs.get('reports/a.json.gz')).toEqual(bytes)
  })

  it('preserves only the visible bytes of a raw buffer view', async () => {
    const bytes = new Uint8Array([99, 31, 139, 0, 255, 88])
    const driver = {
      ...memoryDriver(),
      getItemRaw: () => new DataView(bytes.buffer, 1, 4),
    }
    const blobs = unstorageBlobs({ driver })
    expect(await blobs.get('reports/a.json.gz')).toEqual(new Uint8Array([31, 139, 0, 255]))
  })

  it('preserves ttl/contentType metadata and hides metadata sidecars from list', async () => {
    vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const driver = memoryDriver()
    const blobs = unstorageBlobs({ driver })

    await blobs.put('reports/a.json', new TextEncoder().encode('{}'), {
      ttl: 60,
      contentType: 'application/json',
    })

    const instance = driver.getInstance?.() as Map<string, unknown>
    const storedMeta = instance.get('reports:a.json$')
    expect(JSON.parse(String(storedMeta))).toMatchObject({
      ttl: 60,
      expiresAt: 61_000,
      contentType: 'application/json',
    })
    expect(await blobs.list('reports/')).toEqual(['reports/a.json'])
  })

  it('enforces ttl on get/has and removes expired data', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const blobs = unstorageBlobs({
      driver: memoryDriver(),
    })
    await blobs.put('short-lived', new Uint8Array([1, 2, 3]), { ttl: 1 })
    expect(await blobs.has('short-lived')).toBe(true)

    now.mockReturnValue(2_001)
    expect(await blobs.get('short-lived')).toBeNull()
    expect(await blobs.has('short-lived')).toBe(false)
  })

  it('clears prior ttl metadata when an object is overwritten without options', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const blobs = unstorageBlobs({
      driver: memoryDriver(),
    })
    await blobs.put('overwrite', new Uint8Array([1]), { ttl: 1 })
    await blobs.put('overwrite', new Uint8Array([2]))

    now.mockReturnValue(5_000)
    expect(Array.from((await blobs.get('overwrite')) ?? [])).toEqual([2])
  })

  it('skips writing empty metadata sidecars when put is called without options', async () => {
    const driver = memoryDriver()
    const blobs = unstorageBlobs({ driver })
    await blobs.put('reports/plain.json', new Uint8Array([1, 2, 3]))

    const instance = driver.getInstance?.() as Map<string, unknown>
    expect(instance.has('reports:plain.json')).toBe(true)
    expect(instance.has('reports:plain.json$')).toBe(false)
  })

  it('skips metadata reads on get/has/list when ttlEnabled is false', async () => {
    const driver = memoryDriver()
    const getItemSpy = vi.spyOn(driver, 'getItem')
    const blobs = unstorageBlobs({ driver, ttlEnabled: false })
    await blobs.put('reports/fast.json', new Uint8Array([4, 5]))

    expect(Array.from((await blobs.get('reports/fast.json')) ?? [])).toEqual([4, 5])
    expect(await blobs.has('reports/fast.json')).toBe(true)
    expect(await blobs.list('reports/')).toEqual(['reports/fast.json'])
    expect(getItemSpy).not.toHaveBeenCalled()
  })

  it('clears a prior instance TTL sidecar on non-TTL overwrite across separate unstorageBlobs instances', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const sharedDriver = memoryDriver()
    const instanceA = unstorageBlobs({ driver: sharedDriver })
    const instanceB = unstorageBlobs({ driver: sharedDriver })

    await instanceA.put('reports/shared.json', new Uint8Array([1]), { ttl: 1 })
    // Second process/isolate overwrites the same key without TTL.
    await instanceB.put('reports/shared.json', new Uint8Array([2]))

    // Advance past the original TTL; the fresh non-TTL blob must survive.
    now.mockReturnValue(5_000)
    expect(Array.from((await instanceB.get('reports/shared.json')) ?? [])).toEqual([2])
    expect(Array.from((await instanceA.get('reports/shared.json')) ?? [])).toEqual([2])
  })

  it('removes a prior instance TTL sidecar on delete across separate unstorageBlobs instances', async () => {
    const now = vi.spyOn(Date, 'now').mockReturnValue(1_000)
    const sharedDriver = memoryDriver()
    const instanceA = unstorageBlobs({ driver: sharedDriver })
    const instanceB = unstorageBlobs({ driver: sharedDriver })

    await instanceA.put('reports/deleted.json', new Uint8Array([1]), { ttl: 1 })
    await instanceB.delete('reports/deleted.json')

    const instance = sharedDriver.getInstance?.() as Map<string, unknown>
    expect(instance.has('reports:deleted.json$')).toBe(false)

    // Subsequent write via a non-TTL instance should not see a stale sidecar.
    await instanceB.put('reports/deleted.json', new Uint8Array([9]))
    now.mockReturnValue(5_000)
    expect(Array.from((await instanceB.get('reports/deleted.json')) ?? [])).toEqual([9])
  })
})
