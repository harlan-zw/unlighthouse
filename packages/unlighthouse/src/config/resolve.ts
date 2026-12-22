// c12 loader + imperative host rules (D-020).
// `core` never runs rules — they live here, in the host package.
// defu owns merging (D-011); c12 layers the file/env/overrides, the Zod schema
// validates the post-merge result.

import type { UserConfig } from '@unlighthouse/contracts'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { Pack } from '@unlighthouse/contracts/packs'
import type { ResolvableConfig } from 'c12'
import { Buffer } from 'node:buffer'
import { isAbsolute, resolve } from 'node:path'
import { UnlighthouseConfigSchema } from '@unlighthouse/contracts/config'
import { UnlighthouseError } from '@unlighthouse/contracts/errors'
import { loadConfig } from 'c12'
import { defu } from 'defu'
import { withLeadingSlash, withTrailingSlash } from 'ufo'
import { defaultConfig } from '../constants'

type ConfigOverrides = Partial<UnlighthouseConfig> | UserConfig

export interface ResolveConfigOptions {
  /** Programmatic overrides (CLI flags). Highest priority. */
  overrides?: ConfigOverrides
  /** cwd for c12 lookup (defaults to process.cwd()). */
  cwd?: string
  /** Explicit config file path/name for c12 lookup. */
  configFile?: string
  /** Host environment used by imperative rules. Defaults to process.env. */
  env?: NodeJS.ProcessEnv
}

export interface ResolvedConfigResult {
  config: UnlighthouseConfig
  configFile?: string
  layers?: unknown[]
  /**
   * D-046: custom packs exported as `packs: Pack[]` from `unlighthouse.config.ts`
   * (or passed via `overrides`). Packs are code — a reconciler closure + a Zod
   * schema — not JSON, so they never go through `UnlighthouseConfigSchema`
   * (D-011: schema stays `.default()`-free / JSON-shaped). Stripped from the
   * merged config before validation and surfaced here for the caller
   * (`createUnlighthouseHost`) to merge into the pack registry.
   */
  packs?: Pack[]
}

/** Ported defaults — verbatim copy of `defaultConfig` from `../constants`. */
export const HOST_DEFAULTS: Partial<UnlighthouseConfig> = defaultConfig as Partial<UnlighthouseConfig>

type ScannerConfig = NonNullable<UnlighthouseConfig['scanner']>
type ChromeConfig = NonNullable<UnlighthouseConfig['chrome']>
interface ScreenEmulation {
  mobile: boolean
  width: number
  height: number
  deviceScaleFactor: number
  disabled: boolean
}
type LighthouseHostOptions = Record<string, unknown> & {
  onlyCategories?: unknown[]
  onlyAudits?: unknown[]
  throttlingMethod?: 'provided' | 'simulate' | string
  throttling?: Record<string, number>
  extraHeaders?: Record<string, string>
  formFactor?: 'mobile' | 'desktop' | string
  screenEmulation?: ScreenEmulation
  emulatedUserAgent?: string
}
type PuppeteerHostOptions = Record<string, unknown> & {
  defaultViewport?: ScreenEmulation
  args?: string[]
}
type MutableHostConfig = UnlighthouseConfig & {
  mode?: 'ci'
  scanner?: ScannerConfig
  chrome?: ChromeConfig
  lighthouseOptions: LighthouseHostOptions
  puppeteerOptions: PuppeteerHostOptions
}

// Known CI providers (env names) — used in addition to the generic `CI` flag.
const CI_PROVIDER_ENV_VARS = [
  'CI',
  'GITHUB_ACTIONS',
  'GITLAB_CI',
  'CIRCLECI',
  'TRAVIS',
  'BUILDKITE',
  'DRONE',
  'BITBUCKET_BUILD_NUMBER',
  'JENKINS_URL',
  'TEAMCITY_VERSION',
  'APPVEYOR',
]

function isCi(env: NodeJS.ProcessEnv): boolean {
  return CI_PROVIDER_ENV_VARS.some(k => !!env[k])
}

function withSlashes(s: string): string {
  return withLeadingSlash(withTrailingSlash(s)) || '/'
}

function normaliseSite(host: string): URL {
  if (!host.startsWith('http')) {
    host = `http${host.startsWith('localhost')
      ? ''
      : 's'}://${host}`
  }
  host = host.includes('.')
    ? host
    : withTrailingSlash(host)
  return new URL(host)
}

function createMutableConfig(input: UnlighthouseConfig): MutableHostConfig {
  return {
    ...input,
    lighthouseOptions: {
      ...(input.lighthouseOptions ?? {}),
    },
    puppeteerOptions: {
      ...(input.puppeteerOptions ?? {}),
    },
  }
}

function ensureScanner(config: MutableHostConfig): ScannerConfig {
  config.scanner = config.scanner ?? {}
  return config.scanner
}

