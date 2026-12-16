import type { Plugin } from 'vite'
import { join } from 'node:path'
import { writeBundledLicenses } from '../../scripts/bundled-licenses.ts'

/**
 * Writes license notices for every package a browser bundle includes.
 * `assetPackages` names packages that reach the bundle outside the module
 * graph, such as fonts that a CSS `@import` pulls in.
 */
export function bundledLicenses(outputDirectory: string, assetPackages: string[] = []): Plugin {
  return {
    name: 'unlighthouse-devframe:bundled-licenses',
    apply: 'build',
    writeBundle() {
      const ids = [
        // riplh's WebAssembly folder carries its own package.json without a license file; credit the riplh package.
        ...[
          ...this.getModuleIds(),
        ].map(id => id.replace(/\/riplh\/wasm\/[^/]+$/, '/riplh/dist/wasm.mjs')),
        ...assetPackages.map(name => join(import.meta.dirname, 'node_modules', name, 'package.json')),
      ]
      writeBundledLicenses([
        {
          type: 'chunk',
          modules: Object.fromEntries(ids.map(id => [id, true])),
        },
      ], outputDirectory)
    },
  }
}
