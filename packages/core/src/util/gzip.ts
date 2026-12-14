// Portable gzip: uses Node's native `node:zlib` (via `process.getBuiltinModule`
// so browser and Workers bundlers never see a `node:*` import) at fast level 1,
// and falls back to pure-JS `fflate` at level 1 in Workers and browsers.
//
// fflate emits a different gzip header/OS byte than node:zlib; round-trips are
// identical but the compressed bytes differ — never assert on compressed bytes,
// only on the gunzipped content (see ARCHITECTURE-PIVOT.md tripwire).
import { gunzipSync as fflateGunzip, gzipSync as fflateGzip, strToU8 } from 'fflate'

interface NodeZlibSync {
  gzipSync: (data: string | Uint8Array, options?: { level?: number }) => Uint8Array
  gunzipSync: (data: Uint8Array) => Uint8Array
}

const textDecoder = new TextDecoder()

const nodeZlib: NodeZlibSync | null = (() => {
  try {
    const proc = (globalThis as { process?: { getBuiltinModule?: (id: string) => unknown } }).process
    const mod = proc?.getBuiltinModule?.('node:zlib') as Partial<NodeZlibSync> | undefined
    if (mod && typeof mod.gzipSync === 'function' && typeof mod.gunzipSync === 'function')
      return mod as NodeZlibSync
  }
  catch {
    // Non-Node runtimes (browser, Workers) fall back to pure-JS fflate.
  }
  return null
})()

/** Gzip a UTF-8 string or raw bytes. Returns a Uint8Array (store as a blob). */
export function gzipSync(data: string | Uint8Array): Uint8Array {
  if (nodeZlib)
    return nodeZlib.gzipSync(data, { level: 1 })
  return fflateGzip(typeof data === 'string'
    ? strToU8(data)
    : data, { level: 1 })
}

/** Gunzip to raw bytes. */
export function gunzipSync(data: Uint8Array): Uint8Array {
  if (nodeZlib)
    return nodeZlib.gunzipSync(data)
  return fflateGunzip(data)
}

/** Gunzip and UTF-8 decode to a string. */
export function gunzipToString(data: Uint8Array): string {
  return textDecoder.decode(gunzipSync(data))
}