/** defu concatenates arrays, but an explicit URL list replaces the configured one. */
function replaceUrlLists(config: UnlighthouseConfig, overrides: UnlighthouseConfig | undefined): UnlighthouseConfig {
  const { urls, scanner } = overrides ?? {}
  return {
    ...config,
    ...(Array.isArray(urls) && urls.length
      ? { urls }
      : {}),
    scanner: {
      ...config.scanner,
      ...(Array.isArray(scanner?.sitemap)
        ? { sitemap: scanner.sitemap }
        : {}),
      ...(Array.isArray(scanner?.include) && scanner.include.length
        ? { include: scanner.include }
        : {}),
      ...(Array.isArray(scanner?.exclude) && scanner.exclude.length
        ? {
            exclude: [...scanner.exclude],
          }
        : {}),
    },
  }
}

function toC12Overrides(overrides: ConfigOverrides | undefined): ResolvableConfig<UnlighthouseConfig> | undefined {
  // c12 types each layer as the final config shape, but host overrides are
  // pre-merge user input. The merged value is validated by UnlighthouseConfigSchema below.
  return overrides as ResolvableConfig<UnlighthouseConfig> | undefined
}

/**
 * Apply imperative host rules on the merged config. Pure function; no I/O
 * beyond reading the supplied host environment and `process.getuid` (sandbox).
 */
function applyHostRules(input: UnlighthouseConfig, cwd: string, env: NodeJS.ProcessEnv): UnlighthouseConfig {
  const config = createMutableConfig(input)

  // Rule: GOOGLE_API_KEY env fallback.
  if (!config.googleApiKey)
    config.googleApiKey = env.UNLIGHTHOUSE_GOOGLE_API_KEY || env.GOOGLE_API_KEY

  // Rule: derive `site` from first `urls` entry if absent.
  if (!config.site && Array.isArray(config.urls) && config.urls[0])
    config.site = config.urls[0]

  // Rule: Site URL normalisation (prepend protocol; handle path).
  if (config.site && typeof config.site === 'string') {
    const siteUrl = normaliseSite(config.site)
    if (siteUrl.pathname !== '/' && siteUrl.pathname !== '') {
      const scanner = ensureScanner(config)
      scanner.sitemap = false
      scanner.robotsTxt = false
      scanner.dynamicSampling = false
      config.site = siteUrl.toString()
    }
    else {
      config.site = siteUrl.origin
    }
  }

  // Rule: CI detection → throttle off, mark CI mode.
  if (isCi(env)) {
    ensureScanner(config).throttle = false
    config.mode = 'ci'
  }

  // Rule: localhost → throttle off as well.
  const hostname = typeof config.site === 'string' && config.site
    ? new URL(config.site).hostname
    : undefined
  const localSite = !hostname || hostname === 'localhost' || hostname.endsWith('.localhost')
    || hostname === '127.0.0.1' || hostname === '[::1]'

  // Rule: lighthouseOptions presence + onlyCategories vs onlyAudits conflict.
  if (config.lighthouseOptions.onlyCategories?.length && config.lighthouseOptions.onlyAudits?.length)
    config.lighthouseOptions.onlyCategories = []

  // Rule: derive throttling profile if not provided.
  const lh = config.lighthouseOptions
  if (typeof lh.throttlingMethod === 'undefined' && typeof lh.throttling === 'undefined') {
    if (!(config.scanner?.throttle ?? !localSite)) {
      lh.throttlingMethod = 'provided'
      lh.throttling = {
        rttMs: 0,
        throughputKbps: 0,
        cpuSlowdownMultiplier: 1,
        requestLatencyMs: 0,
        downloadThroughputKbps: 0,
        uploadThroughputKbps: 0,
      }
    }
    else {
      lh.throttlingMethod = 'simulate'
      lh.throttling = {
        rttMs: 150,
        throughputKbps: 1.6 * 1024,
        requestLatencyMs: 150 * 4,
        downloadThroughputKbps: 1.6 * 1024,
        uploadThroughputKbps: 750,
        cpuSlowdownMultiplier: 1,
      }
    }
    ensureScanner(config).throttle = lh.throttlingMethod === 'simulate'
  }

  // Rule: always exclude cdn-cgi paths.
  const scanner = ensureScanner(config)
  scanner.exclude = scanner.exclude ?? []
  if (!scanner.exclude.includes('/cdn-cgi/*'))
    scanner.exclude.push('/cdn-cgi/*')

  // Apply the cache default at download time so explicit paths remain distinguishable.
  config.chrome = defu(config.chrome || {}, {
    useSystem: true,
    useDownloadFallback: true,
  }) as ChromeConfig

  // Rule: basic-auth → Authorization extraHeader.
  if (config.auth && typeof config.auth === 'object') {
    lh.extraHeaders = lh.extraHeaders || {}
    if (!lh.extraHeaders.Authorization) {
      const credentials = `${config.auth.username}:${config.auth.password}`
      lh.extraHeaders.Authorization = `Basic ${Buffer.from(credentials).toString('base64')}`
    }
  }

  // Rule: device → formFactor + screenEmulation defaults.
  lh.formFactor = lh.formFactor || config.scanner?.device || 'mobile'
  if (lh.formFactor === 'desktop') {
    lh.screenEmulation = lh.screenEmulation || {
      mobile: false,
      width: 1350,
      height: 940,
      deviceScaleFactor: 1,
      disabled: false,
    }
  }
  else {
    lh.screenEmulation = lh.screenEmulation || {
      mobile: true,
      width: 412,
      height: 823,
      deviceScaleFactor: 1.75,
      disabled: false,
    }
  }
  if (!lh.emulatedUserAgent) {
    lh.emulatedUserAgent = lh.formFactor === 'mobile'
      ? 'Mozilla/5.0 (Linux; Android 11; moto g power (2022)) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Mobile Safari/537.36'
      : 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/109.0.0.0 Safari/537.36'
  }

  // Rule: top-level extraHeaders → lighthouseOptions.extraHeaders.
  if (config.extraHeaders && typeof config.extraHeaders === 'object') {
    lh.extraHeaders = {
      ...(lh.extraHeaders || {}),
      ...config.extraHeaders,
    }
  }

  // Rule: routerPrefix slash normalisation; default to '/'.
  config.routerPrefix = config.routerPrefix
    ? withSlashes(config.routerPrefix)
    : '/'

  // Rule: puppeteer defaults.
  config.puppeteerOptions = defu(config.puppeteerOptions || {}, {
    timeout: 0,
    protocolTimeout: 0,
    headless: true,
    ignoreHTTPSErrors: true,
  }) as PuppeteerHostOptions
  config.puppeteerOptions.defaultViewport = lh.screenEmulation

  // Rule: auto --no-sandbox when running as root.
  if (process.getuid?.() === 0) {
    const args = (config.puppeteerOptions.args ??= [])
    if (!args.includes('--no-sandbox'))
      args.push('--no-sandbox')
    if (!args.includes('--disable-setuid-sandbox'))
      args.push('--disable-setuid-sandbox')
  }

  // Rule: outputPath → absolute under root/cwd.
  const root = config.root || cwd
  if (config.outputPath && !isAbsolute(config.outputPath))
    config.outputPath = resolve(root, config.outputPath)

  // Rule (D-039): routeDefinitions.pagesDir → absolute under root/cwd, so the
  // Node-only scan in `seeds/route-definitions` reads a stable path regardless
  // of the process cwd. Core never resolves paths (D-020); the host does it here.
  if (config.routeDefinitions?.pagesDir && !isAbsolute(config.routeDefinitions.pagesDir)) {
    config.routeDefinitions = {
      ...config.routeDefinitions,
      pagesDir: resolve(root, config.routeDefinitions.pagesDir),
    }
  }

  return config
}

