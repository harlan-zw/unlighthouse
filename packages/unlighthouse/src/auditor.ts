// Auditor resolver — maps UnlighthouseConfig to a single Auditor port.
// v1.md Phase 3: pure switch + factory call, no new abstraction.

import type { Logger, UnlighthouseOptions } from '@unlighthouse/contracts'
import type { AuditorConfig, AuditorProvider, AuditorRouterConfig, AuditorRouterStrategy, UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { Auditor, NamedAuditor } from '@unlighthouse/contracts/ports'
import type { HtmlPrefetchCache } from '@unlighthouse/core/auditors/riplh'
import type { CategoryAssignments, PickFn } from '@unlighthouse/core/auditors/route'
import type { z } from 'zod'
import { createCdpConnectAuditor } from '@unlighthouse/core/auditors/cdp-connect'
import { createCruxAuditor } from '@unlighthouse/core/auditors/crux'
import { createDataForSeoAuditor } from '@unlighthouse/core/auditors/dataforseo'
import { createLocalAuditor } from '@unlighthouse/core/auditors/local'
import { createMockAuditor } from '@unlighthouse/core/auditors/mock'
import { createPsiAuditor } from '@unlighthouse/core/auditors/psi'
import { createRiplhAuditor } from '@unlighthouse/core/auditors/riplh'
import {
  createUnstorageRateLimiter,
  fallbackAuditor,
  rateLimitedPick,
  roundRobinPick,
  routeAuditors,
  splitCategoriesAuditor,
  weightedPick,
} from '@unlighthouse/core/auditors/route'
import { resolveCruxApiKey } from './cli/util'
import { createLighthouseLoader, resolveChromeExecutablePath } from './lighthouse-download'

type AuditorProviderConfig = z.infer<typeof AuditorProvider>
type AuditorRouterStrategyConfig = z.infer<typeof AuditorRouterStrategy>
type AuditorConfigValue = z.infer<typeof AuditorConfig>
type AuditorRouterConfigValue = z.infer<typeof AuditorRouterConfig>

export interface ResolveAuditorOptions {
  config: UnlighthouseConfig
  /** Optional logger for tagged sub-auditors. */
  logger?: Logger
  /** Host-resolved chrome-launcher flags; core never reads the environment. */
  chromeFlags?: string[]
  env?: NodeJS.ProcessEnv
  /** Optional crawler HTML prefetch cache shared with riplh auditors. */
  prefetchCache?: HtmlPrefetchCache
}

function withTag(logger: Logger | undefined, tag: string): Logger | undefined {
  return logger?.withTag(tag) ?? logger
}

function resolveLighthouseFlags(value: unknown): UnlighthouseOptions['lighthouseFlags'] | undefined {
  return value && typeof value === 'object'
    ? value as UnlighthouseOptions['lighthouseFlags']
    : undefined
}

function resolveIndexedDbSeed(value: unknown): UnlighthouseOptions['indexedDb'] | undefined {
  return value && typeof value === 'object'
    ? value as UnlighthouseOptions['indexedDb']
    : undefined
}

function buildSingle(p: AuditorProviderConfig, opts: ResolveAuditorOptions): Auditor {
  const logger = withTag(opts.logger, `auditors/${p.name}`)
  switch (p.name) {
    case 'riplh': {
      const rawFlags = p.lighthouseOptions ?? opts.config.lighthouseOptions
      const flags = rawFlags && typeof rawFlags === 'object'
        ? rawFlags as Record<string, unknown>
        : undefined
      if (Array.isArray(flags?.plugins) && flags.plugins.length > 0)
        logger?.warn?.('The riplh auditor does not run Lighthouse plugins. Use --auditor local to run lighthouseOptions.plugins.')
      const indexedDb = resolveIndexedDbSeed(opts.config.indexedDb)
      return createRiplhAuditor({
        layer: p.layer,
        scriptDiffThreshold: p.scriptDiffThreshold,
        maxBrowserRunsPerOrigin: p.maxBrowserRunsPerOrigin,
        executablePath: p.executablePath,
        resolveExecutablePath: () => resolveChromeExecutablePath({
          executablePath: p.executablePath,
          chrome: opts.config.chrome,
          env: opts.env,
          logger,
        }),
        browserWSEndpoint: p.browserWSEndpoint,
        site: opts.config.site,
        auth: opts.config.auth,
        cookies: opts.config.cookies,
        extraHeaders: opts.config.extraHeaders,
        localStorage: opts.config.localStorage,
        sessionStorage: opts.config.sessionStorage,
        indexedDb,
        userAgent: opts.config.userAgent,
        chromeFlags: opts.chromeFlags,
        defaults: flags
          ? { lighthouseFlags: flags }
          : undefined,
        perfConcurrency: opts.config.scanner?.perfConcurrency,
        prefetchCache: opts.prefetchCache,
        logger,
      })
    }
    case 'local': {
      // `lighthouseOptions` are Lighthouse `Flags` (e.g. onlyCategories, throttling).
      // Pass as `lighthouseFlags`; `createLocalProvider` builds the config via
      // `resolveLighthouseConfig` (extends `lighthouse:default`, supplies artifacts).
      const flags = resolveLighthouseFlags(p.lighthouseOptions ?? opts.config.lighthouseOptions)
      // Web-storage seeding (#292): pre-authenticate token/session-gated pages by
      // injecting localStorage/sessionStorage before each audited page loads.
      const localStorage = opts.config.localStorage
      const sessionStorage = opts.config.sessionStorage
      const indexedDb = resolveIndexedDbSeed(opts.config.indexedDb)
      const chromeFlags = opts.chromeFlags
      const hasStorage = !!(localStorage && Object.keys(localStorage).length)
        || !!(sessionStorage && Object.keys(sessionStorage).length)
        || !!(indexedDb && Object.keys(indexedDb).length)
      return createLocalAuditor({
        loadRuntime: createLighthouseLoader({
          logger,
          env: opts.env,
          chrome: opts.config.chrome,
          local: true,
        }),
        defaults: (flags || hasStorage || chromeFlags?.length)
          ? {
              ...(flags
                ? { lighthouseFlags: flags }
                : {}),
              ...(chromeFlags?.length
                ? {
                    launchOptions: { chromeFlags },
                  }
                : {}),
              ...(localStorage
                ? { localStorage }
                : {}),
              ...(sessionStorage
                ? { sessionStorage }
                : {}),
              ...(indexedDb
                ? { indexedDb }
                : {}),
            }
          : undefined,
        logger,
        // D-042: serial perf lane by default; `parallel` opts into contended
        // perf and flips `reliablePerfScores` false inside the auditor.
        perfConcurrency: opts.config.scanner?.perfConcurrency,
      })
    }
    case 'psi':
      return createPsiAuditor({ apiKey: p.apiKey, logger })
    case 'crux':
      return createCruxAuditor({
        apiKey: p.apiKey || resolveCruxApiKey(opts.config, opts.env) || '',
        logger,
      })
    case 'dataforseo':
      return createDataForSeoAuditor({ username: p.login, password: p.password, logger })
    case 'mock':
      return createMockAuditor({ logger })
    case 'cdp-connect':
      return createCdpConnectAuditor({
        browserWSEndpoint: p.browserWSEndpoint,
        headers: p.headers,
        logger,
        loadRuntime: createLighthouseLoader({ logger, env: opts.env }),
      })
  }
}

// Strategy → PickFn. `weighted` and `rate-limited` read their per-provider
// knobs from `router.weights` / `router.rates`; unconfigured providers
// degrade to a permissive default (`weighted` falls through to the first
// auditor when all weights are 0; `rate-limited` always allows when no
// bucket is declared). `fallback` is NOT a PickFn — it needs to observe
// audit errors. Composed via `fallbackAuditor` in `resolveAuditor` instead.
function pickerFor(
  strategy: Exclude<AuditorRouterStrategyConfig, 'fallback'>,
  router: AuditorRouterConfigValue | undefined,
): PickFn {
  switch (strategy) {
    case 'round-robin':
      return roundRobinPick()
    case 'weighted':
      // Defaults to 1 per provider when no weights are declared so the
      // strategy degrades to round-robin-ish random — better than
      // collapsing to a single provider.
      return weightedPick(router?.weights ?? {})
    case 'rate-limited': {
      // One RateLimiter per resolver (shared across all audit calls in the
      // process). Providers without a `rates` entry stay permissive — the
      // limiter allows unknown bucket names.
      const limiter = createUnstorageRateLimiter({ rules: router?.rates ?? {} })
      return rateLimitedPick(limiter)
    }
  }
}

/**
 * Resolve an `Auditor` from `UnlighthouseConfig`. Single-provider configs map
 * 1:1 to a factory; router configs compose providers through `routeAuditors`
 * (or `fallbackAuditor` for the chain-on-error strategy).
 */
export function resolveAuditor(opts: ResolveAuditorOptions): Auditor {
  const cfg: AuditorConfigValue = opts.config.auditor ?? { name: 'riplh' }

  // Router / split forms — discriminated by presence of `strategy`.
  if ('strategy' in cfg) {
    // D-041: category-split distribution — assignments map, not a provider list.
    if (cfg.strategy === 'split') {
      const assignments: CategoryAssignments = {}
      for (const [category, provider] of Object.entries(cfg.assignments)) {
        assignments[category as keyof CategoryAssignments] = {
          name: provider.name,
          auditor: buildSingle(provider, opts),
        }
      }
      return splitCategoriesAuditor({ assignments })
    }
    const auditors: NamedAuditor[] = cfg.providers.map((p: AuditorProviderConfig) => ({
      name: p.name,
      auditor: buildSingle(p, opts),
    }))
    if (cfg.strategy === 'fallback')
      return fallbackAuditor(auditors)
    return routeAuditors({
      auditors,
      pick: pickerFor(cfg.strategy, cfg.router),
    })
  }

  return buildSingle(cfg, opts)
}
