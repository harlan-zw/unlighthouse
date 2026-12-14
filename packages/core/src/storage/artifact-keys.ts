import type { Device } from '@unlighthouse/contracts/types/atoms'
import { sha1Hex } from '../util/sha1'

export interface RouteArtifactKeys {
  lhr: string
  report: string
  contract: string
  screenshot: string
}

/** Single deterministic key layout shared by ingest and row adapters. */
export function routeArtifactKeys(scanId: string, url: string, device: Device): RouteArtifactKeys {
  const hash = sha1Hex(url).slice(0, 16)
  const stem = `${hash}-${device}`
  return {
    lhr: `scans/${scanId}/lhr/${stem}.json.gz`,
    report: `scans/${scanId}/reports/${stem}.json`,
    contract: `scans/${scanId}/reports/${stem}.contract.json`,
    screenshot: `scans/${scanId}/screenshots/${stem}.webp`,
  }
}

/** Verify a blob key belongs strictly inside `scans/${scanId}/` with no path traversal. */
export function isScanOwnedBlobKey(scanId: string, key: string): boolean {
  if (!scanId || scanId.includes('/') || scanId.includes('\\') || scanId.includes('..') || scanId.includes('\0'))
    return false
  const prefix = `scans/${scanId}/`
  if (!key.startsWith(prefix) || key.length === prefix.length)
    return false
  return !key.includes('..') && !key.includes('\\') && !key.includes('\0')
}