/**
 * Load + merge + apply host rules + validate.
 *
 * Layering (low → high precedence):
 *   HOST_DEFAULTS → c12 layers (rc files, dotenv) → config file → overrides
 */
export async function resolveConfig(opts: ResolveConfigOptions = {}): Promise<ResolvedConfigResult> {
  const cwd = opts.cwd ?? process.cwd()
  const env = opts.env ?? process.env

  const { config, configFile, layers } = await loadConfig<UnlighthouseConfig>({
    name: 'unlighthouse',
    cwd,
    configFile: opts.configFile,
    defaults: {
      ...HOST_DEFAULTS,
      scanner: { ...HOST_DEFAULTS.scanner, throttle: undefined },
    } as UnlighthouseConfig,
    overrides: toC12Overrides(opts.overrides),
    dotenv: true,
  })

  const merged = applyHostRules(replaceUrlLists(config, opts.overrides as UnlighthouseConfig | undefined), cwd, env)
  const legacyHooks = (merged as UserConfig).hooks
  if (legacyHooks && Object.keys(legacyHooks).length > 0) {
    throw new UnlighthouseError({
      code: 'CONFIG_INVALID',
      message: 'Config hooks are unsupported in v1. Register supported events with host.hooks instead.',
    })
  }

  // D-046: pull `packs` out before validation — it's code, not JSON, and the
  // Zod schema has no field for it (would silently strip it on parse either
  // way, since `z.object()` defaults to stripping unknown keys).
  const { packs: mergedPacks, ...configForValidation } = merged as UnlighthouseConfig & { packs?: Pack[] }
  // defu concatenates arrays across c12 layers, so a pack could appear twice
  // (e.g. defined in both an rc file and the project config). Dedupe by name,
  // last occurrence winning, to match the override semantics of every other
  // config key and of `createPackRegistry`.
  const packs = mergedPacks == null
    ? undefined
    : [
        ...new Map(mergedPacks.map(p => [p.name, p])).values(),
      ]

  const parsed = UnlighthouseConfigSchema.safeParse(configForValidation)
  if (!parsed.success) {
    throw new UnlighthouseError({
      code: 'CONFIG_INVALID',
      message: `Invalid unlighthouse config: ${parsed.error.message}`,
      cause: parsed.error,
    })
  }

  return {
    config: parsed.data,
    configFile,
    layers,
    packs,
  }
}
