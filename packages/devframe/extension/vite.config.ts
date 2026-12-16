import process from 'node:process'
import { fileURLToPath } from 'node:url'
import vue from '@vitejs/plugin-vue'
import { defineConfig } from 'vite'
import { bundledLicenses } from '../licenses'
import pkg from '../package.json' with { type: 'json' }

const outDir = fileURLToPath(new URL('../dist-extension', import.meta.url))

/**
 * Chrome wants up to four dotted numbers that only ever grow, so each upload
 * outranks the last. A prerelease such as `1.0.0-beta.7` becomes `1.0.0.7`,
 * and the stable `1.0.0` becomes `1.0.0.65535`, above every prerelease.
 * `version_name` keeps the npm version for people to read.
 */
const [core, prerelease] = pkg.version.split('-') as [string, string | undefined]
const version = `${core}.${prerelease
  ? Number(prerelease.match(/\d+$/)?.[0] ?? 0)
  : 65535}`

function manifest(): string {
  return JSON.stringify({
    manifest_version: 3,
    name: 'Unlighthouse',
    short_name: 'Unlighthouse',
    description: 'Lighthouse scores and failing audits for the page in the current tab. Runs in your browser; no data leaves it.',
    version,
    version_name: pkg.version,
    minimum_chrome_version: '116',
    permissions: ['sidePanel', 'activeTab', 'scripting'],
    optional_host_permissions: ['https://*/*', 'http://*/*'],
    // Browser tests cannot click the toolbar button, so a test build asks for host access up front.
    ...(process.env.UNLIGHTHOUSE_EXTENSION_TEST
      ? {
          host_permissions: ['https://*/*', 'http://*/*'],
        }
      : {}),
    background: { service_worker: 'background.js', type: 'module' },
    side_panel: { default_path: 'panel.html' },
    action: {
      default_title: 'Audit this page with Unlighthouse',
      default_icon: { 16: 'icons/16.png', 32: 'icons/32.png', 48: 'icons/48.png' },
    },
    icons: {
      16: 'icons/16.png',
      32: 'icons/32.png',
      48: 'icons/48.png',
      128: 'icons/128.png',
    },
    // riplh audits in WebAssembly inside the panel.
    content_security_policy: { extension_pages: 'script-src \'self\' \'wasm-unsafe-eval\'; object-src \'self\'' },
    homepage_url: 'https://unlighthouse.dev',
  }, null, 2)
}

// The Chrome extension build. `public/` holds the icons.
export default defineConfig({
  base: './',
  root: fileURLToPath(new URL('.', import.meta.url)),
  plugins: [
    vue(),
    bundledLicenses(outDir, ['@fontsource-variable/hubot-sans', '@fontsource-variable/fira-code']),
    {
      name: 'unlighthouse-extension-manifest',
      generateBundle() {
        this.emitFile({
          type: 'asset',
          fileName: 'manifest.json',
          source: manifest(),
        })
      },
    },
  ],
  build: {
    outDir,
    emptyOutDir: true,
    rollupOptions: {
      input: {
        panel: fileURLToPath(new URL('./panel.html', import.meta.url)),
        background: fileURLToPath(new URL('./background.ts', import.meta.url)),
      },
      output: {
        entryFileNames: chunk => chunk.name === 'background'
          ? 'background.js'
          : 'assets/[name]-[hash].js',
      },
    },
  },
})
