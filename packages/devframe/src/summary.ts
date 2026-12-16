// Turns a Lighthouse-shaped report into the compact page audit the panel and
// agents read. Pure: no I/O, so the extension can reuse it in the browser.

import type { AuditorReport, LighthouseAuditDetailItem, LighthouseAuditResult } from '@unlighthouse/contracts/ports'
import type { AuditLayer, CategoryId, CategoryScore, Device, Finding, FindingItem, Metric, MetricId, PageAudit } from './shared/protocol'
import { CATEGORY_IDS } from './shared/protocol'

const MAX_ITEMS = 5

const METRIC_AUDITS: readonly [MetricId, string][] = [
  ['lcp', 'largest-contentful-paint'],
  ['cls', 'cumulative-layout-shift'],
  ['tbt', 'total-blocking-time'],
  ['fcp', 'first-contentful-paint'],
  ['si', 'speed-index'],
  ['ttfb', 'server-response-time'],
]

const CATEGORY_TITLES: Record<CategoryId, string> = {
  'performance': 'Performance',
  'accessibility': 'Accessibility',
  'best-practices': 'Best practices',
  'seo': 'SEO',
  'agentic-browsing': 'Agentic browsing',
}

/** Modes that carry a pass or fail verdict. `manual`, `informative`, `notApplicable`, and `error` do not. */
const SCORED_MODES = new Set(['binary', 'numeric', 'metricSavings'])

/** Groups that are not findings: the metrics row shows the first, Lighthouse hides the second. */
const SKIPPED_GROUPS = new Set(['metrics', 'hidden'])

/**
 * Audits that measure the build, not the page: a dev server serves unminified,
 * uncached, unbundled modules over HTTP/1.1, so they fail on every dev page.
 */
const DEV_SERVER_AUDITS = new Set([
  'bootup-time',
  'cache-insight',
  'document-latency-insight',
  'duplicated-javascript',
  'duplicated-javascript-insight',
  'legacy-javascript',
  'legacy-javascript-insight',
  'mainthread-work-breakdown',
  'modern-http-insight',
  'network-dependency-tree-insight',
  'render-blocking-insight',
  'render-blocking-resources',
  'total-byte-weight',
  'unminified-css',
  'unminified-javascript',
  'unused-css-rules',
  'unused-javascript',
  'uses-http2',
  'uses-long-cache-ttl',
  'uses-text-compression',
  'valid-source-maps',
])

/**
 * Strips Markdown links from Lighthouse text and returns the last link's URL.
 * A linear scan, not a regular expression: descriptions can come from any
 * auditor, and a backtracking pattern runs slow on crafted brackets.
 */
export function readDescription(markdown: string | undefined): { description: string, docsUrl: string | null } {
  if (!markdown)
    return { description: '', docsUrl: null }
  let docsUrl: string | null = null
  let text = ''
  let index = 0
  while (index < markdown.length) {
    const close = markdown.indexOf('](', index)
    if (close < 0)
      break
    let open = close - 1
    while (open >= index && markdown[open] !== '[')
      open--
    const end = markdown.indexOf(')', close + 2)
    const href = end < 0
      ? ''
      : markdown.slice(close + 2, end)
    if (open < index || !/^https?:\S+$/.test(href)) {
      text += markdown.slice(index, close + 2)
      index = close + 2
      continue
    }
    const label = markdown.slice(open + 1, close)
    docsUrl = href
    text += markdown.slice(index, open) + (/^learn (?:more|how)/i.test(label)
      ? ''
      : label)
    index = end + 1
  }
  text += markdown.slice(index)
  return {
    description: text.replace(/\s+/g, ' ').replace(/ ([.,;:])/g, '$1').replace(/\.{2,}/g, '.').trim(),
    docsUrl,
  }
}

function readItem(item: LighthouseAuditDetailItem): FindingItem | null {
  const node = item.node
  if (node && (node.selector || node.snippet)) {
    return {
      selector: node.selector || undefined,
      snippet: node.snippet || undefined,
      label: node.nodeLabel || undefined,
    }
  }
  if (typeof item.url === 'string')
    return { url: item.url }
  const source = item.source as { url?: unknown } | undefined
  if (source && typeof source.url === 'string')
    return { url: source.url }
  return null
}

