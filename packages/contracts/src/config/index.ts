// UnlighthouseConfig schema — validation only.
// See v1.md §"Cross-cutting concerns" → Config: validation, and D-011:
//   "defu owns merging. Zod schemas have NO `.default()`. The schema validates
//    the post-merge config; defaults live in a literal `defaultConfig` const."

import { z } from 'zod'
import { AssertionSchema, CategorySchema, DeviceSchema, UrlSchema } from '../types/atoms'

// Lighthouse audit categories budget — number 1..100 OR per-category map.
const Budget = z.union([
  z.number().int().min(1).max(100),
  z.partialRecord(CategorySchema, z.number().int().min(1).max(100)),
])

const ReporterConfig = z.object({
  // Column definitions can contain Vue components, like client.columns.
  columns: z.unknown().optional(),
  lhciHost: z.string().optional(),
  lhciBuildToken: z.string().optional(),
  lhciAuth: z.string().optional(),
})

const Cookie = z
  .object({
    name: z.string(),
    value: z.string(),
  })
  .catchall(z.string())

const AuthOptions = z.union([
  z.literal(false),
  z.object({
    username: z.string(),
    password: z.string(),
  }),
])

const CiBuild = z.object({
  branch: z.string().optional(),
  commit: z.string().optional(),
  commitMessage: z.string().optional(),
})

// Comparison thresholds: keys are MetricName values + category score names.
const ComparisonThresholdKey = z.enum([
  'lcp',
  'cls',
  'tbt',
  'fcp',
  'si',
  'ttfb',
  'inp',
  'performance',
  'accessibility',
  'bestPractices',
  'best-practices',
  'seo',
  'agentic-browsing',
])

const ComparisonConfig = z.object({
  enabled: z.boolean().optional(),
  thresholds: z.partialRecord(ComparisonThresholdKey, z.number()).optional(),
})

const CiConfig = z.object({
  budget: Budget.optional(),
  buildStatic: z.boolean().optional(),
  reporter: z
    .union([
      z.enum([
        'jsonSimple',
        'json',
        'jsonExpanded',
        'csvSimple',
        'csv',
        'csvExpanded',
        'ndjson',
        'agentSummary',
        'lighthouseServer',
      ]),
      z.literal(false),
    ])
    .optional(),
  reporterConfig: ReporterConfig.optional(),
  assertions: z.array(AssertionSchema).optional(),
  build: CiBuild.optional(),
  comparison: ComparisonConfig.optional(),
})

const DiscoveryOptions = z.union([
  z.literal(false),
  z.object({
    pagesDir: z.string(),
    supportedExtensions: z.array(z.string()),
  }),
])

// D-039: framework page-file scan → seeds + a routeName matcher. Node-only at
// runtime (the adapter lives behind `@unlighthouse/core/seeds/route-definitions`),
// but the config shape is contract-level so hosts can accept it. `.default()`-free
// per D-011; imperative resolution (absolute pagesDir, framework default
// extensions) lives in the host's `config/resolve.ts`.
const RouteDefinitionsConfig = z.object({
  // Directory of framework page files to scan, relative to `root` or absolute.
  pagesDir: z.string(),
  // File-convention framework. Determines how file paths map to route templates.
  framework: z.enum(['nuxt', 'next']).optional(),
  // Page file extensions (no leading dot). Defaults per framework when omitted.
  extensions: z.array(z.string()).optional(),
})

// D-044: scan-history retention. All fields optional; absent means the
// dimension is unbounded ("keep everything"). Imperative defaults live in the
// host, not here (D-011/D-020 keep the Zod schema `.default()`-free). Retention
// is a typed decision, not accumulation-by-omission.
const RetentionConfig = z.object({
  /** Keep at most this many scans per site; oldest beyond the cap are pruned. Unlimited when omitted. */
  maxScansPerSite: z.number().int().positive().optional(),
  /** Prune scans whose `startedAt` is older than this many days. Unlimited when omitted. */
  maxAgeDays: z.number().int().positive().optional(),
  /** When true, scans referenced as a comparison baseline are never pruned. */
  keepCiBaselines: z.boolean().optional(),
})

