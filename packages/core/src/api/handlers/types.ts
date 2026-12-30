// Transport-agnostic handler types — projected to HTTP / MCP / CLI.
// See v1-tasks.md §v2 and v1.md §"API extraction".

import type {
  Auditor,
  StaticCategorySummary,
  Storage,
  UnlighthouseCore,
} from '@unlighthouse/contracts'
import type {
  Command,
  CommandInput,
  CommandName,
  CommandOutput,
  CommandRegistry,
} from '@unlighthouse/contracts/commands'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { PackRegistry } from '../../packs/index'

export interface AuditorInfo {
  name: string
  ok?: boolean
}

export type RouteAuditorOverride
  = | { name: 'riplh', layer?: 'auto' | 'static' | 'escalate' | 'browser' }
    | { name: 'local' }

export interface HandlerCtx {
  /** Core instance — projection layer calls `core.run()` / `core.session()`. */
  core: UnlighthouseCore
  /** Live auditor — used for single-URL rescans bypassing the crawler. */
  auditor: Auditor
  /** Optional host factory for per-route drill-down overrides (`route.rescan` with `auditor`/`layer`). */
  resolveAuditor?: (override: RouteAuditorOverride) => Auditor
  /** Storage adapter (drizzle / memory / d1+r2 / …). */
  storage: Storage
  /** Resolved + validated config. */
  config: UnlighthouseConfig
  /** Package version, surfaced by `manifest` + `health`. Host reads it from package.json once. */
  version: string
  /** Registry of mounted auditors (for `manifest` + `auditors.*`). */
  auditors?: {
    list: () => AuditorInfo[]
    test?: (name: string) => Promise<AuditorInfo>
  }
  /**
   * Pack registry (built-ins + host-supplied third-party packs) for `pack.*`.
   * When absent, handlers fall back to the built-in packs.
   */
  packs?: PackRegistry
  /**
   * Precomputed `scan.categories` summaries keyed by `${scanId}` and `${scanId}@${device}`
   * for offline static reports so `scan.summary` and `scan.categories` avoid fetching
   * every externalized route contract blob.
   */
  staticCategories?: Record<string, StaticCategorySummary[]>
  /**
   * Per-request tenant identity. Set by multi-tenant hosts (cloud, SaaS deployments).
   * Hosts MUST construct a tenant-scoped `storage` for this ctx — handlers do not
   * filter by tenant themselves. Single-tenant hosts (CLI, default dashboard) leave
   * this undefined.
   */
  tenant?: {
    id: string
    [key: string]: unknown
  }
}

/**
 * A handler implements one command end-to-end. Non-streaming handlers return a
 * single output; streaming handlers (events.tail, events.subscribe) return an
 * AsyncIterable. A streaming handler that can reject its input returns a
 * promise, so the transport learns about it before the first byte.
 */
export interface Handler<C extends Command = Command> {
  command: C
  run: (
    input: CommandInput<C>,
    ctx: HandlerCtx,
  ) => Promise<CommandOutput<C> | AsyncIterable<CommandOutput<C>>> | AsyncIterable<CommandOutput<C>>
}

/** Map of command-name → handler. Output of `createHandlers()`. */
export type HandlerMap = {
  [K in CommandName]: Handler<CommandRegistry[K]>
}
