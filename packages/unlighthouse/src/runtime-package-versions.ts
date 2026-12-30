import { readFileSync } from 'node:fs'
import { findPackageJSON } from 'node:module'

/** Every package that the CLI downloads on first use. The build pins each version. */
export const runtimePackageNames = [
  '@libsql/client',
  '@modelcontextprotocol/sdk',
  '@unlighthouse/ui',
  'unstorage',
  'aws4fetch',
  'jiti',
  '@lhci/utils',
] as const

export type RuntimePackageName = typeof runtimePackageNames[number]

export function installedRuntimePackageVersion(name: RuntimePackageName): string {
  const manifest = findPackageJSON(name, import.meta.url)
  if (!manifest)
    throw new Error(`Cannot resolve runtime version: ${name}`)
  const { version } = JSON.parse(readFileSync(manifest, 'utf8'))
  if (typeof version !== 'string' || !version)
    throw new Error(`Cannot resolve runtime version: ${name}`)
  return version
}