const ScannerConfig = z.object({
  mode: z.enum(['site', 'page']).optional(),
  customSampling: z.record(z.string(), z.unknown()).optional(),
  ignoreI18nPages: z.boolean().optional(),
  maxRoutes: z.union([
    z.number().int().positive(),
    z.literal(false),
  ]).optional(),
  include: z.array(z.union([
    z.string(),
    z.instanceof(RegExp),
  ])).optional(),
  exclude: z.array(z.union([
    z.string(),
    z.instanceof(RegExp),
  ])).optional(),
  skipJavascript: z.boolean().optional(),
  samples: z.number().int().min(1).max(10).optional(),
  throttle: z.boolean().optional(),
  /**
   * D-042: how perf-category audits share the local audit pool.
   * - `serial` (imperative default): perf audits run one-at-a-time even when the
   *   pool has >1 worker, so CPU contention never contaminates TBT/LCP/SI.
   *   Non-perf categories still sweep in parallel (via the split auditor).
   * - `parallel`: keep perf audits parallel for throughput; the local auditor
   *   then reports `reliablePerfScores: false` (contended scores are not
   *   trustworthy). It is impossible to have parallel perf AND reliable scores.
   * Default lives in the local auditor (D-020: no schema `.default()`).
   */
  perfConcurrency: z.enum(['serial', 'parallel']).optional(),
  crawler: z.boolean().optional(),
  dynamicSampling: z.union([
    z.number().int().positive(),
    z.literal(false),
  ]).optional(),
  sitemap: z.union([
    z.boolean(),
    z.array(z.string()),
  ]).optional(),
  robotsTxt: z.boolean().optional(),
  device: z.union([
    DeviceSchema,
    z.literal(false),
  ]).optional(),
})

const ClientConfig = z.object({
  groupRoutesKey: z.string().optional(),
  // columns config opaque to validation — it carries Vue component thunks
  columns: z.unknown().optional(),
})

const ChromeConfig = z.object({
  useSystem: z.boolean().optional(),
  useDownloadFallback: z.boolean().optional(),
  downloadFallbackVersion: z.union([
    z.string(),
    z.number(),
  ]).optional(),
  downloadFallbackCacheDir: z.string().optional(),
})

const ServerConfig = z
  .object({
    open: z.boolean().optional(),
  })
  .catchall(z.unknown())

// Auditor provider — one entry per supported backend (D-021).
const AuditorProvider = z.discriminatedUnion('name', [
  z.object({
    name: z.literal('riplh'),
    layer: z.enum([
      'auto',
      'static',
      'escalate',
      'browser',
    ]).optional(),
    /** Maximum script difference for browser result reuse. Lower values require a closer match. Defaults to 0.35. */
    scriptDiffThreshold: z.number().min(0).max(1).optional(),
    /**
     * Set a fixed Chrome visit budget per origin and device in auto mode.
     * The default starts at four and can grow to eight when scores vary.
     * Pages that require Chrome can exceed this budget.
     */
    maxBrowserRunsPerOrigin: z.number().int().positive().optional(),
    executablePath: z.string().optional(),
    browserWSEndpoint: z.string().optional(),
    lighthouseOptions: z.unknown().optional(),
  }),
  z.object({
    name: z.literal('local'),
    lighthouseOptions: z.unknown().optional(),
  }),
  z.object({
    name: z.literal('psi'),
    apiKey: z.string(),
  }),
  z.object({
    name: z.literal('crux'),
    apiKey: z.string().optional(),
  }),
  z.object({
    name: z.literal('dataforseo'),
    login: z.string(),
    password: z.string(),
  }),
  z.object({
    name: z.literal('mock'),
  }),
  z.object({
    name: z.literal('cdp-connect'),
    browserWSEndpoint: z.string(),
    headers: z.record(z.string(), z.string()).optional(),
  }),
])

const AuditorRouterStrategy = z.enum([
  'round-robin',
  'weighted',
  'fallback',
  'rate-limited',
])

// Per-provider routing knobs. `weights` only applies under `weighted`,
// `rates` only under `rate-limited`; the other strategies ignore both.
// Keys are provider names (`'local'` / `'psi'` / `'crux'` / …) so multi-
// `psi`-key setups need to wrap each in `cdp-connect` aliases.
const AuditorRouterConfig = z.object({
  /** Weighted strategy: how often each provider gets picked. Defaults to 1. */
  weights: z.record(z.string(), z.number().nonnegative()).optional(),
  /**
   * Rate-limited strategy: token-bucket per provider.
   * - `capacity`: bucket size (max in-flight + queued)
   * - `refillPerSec`: tokens added per second
   * The pick fails over to the next provider when a bucket is empty.
   */
  rates: z.record(z.string(), z.object({
    capacity: z.number().int().positive(),
    refillPerSec: z.number().positive(),
  })).optional(),
})

// D-041: category-split distribution. Each Lighthouse category is assigned to a
// provider; `splitCategoriesAuditor` fans the categories out and merges the
// disjoint results (e.g. perf from `local`, everything else from `psi`).
const AuditorSplitConfig = z.object({
  strategy: z.literal('split'),
  assignments: z.record(
    z.enum([
      'performance',
      'accessibility',
      'seo',
      'best-practices',
      'agentic-browsing',
    ]),
    AuditorProvider,
  ),
})

