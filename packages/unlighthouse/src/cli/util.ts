import type { Device, DeviceMatrix, Logger } from '@unlighthouse/contracts'
import type { ResolvedUserConfig, UserConfig } from '../index.ts'
import type { CiOptions, CliOptions } from './types'
import { URL } from 'node:url'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { isDevice, normaliseDeviceMatrix } from '@unlighthouse/contracts/types/atoms'
import { defu } from 'defu'
import { fetchUrlRaw, normaliseHost } from '../index.ts'

const VALID_DEVICES: readonly Device[] = ['mobile', 'desktop']
const VALID_AUDITORS = [
  'riplh',
  'local',
  'psi',
  'crux',
  'mock',
] as const
const VALID_RIPLH_LAYERS = [
  'auto',
  'static',
  'escalate',
  'browser',
] as const
type CliAuditorName = (typeof VALID_AUDITORS)[number]
type CliRiplhLayer = (typeof VALID_RIPLH_LAYERS)[number]

/**
 * Resolve the Google / CrUX API key from environment variables or config so
 * the `crux` Check, `--auditor crux`, and post-scan `scan_crux` history share
 * one credential chain instead of three divergent keys.
 */
export function resolveCruxApiKey(
  config?: { googleApiKey?: string } | null,
  env: NodeJS.ProcessEnv = process.env,
): string | undefined {
  return config?.googleApiKey
    || env.CRUX_API_KEY
    || env.UNLIGHTHOUSE_GOOGLE_API_KEY
    || env.GOOGLE_API_KEY
    || undefined
}

export function parseAuditorOverride(
  auditor: string | undefined,
  layer: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): UserConfig['auditor'] | undefined {
  if (!auditor && !layer)
    return undefined

  let name: CliAuditorName = 'riplh'
  if (auditor !== undefined) {
    if (!(VALID_AUDITORS as readonly string[]).includes(auditor)) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: `Invalid --auditor value "${auditor}". Expected one of: ${VALID_AUDITORS.join(', ')}.`,
      })
    }
    name = auditor as CliAuditorName
  }

  let parsedLayer: CliRiplhLayer | undefined
  if (layer !== undefined) {
    if (!(VALID_RIPLH_LAYERS as readonly string[]).includes(layer)) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: `Invalid --layer value "${layer}". Expected one of: ${VALID_RIPLH_LAYERS.join(', ')}.`,
      })
    }
    if (name !== 'riplh') {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: `--layer is only supported with --auditor riplh (got --auditor ${name}).`,
      })
    }
    parsedLayer = layer as CliRiplhLayer
  }

  switch (name) {
    case 'riplh':
      return parsedLayer
        ? { name: 'riplh', layer: parsedLayer }
        : { name: 'riplh' }
    case 'local':
      return { name: 'local' }
    case 'mock':
      return { name: 'mock' }
    case 'crux': {
      const apiKey = resolveCruxApiKey(undefined, env)
      return {
        name: 'crux',
        ...(apiKey
          ? { apiKey }
          : {}),
      }
    }
    case 'psi': {
      const apiKey = env.UNLIGHTHOUSE_GOOGLE_API_KEY || env.GOOGLE_API_KEY
      if (!apiKey) {
        throw new UnlighthouseError({
          code: ErrorCodes.INPUT_INVALID,
          message: 'Using --auditor psi requires GOOGLE_API_KEY or UNLIGHTHOUSE_GOOGLE_API_KEY.',
        })
      }
      return { name: 'psi', apiKey }
    }
  }
}

export function resolveCiReporter(
  cliReporter: CiOptions['reporter'],
  configReporter: NonNullable<ResolvedUserConfig['ci']>['reporter'],
): Exclude<CiOptions['reporter'], 'false' | undefined> | false {
  if (cliReporter === false || cliReporter === 'false')
    return false
  return cliReporter ?? configReporter ?? 'jsonSimple'
}

function pickKeys<K extends string>(source: object, keys: readonly K[]): Partial<Record<K, unknown>> {
  const picked: Partial<Record<K, unknown>> = {}
  for (const key of keys) {
    if (key in source)
      picked[key] = (source as Record<K, unknown>)[key]
  }
  return picked
}

/**
 * Parse the `--device` CLI flag into a deduplicated ordered list. Accepts a
 * single value (`mobile`) or a comma-separated list (`mobile,desktop`).
 * When the flag is absent returns `undefined`. Throws `UnlighthouseError`
 * (`INPUT_INVALID`) on an invalid value so callers can format and exit cleanly.
 *
 * When both `--device` and one of `--mobile`/`--desktop` are supplied,
 * `--device` wins. When `--device` is absent the legacy `--mobile`/`--desktop`
 * booleans drive `scanner.device` exactly as before.
 */
