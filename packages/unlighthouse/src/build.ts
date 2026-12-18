import type { ClientRuntimePayload, Logger, Storage } from '@unlighthouse/contracts'
import type { Pack } from '@unlighthouse/contracts/packs'
import type { PackRegistry } from '@unlighthouse/core/packs'
import type {
  GenerateClientOptions,
  ResolvedUserConfig,
  RuntimeSettings,
  ScanMeta,
  StaticScreenshotMap,
} from './types'
import { Buffer } from 'node:buffer'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { cp, mkdir, readdir, readFile, writeFile } from 'node:fs/promises'
import { dirname, join } from 'node:path'
import { parseScanId } from '@unlighthouse/contracts'
import { UnlighthouseConfigSchema } from '@unlighthouse/contracts/config'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { buildStaticSnapshot } from '@unlighthouse/core/api/static-client'
import { createPackRegistry } from '@unlighthouse/core/packs'
import { decompressLhr } from '@unlighthouse/core/report'
import { withLeadingSlash, withTrailingSlash } from 'ufo'

export interface GenerateClientDeps {
  resolvedConfig: Pick<ResolvedUserConfig, 'client' | 'lighthouseOptions' | 'routerPrefix' | 'scanner' | 'site'>
  runtimeSettings: Pick<RuntimeSettings, 'apiUrl' | 'currentScanId' | 'generatedClientPath' | 'resolvedClientPath' | 'websocketUrl'>
  storage: Storage
  logger?: Logger
  packs?: Pack[] | PackRegistry
}

async function findHtmlFiles(root: string): Promise<string[]> {
  const files: string[] = []
  const entries = await readdir(root, { withFileTypes: true })
  for (const entry of entries) {
    const path = join(root, entry.name)
    if (entry.isDirectory())
      files.push(...await findHtmlFiles(path))
    else if (entry.isFile() && entry.name.endsWith('.html'))
      files.push(path)
  }
  return files
}