// Single provider, a router across many, or a category split.
const AuditorConfig = z.union([
  AuditorProvider,
  z.object({
    strategy: AuditorRouterStrategy,
    providers: z.array(AuditorProvider).min(1),
    /** Per-strategy knobs. Optional; defaults to permissive behaviour. */
    router: AuditorRouterConfig.optional(),
  }),
  AuditorSplitConfig,
])

/**
 * UnlighthouseConfig — the resolved, host-supplied configuration consumed by
 * `createUnlighthouseCore({ config })`. All fields optional; defu merges the
 * user file → env → CLI flags → call args (D-011), then the schema validates.
 *
 * Throws `UnlighthouseError({ code: 'CONFIG_INVALID' })` on validation failure.
 */
const UnlighthouseConfigSchema = z.object({
  site: z.union([
    UrlSchema,
    z.string(),
  ]).optional(),
  googleApiKey: z.string().optional(),
  root: z.string().optional(),
  cache: z.boolean().optional(),
  auth: AuthOptions.optional(),
  cookies: z.union([
    z.literal(false),
    z.array(Cookie),
  ]).optional(),
  localStorage: z.record(z.string(), z.unknown()).optional(),
  sessionStorage: z.record(z.string(), z.unknown()).optional(),
  // IndexedDB seed: { [dbName]: { version?, stores: { [store]: { keyPath?, autoIncrement?, records } } } }.
  // Best-effort pre-auth for IndexedDB-gated apps (#216); the store schema must match the page's.
  indexedDb: z.record(z.string(), z.unknown()).optional(),
  extraHeaders: z.union([
    z.literal(false),
    z.record(z.string(), z.string()),
  ]).optional(),
  userAgent: z.string().optional(),
  defaultQueryParams: z
    .union([
      z.literal(false),
      z.record(z.string(), z.unknown()),
    ])
    .optional(),
  configFile: z.string().optional(),
  outputPath: z.string().optional(),
  debug: z.boolean().optional(),
  routerPrefix: z.string().optional(),
  apiPrefix: z.string().optional(),
  server: ServerConfig.optional(),
  // `urls` may be an array OR a zero-arg function — function bodies are
  // opaque to validation, so we accept any callable here.
  urls: z.union([
    z.array(z.string()),
    z.custom<() => unknown>(v => typeof v === 'function'),
  ]).optional(),
  ci: CiConfig.optional(),
  client: ClientConfig.optional(),
  discovery: DiscoveryOptions.optional(),
  routeDefinitions: RouteDefinitionsConfig.optional(),
  scanner: ScannerConfig.optional(),
  // Lighthouse + puppeteer options pass-through; opaque to validation.
  lighthouseOptions: z.record(z.string(), z.unknown()).optional(),
  puppeteerOptions: z.record(z.string(), z.unknown()).optional(),
  chrome: ChromeConfig.optional(),
  auditor: AuditorConfig.optional(),
  // D-044: retention policy. Defaults are unlimited (by omission) — see the host
  // for the imperative default; the schema stays `.default()`-free.
  retention: RetentionConfig.optional(),
})

export type UnlighthouseConfig = z.infer<typeof UnlighthouseConfigSchema>
export { UnlighthouseConfigSchema }

/**
 * Host-agnostic defaults — D-011: defu merges, schema validates.
 * Ported from `packages/unlighthouse/src/constants.ts → defaultConfig`,
 * trimmed to fields representable without runtime host info.
 */
export const defaultConfig: UnlighthouseConfig = {
  site: '',
  outputPath: '.unlighthouse',
  routerPrefix: '/',
  apiPrefix: '/api',
  cache: true,
  debug: false,
  scanner: {
    samples: 1,
    throttle: true,
    device: 'mobile',
    maxRoutes: 200,
  },
  lighthouseOptions: {},
  discovery: {
    pagesDir: 'pages',
    supportedExtensions: ['vue', 'md'],
  },
  client: {},
  auditor: { name: 'riplh' },
}

// Re-exports for direct use by command schemas / preset config layers.
export {
  AuditorConfig,
  AuditorProvider,
  AuditorRouterConfig,
  AuditorRouterStrategy,
  AuthOptions,
  Budget,
  ChromeConfig,
  CiBuild,
  CiConfig,
  ComparisonConfig,
  ComparisonThresholdKey,
  DiscoveryOptions,
  RetentionConfig,
  RouteDefinitionsConfig,
  ScannerConfig,
}