export function parseDevices(options: CiOptions | CliOptions): DeviceMatrix | undefined {
  if (typeof options.device !== 'string' || options.device.trim() === '')
    return undefined
  const parts = options.device.split(',').map(s => s.trim()).filter(Boolean)
  if (parts.length === 0)
    return undefined
  const seen = new Set<Device>()
  const out: Device[] = []
  for (const part of parts) {
    if (!isDevice(part)) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: `Invalid --device value "${part}". Expected one of: ${VALID_DEVICES.join(', ')}, or a comma-separated list (e.g. "mobile,desktop").`,
      })
    }
    if (!seen.has(part)) {
      seen.add(part)
      out.push(part)
    }
  }
  return normaliseDeviceMatrix(out)
}

export async function validateHost(resolvedConfig: ResolvedUserConfig, logger?: Logger) {
  const site = resolvedConfig.site
  // site will not be set from integrations yet
  if (site) {
    // test HTTP response from site
    logger?.debug(`Checking site ${site}.`)
    const { valid, response, error, redirected, redirectUrl } = await fetchUrlRaw(site, resolvedConfig, { logger })
    if (!valid) {
      // something is wrong with the site, bail
      logOperationalWarn('host.site_validation_failed', error ?? null, {
        site,
        status: response?.status ?? null,
      }, logger)
      logger?.error('Site check failed. Proceeding; scan may fail.')
    }
    else if (response) {
      // change the URL to the redirect one, make sure it's not to a file (i.e /index.php)
      if (redirected && redirectUrl && !new URL(redirectUrl).pathname.split('/').pop()?.includes('.')) {
        logger?.success(`Site ${site} redirected to ${redirectUrl}. Using ${redirectUrl}.`)
        resolvedConfig.site = normaliseHost(redirectUrl).toString()
      }
      else {
        logger?.success(`Connected to ${site} (HTTP ${response.status}).`)
      }
    }
  }
}

export function isValidUrl(s: string) {
  try {
    const url = new URL(s)
    return !!url
  }
  catch (_err) {
    // CLI validation treats malformed URLs as invalid input.
    return false
  }
}

export function validateOptions(resolvedOptions: UserConfig) {
  if (!resolvedOptions.site && Array.isArray(resolvedOptions.urls) && resolvedOptions.urls.length)
    resolvedOptions.site = resolvedOptions.urls[0]
  if (!resolvedOptions.configFile && !resolvedOptions.site) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: 'Missing site URL. Pass --site <url> or set site in your config file.',
    })
  }

  if (resolvedOptions.site && !isValidUrl(resolvedOptions.site)) {
    throw new UnlighthouseError({
      code: ErrorCodes.INPUT_INVALID,
      message: 'Invalid site URL. Pass a valid URL with --site <url>.',
    })
  }

  if (resolvedOptions?.ci?.reporter === 'lighthouseServer') {
    if (!resolvedOptions?.ci?.reporterConfig?.lhciBuildToken) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: 'Missing Lighthouse CI build token. Pass --lhci-build-token <token>.',
      })
    }
    if (!resolvedOptions?.ci?.reporterConfig?.lhciHost) {
      throw new UnlighthouseError({
        code: ErrorCodes.INPUT_INVALID,
        message: 'Missing Lighthouse CI host URL. Pass --lhci-host <url>.',
      })
    }
  }
}

function splitOnce(value: string, separator: string): [string, string] {
  const index = value.indexOf(separator)
  return index < 0
    ? [value, '']
    : [
        value.slice(0, index),
        value.slice(index + separator.length),
      ]
}