function readSavings(audit: LighthouseAuditResult): Finding['savings'] {
  const savings: Finding['savings'] = {}
  for (const [metric, value] of Object.entries(audit.metricSavings ?? {})) {
    if (typeof value === 'number' && value > 0)
      savings[metric as keyof Finding['savings']] = value
  }
  return savings
}

function savingsRank(savings: Finding['savings']): number {
  // CLS is unitless; scale it to sit beside milliseconds.
  return Object.entries(savings).reduce((sum, [metric, value]) => sum + (metric === 'CLS'
    ? value * 10_000
    : value), 0)
}

function isFailing(audit: LighthouseAuditResult | undefined): audit is LighthouseAuditResult & { score: number } {
  return !!audit
    && typeof audit.score === 'number'
    && audit.score < 0.9
    && SCORED_MODES.has(audit.scoreDisplayMode ?? 'binary')
}

function readFindings(report: AuditorReport, devServer: boolean): Finding[] {
  const seen = new Set<string>()
  const findings: Finding[] = []
  for (const category of CATEGORY_IDS) {
    const refs = report.categories[category]?.auditRefs ?? []
    const inCategory: Finding[] = []
    for (const ref of refs) {
      if (seen.has(ref.id) || SKIPPED_GROUPS.has(ref.group ?? ''))
        continue
      const audit = report.audits[ref.id]
      if (!isFailing(audit))
        continue
      seen.add(ref.id)
      const items = (audit.details?.items ?? []).map(readItem).filter((item): item is FindingItem => !!item)
      inCategory.push({
        id: ref.id,
        category,
        title: audit.title ?? ref.id,
        ...readDescription(audit.description),
        score: audit.score,
        displayValue: audit.displayValue || null,
        weight: ref.weight ?? 0,
        savings: readSavings(audit),
        items: items.slice(0, MAX_ITEMS),
        itemCount: items.length,
        devServerOnly: devServer && DEV_SERVER_AUDITS.has(ref.id),
      })
    }
    inCategory.sort((a, b) => b.weight - a.weight || savingsRank(b.savings) - savingsRank(a.savings) || a.score - b.score)
    findings.push(...inCategory)
  }
  return findings
}

function readMetrics(report: AuditorReport): Metric[] {
  return METRIC_AUDITS.map(([id, auditId]) => {
    const audit = report.audits[auditId]
    return {
      id,
      value: typeof audit?.numericValue === 'number'
        ? audit.numericValue
        : null,
      displayValue: audit?.displayValue || null,
      score: typeof audit?.score === 'number'
        ? audit.score
        : null,
    }
  })
}

function readLayer(report: AuditorReport): AuditLayer {
  return report.extracted?.executionLayer === 'static'
    ? 'static'
    : 'browser'
}

export interface SummarizeInput {
  report: AuditorReport
  url: string
  device: Device
  durationMs: number
  previous: { capturedAt: string, scores: Partial<Record<CategoryId, number | null>> } | null
  /** Marks the audits a dev server fails by design. */
  devServer?: boolean
  /** The layer that produced the report, when the report does not record it. */
  layer?: AuditLayer
}

export function summarizeReport({ report, url, device, durationMs, previous, devServer = false, layer }: SummarizeInput): Extract<PageAudit, { _tag: 'Ok' }> {
  const finalUrl = URL.parse(report.finalUrl || url) ?? new URL(url)
  const categories: CategoryScore[] = CATEGORY_IDS
    .filter(id => report.categories[id])
    .map(id => ({
      id,
      title: CATEGORY_TITLES[id],
      score: report.categories[id]?.score ?? null,
      previousScore: previous?.scores[id] ?? null,
    }))
  return {
    _tag: 'Ok',
    url: finalUrl.href,
    path: `${finalUrl.pathname}${finalUrl.search}`,
    device,
    capturedAt: report.fetchTime ?? new Date().toISOString(),
    durationMs: Math.round(durationMs),
    layer: layer ?? readLayer(report),
    devServer,
    lighthouseVersion: report.lighthouseVersion,
    categories,
    metrics: readMetrics(report),
    findings: readFindings(report, devServer),
    previousCapturedAt: previous?.capturedAt ?? null,
    warnings: (report.runWarnings ?? []).filter((warning): warning is string => typeof warning === 'string'),
  }
}
