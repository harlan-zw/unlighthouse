// D-033: the CLI is the third projection of the command registry (alongside
// HTTP + MCP). The root command keeps the v0 ergonomic entry
// (`unlighthouse --site x.com` = scan + dashboard); every registry command is
// projected as a citty subcommand by `projectCliCommands`.
//
// The root flag surface is byte-compatible with the previous cac program: same
// kebab flags, same effects. Parse differences are isolated to `rootArgsToOptions`
// which reproduces cac's parsed `CliOptions` shape (camelCase keys, numeric
// `samples`, `--no-cache` -> `cache:false`).

import type { ArgsDef, CommandDef } from 'citty'
import type { CliProjectionOptions } from './project'
import type { CliOptions } from './types'
import { defineCommand, parseArgs } from 'citty'
import { projectCliCommands } from './project'
import { createSkillSubcommand } from './skill'

// Root flags — descriptions mirror the previous cac `--help` verbatim so the
// documented surface does not change. Keys are kebab (the CLI flag), mapped to
// camelCase `CliOptions` in `rootArgsToOptions`.
export const ROOT_ARGS: ArgsDef = {
  'root': { type: 'string', description: 'Working directory for reading config and sampling routes.' },
  'config-file': { type: 'string', description: 'Path to config file.' },
  'output-path': { type: 'string', description: 'Directory to save dashboard files and reports.' },
  'cache': {
    type: 'boolean',
    description: 'Enable result caching (default).',
    negativeDescription: 'Disable result caching.',
  },
  'desktop': { type: 'boolean', description: 'Simulate desktop device.' },
  'mobile': { type: 'boolean', description: 'Simulate mobile device.' },
  'device': { type: 'string', description: 'Devices to audit (comma-separated): mobile, desktop, or mobile,desktop.' },
  'site': { type: 'string', description: 'Site URL to scan.' },
  'host': { type: 'string', description: 'Network host for the dashboard server. Defaults to 127.0.0.1; use 0.0.0.0 to expose.' },
  'user-agent': { type: 'string', description: 'User-Agent header sent on all requests.' },
  'auditor': { type: 'string', description: 'Audit backend: riplh (default), local (Chrome Lighthouse), psi, crux, or mock.' },
  'layer': { type: 'string', description: 'riplh execution layer: auto (default), static (no Chrome), escalate, or browser.' },
  'router-prefix': { type: 'string', description: 'URL path prefix for the dashboard and API.' },
  'sitemaps': { type: 'string', description: 'Comma-separated sitemap URLs to scan. Overrides sitemaps in robots.txt.' },
  'samples': { type: 'string', description: 'Number of audit samples to run per route.' },
  'throttle': { type: 'boolean', description: 'Enable network and CPU throttling.' },
  'enable-javascript': { type: 'boolean', description: 'Wait for JavaScript execution when inspecting HTML (useful for SPAs; off by default).' },
  'disable-javascript': { type: 'boolean', description: 'Skip waiting for JavaScript execution when inspecting HTML (default).' },
  'enable-i18n-pages': { type: 'boolean', description: 'Include localized (i18n) duplicate pages in the scan.' },
  'disable-i18n-pages': { type: 'boolean', description: 'Skip localized duplicate pages whose x-default link points elsewhere (default).' },
  'urls': { type: 'string', description: 'Comma-separated relative paths to scan. Disables link crawling.' },
  'exclude-urls': { type: 'string', description: 'Comma-separated path patterns (string or regex) to exclude.' },
  'include-urls': { type: 'string', description: 'Comma-separated path patterns (string or regex) to include.' },
  'disable-robots-txt': { type: 'boolean', description: 'Disable robots.txt crawling.' },
  'disable-sitemap': { type: 'boolean', description: 'Disable sitemap.xml crawling.' },
  'disable-dynamic-sampling': { type: 'boolean', description: 'Disable dynamic route sampling.' },
  'extra-headers': { type: 'string', description: 'Extra request headers (comma-separated). Example: --extra-headers foo=bar,bar=foo' },
  'cookies': { type: 'string', description: 'Request cookies (semicolon-separated). Example: --cookies foo=bar;bar=foo' },
  'auth': { type: 'string', description: 'Basic auth credentials. Example: --auth username:password' },
  'default-query-params': { type: 'string', description: 'Default query params (comma-separated). Example: --default-query-params foo=bar,bar=foo' },
  'debug': { type: 'boolean', alias: 'd', description: 'Enable debug logging.' },
  'history': { type: 'boolean', description: 'Start the dashboard in history-only mode without running a scan.' },
  'assert': { type: 'boolean', description: 'Evaluate CI assertions after the scan. Exits with code 1 on failure.' },
  'agent': {
    type: 'boolean',
    description: 'Emit machine-readable NDJSON output and error envelopes.',
    negativeDescription: 'Disable machine-readable NDJSON output even when stdout is not a TTY.',
  },
}