export function pickOptions(options: CiOptions | CliOptions, env: NodeJS.ProcessEnv = process.env): UserConfig {
  const picked: Omit<UserConfig, 'site' | 'root'> = {
    scanner: {},
    urls: [],
  }
  const scanner: NonNullable<UserConfig['scanner']> = {}
  picked.scanner = scanner
  picked.urls = []

  // D-043: `--host` / UNLIGHTHOUSE_HOST override the loopback bind default.
  // defu deep-merges this over `server` defaults so port/open survive.
  const host = options.host ?? env.UNLIGHTHOUSE_HOST
  if (host) {
    picked.server = {
      ...(picked.server ?? {}),
      hostname: host,
    }
  }

  if (options.throttle !== undefined)
    scanner.throttle = options.throttle

  if (options.sitemaps) {
    scanner.sitemap = scanner.sitemap || []
    options.sitemaps.split(',').forEach((path) => {
      Array.isArray(scanner.sitemap) && scanner.sitemap.push(path)
    })
  }

  if (options.enableJavascript)
    scanner.skipJavascript = false

  else if (options.disableJavascript)
    scanner.skipJavascript = true

  if (options.samples)
    scanner.samples = options.samples

  if (options.enableI18nPages)
    scanner.ignoreI18nPages = false
  else if (options.disableI18nPages)
    scanner.ignoreI18nPages = true

  // `--device` wins over `--mobile`/`--desktop` (back-compat). For a
  // single-device list we set `scanner.device` directly. For a multi-device
  // list we still set `scanner.device` to the first (primary) device for
  // back-compat with adapters/UI reading `config.scanner.device`; the full
  // matrix is surfaced to `host.start()` via `parseDevices` in cli/ci.ts and
  // flows through `core.run({ overrides: { device } })`.
  const devices = parseDevices(options)
  if (devices && devices.length > 0)
    scanner.device = devices[0]
  else if (options.desktop)
    scanner.device = 'desktop'
  else if (options.mobile)
    scanner.device = 'mobile'

  if (options.disableRobotsTxt)
    scanner.robotsTxt = false

  if (options.disableSitemap)
    scanner.sitemap = false

  if (options.urls)
    picked.urls = options.urls.split(',')

  if (options.excludeUrls)
    scanner.exclude = options.excludeUrls.split(',')

  if (options.includeUrls)
    scanner.include = options.includeUrls.split(',')

  if (options.disableDynamicSampling)
    scanner.dynamicSampling = false

  if (options.auth) {
    const [username, password] = splitOnce(options.auth, ':')
    picked.auth = { username, password }
  }

  function splitNameValue(str: string) {
    const splitToken = str.match(/[=:]/)?.[0] ?? '='
    const [name, value] = splitOnce(str, splitToken)
    return { name: name || '', value: value || '' }
  }

  if (options.cookies)
    picked.cookies = options.cookies.split(';').map(splitNameValue)

  if (options.extraHeaders) {
    const extraHeaders: Record<string, string> = {}
    options.extraHeaders.split(',').forEach((header) => {
      const { name, value } = splitNameValue(header)
      extraHeaders[name] = value
    })
    picked.extraHeaders = extraHeaders
  }

  if (options.userAgent) {
    const extraHeaders = typeof picked.extraHeaders === 'object' && picked.extraHeaders
      ? picked.extraHeaders
      : {}
    extraHeaders['User-Agent'] = options.userAgent
    picked.extraHeaders = extraHeaders
    // set lighthouse
    picked.lighthouseOptions = picked.lighthouseOptions || {}
    picked.lighthouseOptions.emulatedUserAgent = options.userAgent
    // pupeteer will respect userAgent
    picked.userAgent = options.userAgent
  }

  if (options.defaultQueryParams) {
    const defaultQueryParams: Record<string, string> = {}
    options.defaultQueryParams.split(',').forEach((param) => {
      const { name, value } = splitNameValue(param)
      defaultQueryParams[name] = value
    })
    picked.defaultQueryParams = defaultQueryParams
  }

  const auditorOverride = parseAuditorOverride(options.auditor, options.layer, env)
  if (auditorOverride)
    picked.auditor = auditorOverride

  const config = pickKeys(options, [
    // root level options
    'samples',
    'site',
    'root',
    'configFile',
    'debug',
    'cache',
    'outputPath',
    'routerPrefix',
  ])
  return defu(
    config,
    picked,
  ) as UserConfig
}

export function pickCiOptions(options: CiOptions, env: NodeJS.ProcessEnv = process.env): UserConfig {
  const ci: NonNullable<UserConfig['ci']> = {}
  if (options.budget !== undefined)
    ci.budget = options.budget
  if (options.buildStatic !== undefined)
    ci.buildStatic = options.buildStatic
  if (options.reporter !== undefined) {
    ci.reporter = options.reporter === 'false'
      ? false
      : options.reporter
  }
  const reporterConfig = Object.fromEntries(Object.entries({
    lhciHost: options.lhciHost,
    lhciBuildToken: options.lhciBuildToken,
    lhciAuth: options.lhciAuth,
  }).filter(([, value]) => value !== undefined))
  if (Object.keys(reporterConfig).length)
    ci.reporterConfig = reporterConfig
  return {
    ...pickOptions(options, env),
    ci,
  }
}
