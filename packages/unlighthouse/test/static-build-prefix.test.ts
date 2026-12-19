import type { Storage } from '@unlighthouse/contracts'
import type { GenerateClientDeps } from '../src/build'
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, expect, it } from 'vitest'
import { generateClient } from '../src/build'

const INDEX_HTML = [
  '<!DOCTYPE html><html><head>',
  '<link rel="stylesheet" href="/_nuxt/style.css" crossorigin>',
  '<link rel="modulepreload" as="script" crossorigin href="/_nuxt/entry.js">',
  '<link rel="icon" type="image/svg+xml" href="/favicon.svg">',
  '<link rel="apple-touch-icon" href="/apple-touch-icon.png" sizes="180x180">',
  '<link rel="manifest" href="/site.webmanifest">',
  '<link rel="preconnect" href="//fonts.example.com">',
  '<script type="importmap">{"imports":{"#entry":"/_nuxt/entry.js"}}</script>',
  '<script type="module" src="/_nuxt/entry.js" crossorigin></script>',
  '<script>window.__NUXT__={};window.__NUXT__.config={public:{unlighthouseApiUrl:"http://localhost:5678/api"},app:{baseURL:"/",buildId:"x",buildAssetsDir:"/_nuxt/",cdnURL:""}}</script>',
  '</head><body><div id="__nuxt"></div></body></html>',
].join('')

const CSS = '@font-face{src:url(/_nuxt/fonts/a.woff2) format("woff2")}.n{background:url("data:image/svg+xml,%3Csvg/%3E")}'

const MANIFEST = JSON.stringify({
  icons: [
    { src: '/icon-192x192.png', sizes: '192x192' },
  ],
}, null, 2)

const roots: string[] = []

afterEach(async () => {
  await Promise.all(roots.splice(0).map(root => rm(root, { recursive: true, force: true })))
})

async function build(routerPrefix: string) {
  const root = await mkdtemp(join(tmpdir(), 'unlighthouse-static-prefix-'))
  roots.push(root)
  const client = join(root, 'client')
  await mkdir(join(client, '_nuxt'), { recursive: true })
  await writeFile(join(client, 'index.html'), INDEX_HTML)
  await writeFile(join(client, '200.html'), INDEX_HTML)
  await writeFile(join(client, '_nuxt/style.css'), CSS)
  await writeFile(join(client, 'site.webmanifest'), MANIFEST)

  const out = join(root, 'out')
  const deps: GenerateClientDeps = {
    resolvedConfig: {
      routerPrefix,
      site: 'https://example.com',
      client: {},
      scanner: {},
      lighthouseOptions: {},
    } as GenerateClientDeps['resolvedConfig'],
    runtimeSettings: {
      apiUrl: '/api',
      websocketUrl: '',
      currentScanId: undefined,
      resolvedClientPath: join(client, 'index.html'),
      generatedClientPath: out,
    } as GenerateClientDeps['runtimeSettings'],
    storage: {} as Storage,
  }
  await generateClient({ static: true }, deps)

  return {
    html: await readFile(join(out, 'index.html'), 'utf-8'),
    fallback: await readFile(join(out, '200.html'), 'utf-8'),
    css: await readFile(join(out, '_nuxt/style.css'), 'utf-8'),
    manifest: JSON.parse(await readFile(join(out, 'site.webmanifest'), 'utf-8')),
  }
}

function rootRelativeUrls(html: string) {
  return [
    ...html.matchAll(/(?:href|src)="(\/(?!\/)[^"]*)"/g),
  ].map(m => m[1])
}

it('serves every asset, the import map and the router base from the router prefix', async () => {
  const { html, fallback, css, manifest } = await build('/reports/example.com/')

  for (const page of [html, fallback]) {
    expect(rootRelativeUrls(page).filter(url => !url.startsWith('/reports/example.com/'))).toEqual([])
    expect(page).toContain('href="/reports/example.com/favicon.svg"')
    expect(page).toContain('href="/reports/example.com/site.webmanifest"')
    expect(page).toContain('src="/reports/example.com/assets/payload.js"')
    expect(page).toContain('href="//fonts.example.com"')
    expect(page).toContain('{"imports":{"#entry":"/reports/example.com/_nuxt/entry.js"}}')
    expect(page).toContain('app:{baseURL:"/reports/example.com/",buildId:"x",buildAssetsDir:"/_nuxt/"')
  }
  expect(css).toContain('url(./fonts/a.woff2)')
  expect(css).toContain('url("data:image/svg+xml,%3Csvg/%3E")')
  expect(manifest.icons[0].src).toBe('./icon-192x192.png')
})

it('leaves a root build unchanged apart from the runtime scripts', async () => {
  const { html, css, manifest } = await build('/')

  expect(html).toContain('{"imports":{"#entry":"/_nuxt/entry.js"}}')
  expect(html).toContain('app:{baseURL:"/",')
  expect(html).toContain('href="/favicon.svg"')
  expect(css).toBe(CSS)
  expect(manifest.icons[0].src).toBe('/icon-192x192.png')
})