/**
 * Map citty-parsed root args to the `CliOptions` shape the previous cac program
 * produced (consumed by `pickOptions` / `parseDevices` / `validateOptions`).
 * `rawArgs` disambiguates `cache`: cac only set it when `--cache` / `--no-cache`
 * was passed, otherwise it stayed undefined (caching left to config defaults).
 */
export function rootArgsToOptions(args: Record<string, unknown>, rawArgs: string[]): CliOptions {
  const str = (k: string): string | undefined => (typeof args[k] === 'string' && args[k] !== ''
    ? args[k] as string
    : undefined)
  const bool = (k: string): boolean | undefined => {
    const definition = ROOT_ARGS[k]
    const alias = definition && 'alias' in definition
      ? definition.alias
      : undefined
    const supplied = rawArgs.some(arg => arg === `--${k}` || arg === `--no-${k}`
      || arg.startsWith(`--${k}=`) || (typeof alias === 'string' && arg === `-${alias}`))
    return supplied && typeof args[k] === 'boolean'
      ? args[k]
      : undefined
  }

  const samplesRaw = str('samples')

  const options: CliOptions = {
    root: str('root'),
    configFile: str('config-file'),
    outputPath: str('output-path') as CliOptions['outputPath'],
    cache: bool('cache'),
    desktop: bool('desktop'),
    mobile: bool('mobile'),
    device: str('device'),
    site: str('site'),
    host: str('host'),
    userAgent: str('user-agent'),
    auditor: str('auditor'),
    layer: str('layer'),
    routerPrefix: str('router-prefix'),
    sitemaps: str('sitemaps'),
    samples: samplesRaw != null
      ? Number(samplesRaw)
      : undefined,
    throttle: bool('throttle'),
    enableJavascript: bool('enable-javascript'),
    disableJavascript: bool('disable-javascript'),
    enableI18nPages: bool('enable-i18n-pages'),
    disableI18nPages: bool('disable-i18n-pages'),
    urls: str('urls'),
    excludeUrls: str('exclude-urls'),
    includeUrls: str('include-urls'),
    disableRobotsTxt: bool('disable-robots-txt'),
    disableSitemap: bool('disable-sitemap'),
    disableDynamicSampling: bool('disable-dynamic-sampling'),
    extraHeaders: str('extra-headers'),
    cookies: str('cookies'),
    auth: str('auth'),
    defaultQueryParams: str('default-query-params'),
    debug: bool('debug'),
    history: bool('history'),
    assert: bool('assert'),
  } as CliOptions
  return options
}

/** Parse a root-command argv into `CliOptions` (citty parse + cac-compatible mapping). Used by the parity test. */
export function parseRootArgs(rawArgs: string[]): CliOptions {
  return rootArgsToOptions(parseArgs(rawArgs, ROOT_ARGS) as Record<string, unknown>, rawArgs)
}

