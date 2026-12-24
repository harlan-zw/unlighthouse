import type { SeedSource } from './seed-source'

// @TODO: tighten when contracts/types Zod schemas land (ScanId, Url, NormalisedRoute).

export type CrawlerState = 'idle' | 'running' | 'paused'

export interface CrawlCtx {
  /** Stable scan identifier owned by core.run(); threaded through every event/storage write. */
  scanId: string
  /** AbortSignal mirrors the session controller; propagates to auditor.audit. */
  signal?: AbortSignal
  /** Optional adapter-private debug emitter; stable scan:* events live on the hook bus, not here. */
  debug?: (event: string, payload?: unknown) => void
}

export type CrawlSkipReason = 'i18n-alternate' | 'excluded' | 'non-html'

export type CrawlEvent
  = | { type: 'url-discovered', url: string, from?: string }
    | { type: 'url-started', url: string }
    | { type: 'url-completed', url: string }
    | { type: 'url-skipped', url: string, reason: CrawlSkipReason }
    | { type: 'url-failed', url: string, error: Error }
    | { type: 'idle' }

export interface CrawlerRunOptions {
  seeds: SeedSource
  /** Core wires this to the resolved Auditor. */
  audit: (url: string, ctx: CrawlCtx) => Promise<void>
  /** Inline Policy shape; defer the Policy port until a second adapter ships. */
  allows?: (url: string) => boolean
  /** Fetch this seed for its links even when `allows` rejects it. Core still skips its audit. */
  startUrl?: string
  /** Page mode: audit only the seeded URLs, don't follow discovered links. */
  noFollow?: boolean
  /**
   * Skip auditing pages that declare a `<link rel="alternate" hreflang="x-default">`
   * pointing at a different URL — i.e. localized copies of another page. Mirrors
   * `scanner.ignoreI18nPages`. The x-default target is still enqueued for discovery.
   */
  ignoreI18nPages?: boolean
  /** Maximum routes to discover and audit for this run. */
  maxRoutes?: number
  crawlDelayMs?: number
  signal?: AbortSignal
}

export interface Crawler {
  run: (opts: CrawlerRunOptions) => AsyncIterable<CrawlEvent>

  // Pause/resume is an optional capability, not a contract. CrawlSession
  // surfaces this via `capabilities.pausable` so the UI can gate affordances.
  pause?: () => Promise<void>
  resume?: () => Promise<void>
  state?: () => CrawlerState
}
