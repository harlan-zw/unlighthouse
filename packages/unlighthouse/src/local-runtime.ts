import type { Logger } from '@unlighthouse/contracts'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { HookMap } from '@unlighthouse/contracts/hooks'
import type { Pack } from '@unlighthouse/contracts/packs'
import type { Storage, UnlighthouseCore } from '@unlighthouse/contracts/ports'
import type { HandlerCtx } from '@unlighthouse/core/api/handlers'
import type { RobotsTxtFetchResult } from '@unlighthouse/core/seeds'
import type { Hookable } from 'hookable'
import { mkdir, readdir, rm, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { createUnlighthouseCore } from '@unlighthouse/core'
import { createHtmlPrefetchCache } from '@unlighthouse/core/auditors/riplh'
import { htmlCrawler } from '@unlighthouse/core/crawlers'
import { createCruxPack, createPackRegistry, DEFAULT_CRUX_PROXY_URL } from '@unlighthouse/core/packs'
import { reapStaleScans } from '@unlighthouse/core/runtime'
import { fuseSeeds, manualSeeds, sitemapSeeds } from '@unlighthouse/core/seeds'
import { routeDefinitionSeeds } from '@unlighthouse/core/seeds/route-definitions'
import { version } from '../package.json'
import { resolveAuditor } from './auditor'
import { initStorage } from './cli/storage-init'
import { resolveCruxApiKey } from './cli/util'
import { historySubscriber } from './data/history/tracking'

export interface CreateLocalRuntimeOptions {
  config: UnlighthouseConfig
  output: {
    path: string
    mode?: 'preserve' | 'reset'
  }
  logger: Logger
  env: NodeJS.ProcessEnv
  /** Non-environment packs in ascending precedence order. */
  packs?: readonly Pack[]
  /** Host-owned subscribers can register before storage initialization. */
  hooks?: Hookable<HookMap>
}

export interface LocalRuntime {
  readonly core: UnlighthouseCore
  readonly storage: Storage
  readonly handlerCtx: HandlerCtx
}

function normaliseConfiguredUrls(urls: readonly string[], site?: string): string[] {
  const normalised = urls.flatMap((rawUrl) => {
    const url = rawUrl.trim()
    if (!url)
      return []
    try {
      return [
        new URL(url, site).toString(),
      ]
    }
    catch (_err) {
      // Leave malformed values intact so the crawler can surface a fatal,
      // actionable error instead of silently dropping configured input.
      return [url]
    }
  })
  return [
    ...new Set(normalised),
  ]
}

export function configuredUrls(config: UnlighthouseConfig): string[] | (() => Promise<string[]>) {
  const site = config.site && config.site !== 'http://localhost'
    ? config.site
    : undefined
  if (typeof config.urls === 'function') {
    const resolveUrls = config.urls
    return async () => {
      const urls = await resolveUrls()
      const configured = Array.isArray(urls)
        ? urls.filter((url): url is string => typeof url === 'string')
        : []
      return normaliseConfiguredUrls(configured, site)
    }
  }
  const configured = config.urls?.length
    ? config.urls
    : site
      ? [site]
      : []
  return normaliseConfiguredUrls(configured, site)
}

function resolveSeeds(
  config: UnlighthouseConfig,
  logger: Logger,
  credentialOrigin: string | undefined,
  onRobotsTxt?: (origin: string, res: RobotsTxtFetchResult) => void,
) {
  const site = config.site || ''
  const isDashboardPlaceholder = site === 'http://localhost'
  const sources = [
    manualSeeds({
      urls: configuredUrls(config),
      logger: logger.withTag('seeds/manual'),
    }),
  ]

  let routeMatcher: ((url: string) => string | null) | undefined
  if (config.routeDefinitions) {
    try {
      const source = routeDefinitionSeeds({
        pagesDir: config.routeDefinitions.pagesDir,
        framework: config.routeDefinitions.framework,
        extensions: config.routeDefinitions.extensions,
        site: site || undefined,
        logger: logger.withTag('seeds/route-definitions'),
      })
      routeMatcher = source.matcher
      sources.push(source)
    }
    catch (err) {
      logOperationalWarn('seeds.route_definitions_wire_failed', err, {
        pagesDir: config.routeDefinitions.pagesDir,
      }, logger)
    }
  }

  const hasExplicitUrls = typeof config.urls === 'function' || (config.urls?.length ?? 0) > 0
  const sitemapEnabled = config.scanner?.sitemap !== false && !hasExplicitUrls && !isDashboardPlaceholder
  if (sitemapEnabled && site) {
    try {
      const siteUrl = new URL(site)
      sources.push(sitemapSeeds({
        resolvedConfig: siteUrl.origin === credentialOrigin
          ? config
          : { userAgent: config.userAgent, lighthouseOptions: config.lighthouseOptions },
        siteUrl,
        sitemaps: Array.isArray(config.scanner?.sitemap)
          ? config.scanner.sitemap
          : true,
        robotsTxt: config.scanner?.robotsTxt !== false,
        onRobotsTxt,
        logger: logger.withTag('seeds/sitemap'),
      }))
    }
    catch (err) {
      logOperationalWarn('seeds.sitemap_wire_failed', err, { site }, logger)
    }
  }

  return {
    seeds: fuseSeeds(sources),
    routeMatcher,
  }
}

/** Compose the complete Node-local runtime shared by host, CLI, and MCP. */
export async function createLocalRuntime(opts: CreateLocalRuntimeOptions): Promise<LocalRuntime> {
  const outputPath = opts.output.path
  const marker = '.unlighthouse-output'
  const entries: string[] = await readdir(outputPath).catch((error: NodeJS.ErrnoException): string[] => {
    if (error.code === 'ENOENT')
      return []
    throw error
  })
  const owned = entries.includes(marker)
  const foreign = entries.length > 0 && !owned
  if (foreign && opts.output.mode === 'reset')
    throw new Error(`Refusing to clear ${outputPath}. Choose a new or empty output folder.`)
  if (owned && opts.output.mode === 'reset')
    await rm(outputPath, { recursive: true, force: true })
  await mkdir(outputPath, { recursive: true })
  if (!foreign)
    await writeFile(join(outputPath, marker), 'This folder was created by unlighthouse. Unlighthouse may delete it.\n')

  const { storage } = await initStorage({ outputPath, logger: opts.logger, env: opts.env })
  void reapStaleScans(storage, opts.logger).catch((err) => {
    logOperationalWarn('core.stale_scan_reap_failed', err, { outputPath }, opts.logger)
  })

  const chromeFlags = (opts.env.CHROME_FLAGS ?? '').split(/\s+/).filter(Boolean)
  const isRiplh = !opts.config.auditor || ('name' in opts.config.auditor && opts.config.auditor.name === 'riplh')
  const prefetchCache = isRiplh
    ? createHtmlPrefetchCache()
    : undefined
  const auditor = resolveAuditor({
    config: opts.config,
    logger: opts.logger,
    chromeFlags,
    env: opts.env,
    prefetchCache,
  })
  const onRobotsTxt = (origin: string, res: RobotsTxtFetchResult) => {
    if ('seedSiteFile' in auditor && typeof auditor.seedSiteFile === 'function')
      void auditor.seedSiteFile(origin, '/robots.txt', res)
  }
  const cruxApiKey = resolveCruxApiKey(opts.config, opts.env)
  const cruxProxyUrl = opts.env.UNLIGHTHOUSE_CRUX_PROXY_URL === 'false'
    ? undefined
    : (opts.env.UNLIGHTHOUSE_CRUX_PROXY_URL || DEFAULT_CRUX_PROXY_URL)
  const environmentPacks = (cruxApiKey || cruxProxyUrl)
    ? [
        createCruxPack({
          apiKey: cruxApiKey,
          proxyUrl: cruxProxyUrl,
        }),
      ]
    : []
  const packs = [
    ...environmentPacks,
    ...(opts.packs ?? []),
  ]
  // The matcher only reads paths, so the boot config's is valid for every run.
  // Seeds are resolved per run: a dashboard or MCP scan.start can override
  // `site`, and that scan must seed from its own root and sitemap.
  const credentialOrigin = URL.parse(opts.config.site ?? '')?.origin
  const { routeMatcher } = resolveSeeds(opts.config, opts.logger, credentialOrigin)
  const crawler = htmlCrawler({
    concurrency: isRiplh ? 10 : 5,
    primeFirstSeed: isRiplh,
    onHtmlFetched: prefetchCache
      ? doc => prefetchCache.set(doc)
      : undefined,
    logger: opts.logger.withTag('crawler/html'),
    fetchConfig: opts.config,
    site: opts.config.site,
  })
  const core = createUnlighthouseCore({
    config: opts.config,
    auditor,
    seeds: config => resolveSeeds(config, opts.logger, credentialOrigin, onRobotsTxt).seeds,
    routeMatcher,
    crawler,
    storage,
    packs,
    logger: opts.logger,
  }, opts.hooks)
  if (core.hooks) {
    historySubscriber({
      config: opts.config,
      storage,
      hooks: core.hooks,
      logger: opts.logger,
      env: opts.env,
    })
  }
  const handlerCtx: HandlerCtx = {
    core,
    auditor,
    resolveAuditor: override => resolveAuditor({
      config: { ...opts.config, auditor: override },
      logger: opts.logger,
      chromeFlags,
      env: opts.env,
      prefetchCache,
    }),
    storage,
    config: opts.config,
    version,
    packs: createPackRegistry(packs),
  }
  return { core, storage, handlerCtx }
}