export interface BuildCliDeps {
  version: string
  /** Root command runtime: scan + dashboard (or dashboard-only). Owns the h3 server + lifecycle. */
  runRoot: (options: CliOptions, rawArgs: string[]) => Promise<void>
  /** Registry projection wiring (handlers + per-invocation ctx + output). */
  projection: CliProjectionOptions
  /** Raw argv (without node/script). Defaults to `process.argv.slice(2)`. */
  argv?: string[]
  /** Machine-readable output mode for non-projected local subcommands (e.g. `skill`). */
  agentMode?: boolean
  /** Process environment for local subcommands. */
  env?: NodeJS.ProcessEnv
}

/** Long/short flag key from a raw token: `--site` → `site`, `--device=x` → `device`, `-d` → `d`. */
function flagKey(token: string): string {
  return token.replace(/^--?/, '').split('=')[0] ?? ''
}

/**
 * Whether this invocation is subcommand-shaped. citty (0.1.6) resolves a
 * subcommand from the FIRST non-dash token in rawArgs without accounting for
 * flag values, so `unlighthouse --site example.com` would read `example.com`
 * (the `--site` value) as a command name and die with "Unknown command".
 *
 * We walk the args value-aware: a string/number flag consumes the following
 * token, so it is not a positional. The first token that is neither a flag nor
 * a consumed flag-value is a real positional — a subcommand. Attach subCommands
 * then (the canonical `unlighthouse scan start ...`, and pure-flag `--help` /
 * `--version` which have no positional so still list commands). A flags-only
 * scan invocation (`--site example.com`) resolves to the root command.
 *
 * A misplaced subcommand after a value flag (`--site x manifest`) still counts
 * as subcommand-shaped, so citty errors loudly instead of silently running a
 * root scan and leaving a dashboard server listening.
 */
export function isSubcommandInvocation(argv: string[], argSpec: ArgsDef = ROOT_ARGS): boolean {
  for (let i = 0; i < argv.length; i++) {
    const token = argv[i]
    if (token == null)
      continue
    if (!token.startsWith('-'))
      return true // a real positional survived the value-aware walk → subcommand-shaped
    const spec = argSpec[flagKey(token)]
    const takesValue = spec != null && spec.type !== 'boolean'
    const next = argv[i + 1]
    if (takesValue && !token.includes('=') && next != null && !next.startsWith('-'))
      i++ // skip the flag's value so it is not mistaken for a positional
  }
  // No real positional. Attach subCommands only when there is no non-dash token
  // at all (`--help` / `--version` / empty still list commands); a flags-only
  // scan invocation (`--site example.com`, whose value is the only non-dash
  // token) must detach so citty does not read the value as a command name.
  return !argv.some(a => !a.startsWith('-'))
}

/** Build the citty main command: root scan entry + projected subcommands. */
export function buildCli(deps: BuildCliDeps): CommandDef {
  const { subCommands } = projectCliCommands(deps.projection)
  const allSubCommands: Record<string, CommandDef> = {
    ...subCommands,
    skill: createSkillSubcommand({
      agentMode: deps.agentMode,
      env: deps.env,
    }),
  }
  const argv = deps.argv ?? process.argv.slice(2)
  const subcommandMode = isSubcommandInvocation(argv)
  const hasPositionalSubcommand = subcommandMode && argv.some(a => !a.startsWith('-'))
  return defineCommand({
    meta: {
      name: 'unlighthouse',
      version: deps.version,
      description: 'Scan an entire site and run Web Vitals, accessibility, SEO, and agentic audits.',
    },
    args: ROOT_ARGS,
    subCommands: subcommandMode
      ? allSubCommands
      : undefined,
    async run({ args, rawArgs }) {
      // citty invokes the parent command's `run` after a subcommand completes
      // unless the subcommand exits the process. Never fall through to root scan.
      if (hasPositionalSubcommand)
        return
      await deps.runRoot(rootArgsToOptions(args as Record<string, unknown>, rawArgs), rawArgs)
    },
  })
}
