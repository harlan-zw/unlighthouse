import type { Flags } from 'lighthouse'

/**
 * Lighthouse `Flags`, owned here so that a project without `lighthouse` still
 * gets checked options. An unresolved import would turn them into `any`.
 */
export interface LighthouseFlags {
  port?: number
  hostname?: string
  logLevel?: 'silent' | 'error' | 'warn' | 'info' | 'verbose'
  /** Path to a Lighthouse config JSON file. */
  configPath?: string
  plugins?: string[]
  output?: OutputMode | OutputMode[]
  locale?: Locale
  /** Milliseconds to wait for the first content. The run fails after it. */
  maxWaitForFcp?: number
  /** Milliseconds to wait for the page to load. */
  maxWaitForLoad?: number
  blockedUrlPatterns?: string[] | null
  additionalTraceCategories?: string | null
  auditMode?: boolean | string
  gatherMode?: boolean | string
  disableStorageReset?: boolean
  clearStorageTypes?: StorageType[]
  debugNavigation?: boolean
  skipAboutBlank?: boolean
  usePassiveGathering?: boolean
  formFactor?: 'mobile' | 'desktop'
  screenEmulation?: {
    width?: number
    height?: number
    deviceScaleFactor?: number
    mobile?: boolean
    disabled?: boolean
  }
  /** `false` keeps the user agent of the host. `true` uses the Lighthouse default. */
  emulatedUserAgent?: string | boolean
  throttlingMethod?: 'devtools' | 'simulate' | 'provided'
  throttling?: {
    rttMs?: number
    throughputKbps?: number
    requestLatencyMs?: number
    downloadThroughputKbps?: number
    uploadThroughputKbps?: number
    cpuSlowdownMultiplier?: number
  }
  onlyAudits?: string[] | null
  onlyCategories?: string[] | null
  skipAudits?: string[] | null
  extraHeaders?: Record<string, string> | null
  channel?: string
  precomputedLanternData?: {
    additionalRttByOrigin: Record<string, number>
    serverResponseTimeByOrigin: Record<string, number>
  } | null
  pauseAfterFcpMs?: number
  pauseAfterLoadMs?: number
  networkQuietThresholdMs?: number
  cpuQuietThresholdMs?: number
  blankPage?: string
  disableFullPageScreenshot?: boolean
  ignoreStatusCode?: boolean
}

type OutputMode = 'json' | 'html' | 'csv'
type StorageType = 'cookies' | 'file_systems' | 'indexeddb' | 'local_storage' | 'shader_cache' | 'websql' | 'service_workers' | 'cache_storage' | 'storage_buckets' | 'all' | 'other'
type Locale = 'ar' | 'ar-XB' | 'bg' | 'ca' | 'cs' | 'da' | 'de' | 'el' | 'en' | 'en-AU' | 'en-GB' | 'en-IE' | 'en-IN' | 'en-SG' | 'en-US' | 'en-XA' | 'en-XL' | 'en-ZA' | 'es' | 'es-419' | 'es-AR' | 'es-BO' | 'es-BR' | 'es-BZ' | 'es-CL' | 'es-CO' | 'es-CR' | 'es-CU' | 'es-DO' | 'es-EC' | 'es-GT' | 'es-HN' | 'es-MX' | 'es-NI' | 'es-PA' | 'es-PE' | 'es-PR' | 'es-PY' | 'es-SV' | 'es-US' | 'es-UY' | 'es-VE' | 'fi' | 'fil' | 'fr' | 'gsw' | 'he' | 'hi' | 'hr' | 'hu' | 'id' | 'in' | 'it' | 'iw' | 'ja' | 'ko' | 'lt' | 'lv' | 'mo' | 'nb' | 'nl' | 'no' | 'pl' | 'pt' | 'pt-PT' | 'ro' | 'ru' | 'sk' | 'sl' | 'sr' | 'sr-Latn' | 'sv' | 'ta' | 'te' | 'th' | 'tl' | 'tr' | 'uk' | 'vi' | 'zh' | 'zh-HK' | 'zh-TW'

// Typecheck fails here when the installed Lighthouse adds, drops or changes a flag.
type Assert<T extends true> = T
type Same<A, B> = [A] extends [B] ? [B] extends [A] ? true : false : false
type _MatchesLighthouse = Assert<Same<Required<LighthouseFlags>, Required<Flags>>>
