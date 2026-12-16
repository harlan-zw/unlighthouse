// The contract the node side, the page script, and the panel share. Plain types
// and constants only: the panel and the page script bundle this file for the
// browser.

/** The devframe id. It prefixes every RPC name and becomes the mount path segment. */
export const DEVFRAME_ID = 'unlighthouse'

/** A shared state the node side bumps after each hot update. */
export const CHANGES_STATE = 'unlighthouse:changes'

export interface SourceChanges {
  count: number
}

/** The in-page channel between the page script and the panel. */
export const PAGE_CHANNEL = 'unlighthouse:page'

export type Device = 'mobile' | 'desktop'

export const DEVICES: readonly Device[] = ['mobile', 'desktop']

export type CategoryId = 'performance' | 'accessibility' | 'best-practices' | 'seo' | 'agentic-browsing'

/** Lighthouse report order. The panel and the findings ranking both follow it. */
export const CATEGORY_IDS: readonly CategoryId[] = [
  'performance',
  'accessibility',
  'best-practices',
  'seo',
  'agentic-browsing',
]

export type MetricId = 'lcp' | 'cls' | 'tbt' | 'fcp' | 'si' | 'ttfb'

/** How the auditor reached the page: parsed HTML only, or a real Chrome visit. */
export type AuditLayer = 'static' | 'browser'

export interface CategoryScore {
  id: CategoryId
  title: string
  /** 0 to 1. `null` when Lighthouse could not score the category. */
  score: number | null
  /** The score of the previous audit of the same URL and device in this dev server session. */
  previousScore: number | null
}

export interface Metric {
  id: MetricId
  /** Milliseconds, or the unitless shift for CLS. */
  value: number | null
  /** Lighthouse's own label, for example `2.4 s`. */
  displayValue: string | null
  /** 0 to 1, from Lighthouse's metric curve. */
  score: number | null
}

export interface FindingItem {
  /** A CSS selector for a DOM node. */
  selector?: string
  /** The node's HTML, shortened by Lighthouse. */
  snippet?: string
  /** A readable node label, such as its text. */
  label?: string
  /** A resource URL. */
  url?: string
}

/** One failing Lighthouse audit. */
export interface Finding {
  id: string
  category: CategoryId
  /** Lighthouse's title. Backticks mark code. */
  title: string
  /** Lighthouse's description without its Markdown links. */
  description: string
  /** The audit's documentation, from the description's last link. */
  docsUrl: string | null
  /** `0` fails; anything below `0.9` needs work. */
  score: number
  displayValue: string | null
  /** The category weight. Higher weights move the category score more. */
  weight: number
  /** Estimated metric savings: milliseconds, or the unitless shift for CLS. */
  savings: Partial<Record<'LCP' | 'FCP' | 'INP' | 'CLS' | 'TBT', number>>
  /** Up to five affected elements or resources. */
  items: FindingItem[]
  itemCount: number
  /**
   * True for audits every dev server fails by design: unminified, uncached,
   * unbundled modules over HTTP/1.1. A production build decides them.
   */
  devServerOnly: boolean
}

export interface PageAuditInput {
  /** A path such as `/blog/post`, or a full URL on the dev server. */
  page: string
  device?: Device
  /** Return the last audit of this page when no source file changed since. Defaults to false. */
  reuse?: boolean
}

export type PageAudit
  = | {
    _tag: 'Ok'
    url: string
    path: string
    device: Device
    /** ISO timestamp. */
    capturedAt: string
    durationMs: number
    layer: AuditLayer
    /** True when the URL is on the dev server: performance reflects unbundled modules. */
    devServer: boolean
    /**
     * How the browser extension captured the page: its own load, or a route a
     * client-side router rendered later. Absent for server-side audits.
     */
    capture?: 'page-load' | 'client-route'
    lighthouseVersion: string
    categories: CategoryScore[]
    metrics: Metric[]
    /** Failing audits, by category order, then by weight and savings. */
    findings: Finding[]
    /** `capturedAt` of the audit the previous scores come from. */
    previousCapturedAt: string | null
    warnings: string[]
  }
  /** The page is not a path or an http(s) URL. */
  | { _tag: 'InvalidPage', page: string }
  /** The devtool audits only the dev server and the `site` option. */
  | { _tag: 'OriginNotAllowed', origin: string, allowed: string[] }
  /** A path was given before the devtool knew the dev server's address. */
  | { _tag: 'OriginUnknown', page: string }
  | { _tag: 'Unreachable', url: string, message: string }
  /** A browser page such as `chrome://` or the Chrome Web Store, which extensions cannot read. */
  | { _tag: 'RestrictedPage', url: string | null }
  /** The browser extension needs host access to read this tab. */
  | { _tag: 'PermissionRequired', url: string | null }
  /** Chrome could not start. `executablePath` is the binary that failed, when known. */
  | { _tag: 'ChromeMissing', url: string, executablePath: string | null }
  | { _tag: 'Failed', url: string, message: string }

/** What the panel needs before its first audit. */
export interface AuditorContext {
  /** The origin a bare path resolves against. `null` until the dev server listens. */
  origin: string | null
  /** True inside a dev server, where performance reflects unbundled modules. */
  devServer: boolean
  /** The auditor's layer setting. `auto` starts Chrome only when the page needs it. */
  layer: 'auto' | 'static' | 'browser'
  version: string
}

/** What the page script shares with the panel: the page in view in the host app. */
export interface PageLocation {
  path: string
  href: string
  title: string
  /** Counts navigations, so a reload of the same URL still reads as a new page. */
  visit?: number
}

export interface PageChannelProtocol {
  sharedStates: {
    location: PageLocation
  }
}