function injectRuntimeScripts(html: string, prefix: string, inlineScript: string): string {
  const payloadScript = `<script src="/assets/payload.js"></script>`
  const inlineScriptTag = `<script data-unlighthouse-inline>${inlineScript}</script>`

  if (html.includes('</head>') && !html.includes('data-unlighthouse-inline'))
    html = html.replace('</head>', `${payloadScript}${inlineScriptTag}</head>`)

  if (prefix) {
    html = html
      .replace(/(href|src)="\/(?!\/)/g, `$1="${prefix}`)
      .replace(/(<script type="importmap">[^<]*)/g, importMap => importMap.replace(/"\/_nuxt\//g, `"${prefix}_nuxt/`))
      .replace(/(window\.__NUXT__\.config=\{.*?\bapp:\{baseURL:)"\/"/, `$1${JSON.stringify(prefix)}`)
  }

  return html
}

async function rewriteRootUrls(root: string): Promise<void> {
  const nuxtDir = join(root, '_nuxt')
  const cssFiles = existsSync(nuxtDir)
    ? (await readdir(nuxtDir)).filter(name => name.endsWith('.css'))
    : []
  await Promise.all(cssFiles.map(async (name) => {
    const path = join(nuxtDir, name)
    const css = await readFile(path, 'utf-8')
    await writeFile(path, css.replace(/url\((["']?)\/_nuxt\//g, 'url($1./'), 'utf-8')
  }))

  const manifestPath = join(root, 'site.webmanifest')
  if (existsSync(manifestPath)) {
    const manifest = await readFile(manifestPath, 'utf-8')
    await writeFile(manifestPath, manifest.replace(/("src":\s*")\/(?!\/)/g, '$1./'), 'utf-8')
  }
}

/**
 * Copies the file contents of the @unlighthouse/ui package and does
 * transformation based on the provided configuration. Reads scan/route data
 * from the v1 `Storage` port; the legacy `worker.reports()` in-memory cache
 * is gone.
 *
 * Static builds embed the per-route payload as JSON; the LHR blobs the UI
 * fetches on demand still come from `storage.blobs` via the runtime API.
 */
export async function generateClient(options: GenerateClientOptions = {}, deps: GenerateClientDeps) {
  const { runtimeSettings, resolvedConfig, storage, logger } = deps

  let prefix = withTrailingSlash(withLeadingSlash(resolvedConfig.routerPrefix))
  if (prefix === '/') {
    prefix = ''
  }
  const clientPathFolder = dirname(runtimeSettings.resolvedClientPath)

  logger?.debug(`Copying client from ${clientPathFolder} to ${runtimeSettings.generatedClientPath}`)
  await cp(clientPathFolder, runtimeSettings.generatedClientPath, { recursive: true })

  const inlineScript = `window.__unlighthouse_static = ${!!options.static}`

  // Nuxt emits several browser entry points (`index.html`, `200.html`, and
  // prerendered route indexes). The live server prefers `200.html` for its SPA
  // fallback, while static hosts can serve a nested route index directly. Every
  // entry therefore needs the runtime payload and prefix rewrite; patching only
  // the root index leaves the dashboard on its build-time localhost defaults.
  const htmlFiles = await findHtmlFiles(runtimeSettings.generatedClientPath)
  await Promise.all(htmlFiles.map(async (path) => {
    const html = await readFile(path, 'utf-8')
    await writeFile(path, injectRuntimeScripts(html, prefix, inlineScript), 'utf-8')
  }))
  if (prefix)
    await rewriteRootUrls(runtimeSettings.generatedClientPath)

  // Resolve current scan via runtimeSettings; absent → empty payload.
  const scanId = runtimeSettings.currentScanId
  const parsedScanId = scanId
    ? parseScanId(scanId)
    : null
  let routes: Awaited<ReturnType<Storage['routes']['listForScan']>>['items'] = []
  let scanMeta: ScanMeta = { favicon: undefined, routes: 0, score: 0 }

  if (parsedScanId) {
    const list = await storage.routes.listForScan(parsedScanId, { pageSize: 10_000 })
    routes = list.items
    const scoreValues = routes.map(r => r.scorePerformance).filter((s): s is number => s != null)
    const score = scoreValues.length
      ? scoreValues.reduce((a, b) => a + b, 0) / scoreValues.length
      : 0
    scanMeta = {
      favicon: undefined,
      routes: routes.length,
      score,
    }
  }

  // Full offline snapshot (#290): embed every scan's rows + contract blobs so the
  // static client serves the dashboard (incl. the homepage/all routes) with no API.
  let snapshot: Awaited<ReturnType<typeof buildStaticSnapshot>> | undefined
  if (options.static && parsedScanId) {
    try {
      const packRegistry = deps.packs
        ? (Array.isArray(deps.packs)
            ? createPackRegistry(deps.packs)
            : deps.packs)
        : undefined
      snapshot = await buildStaticSnapshot({
        storage,
        scanId: parsedScanId,
        config: UnlighthouseConfigSchema.parse(resolvedConfig),
        logger,
        packRegistry,
      })
    }
    catch (err) {
      logOperationalWarn('host.static_snapshot_build_failed', err, { scanId: parsedScanId }, logger)
    }
  }

  const staticData: ClientRuntimePayload = {
    reports: options.static
      ? routes
      : [],
    scanMeta,
    snapshot,
    options: {
      client: resolvedConfig.client,
      site: resolvedConfig.site,
      websocketUrl: runtimeSettings.websocketUrl,
      lighthouseOptions: resolvedConfig.lighthouseOptions,
      scanner: resolvedConfig.scanner,
      routerPrefix: resolvedConfig.routerPrefix,
      apiUrl: runtimeSettings.apiUrl,
    },
  }
  staticData.options.lighthouseOptions = { onlyCategories: resolvedConfig.lighthouseOptions.onlyCategories }

  const assetsDir = join(runtimeSettings.generatedClientPath, 'assets')
  await mkdir(assetsDir, { recursive: true })

  // Externalize contract/pack blobs out of blocking `assets/payload.js` into
  // content-hashed static files fetched lazily on demand by createStaticClient.
  // Keeps initial payload.js under ~300 KB instead of embedding megabytes of
  // per-route LHR JSON upfront.
  if (options.static && snapshot && Object.keys(snapshot.blobs).length > 0) {
    const blobsDir = join(assetsDir, 'blobs')
    await mkdir(blobsDir, { recursive: true })
    const blobUrls: Record<string, string> = { ...snapshot.blobUrls }
    const writtenHashes = new Set<string>()
    for (const [key, json] of Object.entries(snapshot.blobs)) {
      const hash = createHash('sha256').update(json).digest('hex').slice(0, 16)
      const filename = `${hash}.json`
      if (!writtenHashes.has(hash)) {
        await writeFile(join(blobsDir, filename), json, 'utf-8')
        writtenHashes.add(hash)
      }
      blobUrls[key] = `${prefix || '/'}assets/blobs/${filename}`
    }
    snapshot = {
      ...snapshot,
      blobs: {},
      blobUrls,
    }
    staticData.snapshot = snapshot
  }

  // #275: export each route/device screenshot to a static file so offline
  // thumbnails resolve without the `/dashboard/screenshot` API. Prefers the
  // dedicated screenshot blob, then falls back to the LHR's fullPageScreenshot.
  if (options.static && parsedScanId && routes.length) {
    const shotsDir = join(assetsDir, 'screenshots')
    await mkdir(shotsDir, { recursive: true })
    const scanScreenshots: StaticScreenshotMap[string] = {}
    const screenshots: StaticScreenshotMap = { [parsedScanId]: scanScreenshots }
    let idx = 0
    for (const r of routes) {
      const routeScreenshots = scanScreenshots[r.path] ??= {}
      if (routeScreenshots[r.device])
        continue
      let bytes: Uint8Array | undefined
      let ext = 'webp'
      if (r.screenshotBlobKey) {
        const blob = await storage.blobs.get(r.screenshotBlobKey)
        if (blob)
          bytes = blob
      }
      if (!bytes && r.lhrBlobKey) {
        const derivedKey = r.lhrBlobKey.replace(/([/:])lhr\1/, '$1screenshots$1').replace(/\.json\.gz$/, '.webp')
        const derivedBlob = await storage.blobs.get(derivedKey)
        if (derivedBlob)
          bytes = derivedBlob
      }
      if (!bytes && r.lhrBlobKey) {
        const gz = await storage.blobs.get(r.lhrBlobKey)
        if (gz) {
          try {
            const lhr = decompressLhr(gz)
            const data: string | undefined = lhr.fullPageScreenshot?.screenshot?.data
            if (data) {
              const mimeMatch = /^data:image\/([\w+.-]+);base64,/i.exec(data)
              const rawExt = mimeMatch?.[1]?.toLowerCase()
              ext = rawExt === 'png' || rawExt === 'webp'
                ? rawExt
                : 'jpeg'
              bytes = Buffer.from(data.replace(/^data:image\/[\w+.-]+;base64,/i, ''), 'base64')
            }
          }
          catch (err) {
            logOperationalWarn('host.static_screenshot_extract_failed', err, {
              scanId: parsedScanId,
              routePath: r.path,
              lhrBlobKey: r.lhrBlobKey,
            }, logger)
          }
        }
      }
      if (!bytes)
        continue
      const file = `screenshots/${idx++}.${ext}`
      await writeFile(join(assetsDir, file), bytes)
      // Absolute from the report root — these render on deep client-side routes,
      // so a relative URL would resolve against the current path and 404.
      // `prefix` is '' (root) or '/sub/'; `|| '/'` covers the root case.
      routeScreenshots[r.device] = `${prefix || '/'}assets/${file}`
    }
    staticData.screenshots = screenshots
  }

  // Escape for safe embedding in a <script>: `<` (so a `</script>` inside any
  // LHR/contract HTML snippet can't close the tag) and U+2028/U+2029 (valid in
  // JSON but illegal in a JS string literal — they'd throw a SyntaxError and the
  // payload would silently never load, falling back to the dead live API).
  const payloadJson = JSON.stringify(staticData)
    .replace(/</g, '\\u003c')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029')
  await writeFile(
    join(assetsDir, 'payload.js'),
    `window.__unlighthouse_payload = ${payloadJson}`,
    { encoding: 'utf-8' },
  )

  // Emit standard `_headers` cache rules (honored by Netlify and Cloudflare Pages)
  // so content-hashed Nuxt bundles and externalized static blobs cache at the edge.
  if (options.static) {
    const rootPrefix = prefix || '/'
    const headersContent = [
      `${rootPrefix}_nuxt/*`,
      '  Cache-Control: public, max-age=31536000, immutable',
      '',
      `${rootPrefix}assets/blobs/*`,
      '  Cache-Control: public, max-age=31536000, immutable',
      '',
      `${rootPrefix}assets/payload.js`,
      '  Cache-Control: public, max-age=300, must-revalidate',
      '',
    ].join('\n')
    await writeFile(join(runtimeSettings.generatedClientPath, '_headers'), headersContent, 'utf-8')
  }

  logger?.debug('Client generated successfully')
}
