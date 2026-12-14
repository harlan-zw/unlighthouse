import type { SemanticUiIcon } from '../../shared/icons'
import { semanticColors } from './semanticColors'

/**
 * Data-viz palette — chart-only colours, distinct from semantic status colours.
 *
 * Brand seam. Every identity slot reads a `--ui-viz-<slot>` custom property,
 * so a site that extends this layer recolours a chart from its own CSS:
 *
 *   :root { --ui-viz-clicks: var(--ui-primary); }
 *
 * The `color` field is `var(--ui-viz-<slot>, <hex>)`: SVG paint attributes,
 * inline styles and `color-mix()` all resolve it, on the server and in the
 * browser, so no JS colour read is needed. It is a CSS colour, not a hex
 * literal: never parse it, mix it with `color-mix()` instead. The `bg`,
 * `text` and `dot` classes are `*-viz-<slot>` utilities, declared in
 * `css/global.css` over the same property, with this site's Tailwind hue as
 * the fallback. Unset, every slot renders exactly the colour it did before.
 * Named hue presets (`presetVizColors.blue`) stay literal: they are explicit
 * hue requests, not identities.
 *
 * Three concerns:
 *  1. Metric identity — each GSC / CWV metric has a fixed colour so multi-series
 *     charts are readable at a glance (clicks = blue, impressions = purple, …).
 *  2. Category palettes — ordered swatches for series with no inherent identity
 *     (top pages, country donut, device split).
 *  3. Threshold / brand splits — colours that carry meaning (brand vs non-brand
 *     traffic, indexing success vs error).
 *
 * Colour MUST encode information; never decorate. Routed through `vizColorMap`
 * so legend chips and sparklines share one lookup.
 */

export interface VizColor {
  bg: string
  color: string
  text: string
  dot: string
}

/**
 * `dot` is the solid identity colour (legend dots, sparkline strokes); `bg` is its
 * translucent fill variant for proportion bars / badge backgrounds so the value sitting
 * on top stays readable. Standard `bg-{hue}-{shade}` and `bg-viz-{slot}` tokens get a `/15` fill; tokens that
 * already carry an opacity modifier or use a semantic name (e.g. `bg-accented`) pass through.
 *
 * The `/15` variants are built at runtime, so Tailwind's content scanner never sees them
 * as literals — they must be safelisted (see `vizFillSafelist` below) or the bar renders
 * transparent.
 */
function viz(dot: string, color: string, text: string): VizColor {
  const bg = /^bg-(?:[a-z]+-\d+|viz-[a-z0-9-]+)$/.test(dot)
    ? `${dot}/15`
    : dot
  return { bg, color, text, dot }
}

/**
 * Tailwind JIT safelist. Every `bg-<hue>-<shade>/15` fill `viz()` can emit must appear
 * here as a literal so Tailwind's source scanner generates the CSS (clicks/impressions
 * worked only because `periodVizColors` happened to spell them out). Keep in sync with
 * the `viz()` inputs below — a missing entry makes that metric's proportion bar invisible.
 */
export const vizFillSafelist = [
  // Named hue presets.
  'bg-blue-500/15',
  'bg-purple-500/15',
  'bg-emerald-500/15',
  'bg-orange-500/15',
  'bg-cyan-500/15',
  'bg-amber-500/15',
  'bg-red-500/15',
  // Identity slots.
  'bg-viz-clicks/15',
  'bg-viz-impressions/15',
  'bg-viz-ctr/15',
  'bg-viz-position/15',
  'bg-viz-sessions/15',
  'bg-viz-users/15',
  'bg-viz-pageviews/15',
  'bg-viz-lcp/15',
  'bg-viz-inp/15',
  'bg-viz-cls/15',
  'bg-viz-device-desktop/15',
  'bg-viz-device-mobile/15',
  'bg-viz-device-tablet/15',
  'bg-viz-brand/15',
  'bg-viz-non-brand/15',
  'bg-viz-rank-1/15',
  'bg-viz-rank-2/15',
  'bg-viz-rank-3/15',
  'bg-viz-rank-4/15',
  'bg-viz-rank-5/15',
  'bg-viz-rank-6/15',
  'bg-viz-rank-7/15',
  'bg-viz-rank-8/15',
  'bg-viz-rank-9/15',
  'bg-viz-rank-10/15',
  'bg-viz-resource-document/15',
  'bg-viz-resource-script/15',
  'bg-viz-resource-stylesheet/15',
  'bg-viz-resource-image/15',
  'bg-viz-resource-font/15',
] as const

/**
 * The softer neutral chart grey, for "Other" residual slots and the deep
 * position tiers. 75% alpha keeps it apart from the full neutral and still
 * clears 3:1 against the page in both modes (WCAG 1.4.11); the old 50% measured
 * 1.6:1 on white and 2.5:1 on dark. `color-mix` keeps it a CSS colour, so it
 * follows `--ui-viz-neutral`.
 */
const neutralHalf = `color-mix(in srgb, ${semanticColors.neutral.color} 75%, transparent)`

/**
 * GSC metric identity — pinned so every clicks chart reads blue, every
 *  impressions chart reads purple, regardless of consumer.
 */
export const gscMetricColors = {
  clicks: viz('bg-viz-clicks', 'var(--ui-viz-clicks, #3b82f6)', 'text-viz-clicks'),
  impressions: viz('bg-viz-impressions', 'var(--ui-viz-impressions, #a855f7)', 'text-viz-impressions'),
  ctr: viz('bg-viz-ctr', 'var(--ui-viz-ctr, var(--_viz-ctr, #10b981))', 'text-viz-ctr'),
  position: viz('bg-viz-position', 'var(--ui-viz-position, var(--_viz-position, #f97316))', 'text-viz-position'),
} as const satisfies Record<string, VizColor>

/**
 * Web Analytics metric identity (ADR-0032). Paired with `text` / `dot` tailwind
 * classes because the consumers (`ProCardAnalytics`) bind these via `:class`,
 * whereas the chart line/area colours live inline next to the SVG gradients
 * in `ProGraphAnalytics`.
 */
export const analyticsMetricColors = {
  sessions: viz('bg-viz-sessions', 'var(--ui-viz-sessions, #3b82f6)', 'text-viz-sessions'),
  users: viz('bg-viz-users', 'var(--ui-viz-users, var(--_viz-users, #06b6d4))', 'text-viz-users'),
  pageviews: viz('bg-viz-pageviews', 'var(--ui-viz-pageviews, #a855f7)', 'text-viz-pageviews'),
} as const satisfies Record<string, VizColor>

/**
 * Core Web Vitals metric identity. `tbt` (synthetic lab) shares INP's amber —
 *  it occupies the same responsiveness slot when the source is Lighthouse.
 */
export const cwvMetricColors = {
  lcp: viz('bg-viz-lcp', 'var(--ui-viz-lcp, #3b82f6)', 'text-viz-lcp'),
  inp: viz('bg-viz-inp', 'var(--ui-viz-inp, var(--_viz-inp, #f59e0b))', 'text-viz-inp'),
  tbt: viz('bg-viz-inp', 'var(--ui-viz-inp, var(--_viz-inp, #f59e0b))', 'text-viz-inp'),
  cls: viz('bg-viz-cls', 'var(--ui-viz-cls, #a855f7)', 'text-viz-cls'),
} as const satisfies Record<string, VizColor>

/**
 * Period-comparison palette — current period vs comparison (prev/YoY) shown in
 * the date-range picker, sparklines, and any "vs" pill. Pinned so all comparison
 * surfaces share one hue.
 */
export const periodVizColors = {
  // The text shade is per mode (css/global.css). The 400 shades measure under
  // 3:1 on a light page, so light mode reads the 600 shade, which passes AA.
  current: viz('bg-viz-current/15', 'var(--ui-viz-current, #3b82f6)', 'text-viz-current'),
  comparison: viz('bg-viz-comparison/15', 'var(--ui-viz-comparison, #a855f7)', 'text-viz-comparison'),
} as const satisfies Record<string, VizColor>

/**
 * Success and warning as chart marks. The semantic hexes (green 500 2.3:1,
 * yellow 500 1.9:1 on white) fall under the 3:1 a mark needs (WCAG 1.4.11),
 * so light mode reads a deeper `--_viz-success` / `--_viz-warning` from
 * css/global.css. Kept apart from `semanticColors`, whose status colours stay
 * the plain 500 shades. A legend dot is a mark too, so it reads the same
 * colour through `bg-viz-success` / `bg-viz-warning`; `bg-warning` drew a
 * yellow dot beside an amber line.
 */
const chartSuccess = `var(--_viz-success, ${semanticColors.success.color})`
const chartWarning = `var(--_viz-warning, ${semanticColors.warning.color})`

/** Indexing status — bridges semantic status into the chart palette. */
export const indexingVizColors = {
  indexed: {
    bg: 'bg-success',
    color: chartSuccess,
    text: 'text-success',
    dot: 'bg-viz-success',
  },
  notIndexed: {
    bg: 'bg-warning',
    color: chartWarning,
    text: 'text-warning',
    dot: 'bg-viz-warning',
  },
  excluded: {
    bg: 'bg-warning',
    color: chartWarning,
    text: 'text-warning',
    dot: 'bg-viz-warning',
  },
  errors: {
    bg: 'bg-error',
    color: semanticColors.error.color,
    text: 'text-error',
    dot: 'bg-error',
  },
  error: {
    bg: 'bg-error',
    color: semanticColors.error.color,
    text: 'text-error',
    dot: 'bg-error',
  },
  crawled: {
    bg: 'bg-info',
    color: semanticColors.info.color,
    text: 'text-info',
    dot: 'bg-info',
  },
} as const satisfies Record<string, VizColor>

/**
 * Position-distribution tiers — premier (1–3) reads warning-amber so the eye
 *  goes there; second-page / beyond fade into muted neutrals. `beyond`/`deep`
 *  carry the softer neutral (`neutralHalf`, as in the "other" slots below), so a
 *  stacked chart can still tell the two neutral tiers apart.
 */
export const positionDistColors = {
  premier: {
    bg: 'bg-warning',
    color: chartWarning,
    text: 'text-warning',
    dot: 'bg-viz-warning',
  },
  pageOne: {
    bg: 'bg-info',
    color: semanticColors.info.color,
    text: 'text-info',
    dot: 'bg-info',
  },
  secondPage: {
    bg: 'bg-muted',
    color: semanticColors.neutral.color,
    text: 'text-muted',
    dot: 'bg-muted',
  },
  beyond: {
    bg: 'bg-elevated',
    color: neutralHalf,
    text: 'text-muted',
    dot: 'bg-elevated',
  },
  top3: {
    bg: 'bg-warning',
    color: chartWarning,
    text: 'text-warning',
    dot: 'bg-viz-warning',
  },
  page1: {
    bg: 'bg-info',
    color: semanticColors.info.color,
    text: 'text-info',
    dot: 'bg-info',
  },
  page2: {
    bg: 'bg-muted',
    color: semanticColors.neutral.color,
    text: 'text-muted',
    dot: 'bg-muted',
  },
  deep: {
    bg: 'bg-elevated',
    color: neutralHalf,
    text: 'text-muted',
    dot: 'bg-elevated',
  },
} as const satisfies Record<string, VizColor>

/**
 * Device split — desktop / mobile / tablet. Lighter shoulder hues so three
 *  values can sit beside each other without one dominating.
 */
export const gscDeviceColors = {
  desktop: viz('bg-viz-device-desktop', 'var(--ui-viz-device-desktop, var(--_viz-device-desktop, #60a5fa))', 'text-viz-device-desktop'),
  mobile: viz('bg-viz-device-mobile', 'var(--ui-viz-device-mobile, var(--_viz-device-mobile, #4ade80))', 'text-viz-device-mobile'),
  tablet: viz('bg-viz-device-tablet', 'var(--ui-viz-device-tablet, var(--_viz-device-tablet, #fbbf24))', 'text-viz-device-tablet'),
} as const satisfies Record<string, VizColor>

/**
 * Brand vs non-brand traffic split. Violet pulls toward brand identity, emerald
 *  reads as "earned" non-brand traffic.
 */
export const gscBrandSplitColors = {
  brand: viz('bg-viz-brand', 'var(--ui-viz-brand, #8b5cf6)', 'text-viz-brand'),
  nonBrand: viz('bg-viz-non-brand', 'var(--ui-viz-non-brand, var(--_viz-non-brand, #10b981))', 'text-viz-non-brand'),
} as const satisfies Record<'brand' | 'nonBrand', VizColor>

/**
 * Top-entity stacked trend (`UiTopEntityStackChart`): 10 identity hues, ranked
 * by entity rank, plus the neutral "Other" residual in the last slot. Every
 * current caller tracks the top 5; the spare hues keep a wider caller safe. The
 * first five hues are the ones `gscTopPagesColors` uses, so a page and a query
 * of the same rank read alike.
 */
export const gscTopEntityColors: VizColor[] = [
  viz('bg-viz-rank-1', 'var(--ui-viz-rank-1, #3b82f6)', 'text-viz-rank-1'),
  viz('bg-viz-rank-2', 'var(--ui-viz-rank-2, #a855f7)', 'text-viz-rank-2'),
  viz('bg-viz-rank-3', 'var(--ui-viz-rank-3, var(--_viz-rank-3, #34d399))', 'text-viz-rank-3'),
  viz('bg-viz-rank-4', 'var(--ui-viz-rank-4, var(--_viz-rank-4, #f97316))', 'text-viz-rank-4'),
  viz('bg-viz-rank-5', 'var(--ui-viz-rank-5, var(--_viz-rank-5, #06b6d4))', 'text-viz-rank-5'),
  viz('bg-viz-rank-6', 'var(--ui-viz-rank-6, #ec4899)', 'text-viz-rank-6'),
  viz('bg-viz-rank-7', 'var(--ui-viz-rank-7, var(--_viz-rank-7, #fbbf24))', 'text-viz-rank-7'),
  viz('bg-viz-rank-8', 'var(--ui-viz-rank-8, #818cf8)', 'text-viz-rank-8'),
  viz('bg-viz-rank-9', 'var(--ui-viz-rank-9, var(--_viz-rank-9, #2dd4bf))', 'text-viz-rank-9'),
  viz('bg-viz-rank-10', 'var(--ui-viz-rank-10, var(--_viz-rank-10, #fb7185))', 'text-viz-rank-10'),
  viz('bg-accented', neutralHalf, 'text-muted'),
]

/**
 * Lighthouse request waterfall: one identity hue per resource type. Hues stay
 * off the status set (green, amber, red), so a script bar never reads as a
 * warning. Anything unlisted draws as `Other`.
 */
export const lighthouseResourceVizColors = {
  Document: viz('bg-viz-resource-document', 'var(--ui-viz-resource-document, #3b82f6)', 'text-viz-resource-document'),
  Script: viz('bg-viz-resource-script', 'var(--ui-viz-resource-script, var(--_viz-resource-script, #f97316))', 'text-viz-resource-script'),
  Stylesheet: viz('bg-viz-resource-stylesheet', 'var(--ui-viz-resource-stylesheet, #a855f7)', 'text-viz-resource-stylesheet'),
  Image: viz('bg-viz-resource-image', 'var(--ui-viz-resource-image, var(--_viz-resource-image, #06b6d4))', 'text-viz-resource-image'),
  Font: viz('bg-viz-resource-font', 'var(--ui-viz-resource-font, #ec4899)', 'text-viz-resource-font'),
  Other: viz('bg-accented', neutralHalf, 'text-muted'),
} as const satisfies Record<string, VizColor>

/** Generic five-slot categorical palette for compact composition charts. */
export const categoricalVizColors: string[] = [
  'var(--ui-viz-category-1, var(--_viz-category-1, #60a5fa))',
  'var(--ui-viz-category-2, var(--_viz-category-2, #4ade80))',
  'var(--ui-viz-category-3, var(--_viz-category-3, #fbbf24))',
  'var(--ui-viz-category-4, var(--_viz-category-4, #f87171))',
  'var(--ui-viz-category-5, var(--_viz-category-5, #a78bfa))',
]

/** Top-pages stacked area (6 slots: 5 pages + "other"). */
export const gscTopPagesColors: VizColor[] = [
  ...gscTopEntityColors.slice(0, 5),
  viz('bg-accented', neutralHalf, 'text-muted'),
]

/**
 * Generic preset swatches for charts with no metric/category mapping (e.g.
 * `<UiSparkline color="blue">`). Use a metric/category map first when one fits.
 */
export const presetVizColors = {
  blue: viz('bg-blue-500', '#3b82f6', 'text-blue-500'),
  green: viz('bg-emerald-500', '#10b981', 'text-emerald-500'),
  purple: viz('bg-purple-500', '#a855f7', 'text-purple-500'),
  orange: viz('bg-orange-500', '#f97316', 'text-orange-500'),
  red: viz('bg-red-500', '#ef4444', 'text-red-500'),
  cyan: viz('bg-cyan-500', '#06b6d4', 'text-cyan-500'),
  amber: viz('bg-amber-500', '#f59e0b', 'text-amber-500'),
  neutral: viz('bg-accented', semanticColors.neutral.color, 'text-muted'),
} as const satisfies Record<string, VizColor>

/**
 * Bot Traffic & Search Engine crawler series identity. Keeps crawler charts
 * and sparklines on the shared viz token system instead of raw primary/info CSS vars.
 */
export const botTrafficVizColors = {
  requests: viz('bg-viz-impressions', 'var(--ui-viz-impressions, #a855f7)', 'text-viz-impressions'),
  googlebot: viz('bg-viz-clicks', 'var(--ui-viz-clicks, #3b82f6)', 'text-viz-clicks'),
  bingbot: viz('bg-viz-users', 'var(--ui-viz-users, var(--_viz-users, #06b6d4))', 'text-viz-users'),
  errors: {
    bg: 'bg-error',
    color: semanticColors.error.color,
    text: 'text-error',
    dot: 'bg-error',
  },
} as const satisfies Record<string, VizColor>

/**
 * One lookup for legends, sparklines, and dot chips. Metric / category names
 *  resolve to their identity colour; preset names fall through.
 */
export const vizColorMap: Record<string, VizColor> = {
  ...presetVizColors,
  clicks: gscMetricColors.clicks,
  impressions: gscMetricColors.impressions,
  ctr: gscMetricColors.ctr,
  position: gscMetricColors.position,
  sessions: analyticsMetricColors.sessions,
  users: analyticsMetricColors.users,
  pageviews: analyticsMetricColors.pageviews,
  lcp: cwvMetricColors.lcp,
  inp: cwvMetricColors.inp,
  cls: cwvMetricColors.cls,
  brand: gscBrandSplitColors.brand,
  nonBrand: gscBrandSplitColors.nonBrand,
  requests: botTrafficVizColors.requests,
  googlebot: botTrafficVizColors.googlebot,
  bingbot: botTrafficVizColors.bingbot,
}

/**
 * Lookup helpers. Both function-callable (`vizBgColor("clicks")`) AND
 * key-indexable (`vizBgColor.blue`) so legend mapping and inline class
 * binding can share one import.
 */
function makeLookup(field: keyof VizColor) {
  const fallback = presetVizColors.neutral[field]
  return Object.assign(
    (name: string | null | undefined) => (name
      ? (vizColorMap[name]?.[field] ?? fallback)
      : fallback),
    Object.fromEntries(Object.entries(vizColorMap).map(([k, v]) => [k, v[field]])),
  ) as ((name: string | null | undefined) => string) & Record<string, string>
}

export const vizBgColor = makeLookup('bg')
export const vizDotColor = makeLookup('color')
export const vizTextColor = makeLookup('text')

/**
 * Metric identity glyph: one semantic icon per metric, wherever the metric is
 * named (toolbar chips, card stats, table headers). Pairs with the colour maps
 * above. Upstream option lists (`GSC_COLUMN_OPTIONS` from `@gscdump/sdk`) carry
 * raw iconify ids, so consumers resolve the glyph here by key instead.
 */
export const metricIcons = {
  clicks: 'mouse-pointer',
  impressions: 'view',
  ctr: 'percent',
  position: 'hash',
  queries: 'search',
  pages: 'file',
  sessions: 'users',
  users: 'user',
  pageviews: 'view',
  lcp: 'timer',
  inp: 'mouse-pointer',
  cls: 'move',
  indexed: 'link',
  unindexed: 'caution',
  errors: 'warning',
} as const satisfies Record<string, SemanticUiIcon>

/** Metric glyph by key, or `undefined` for a metric without an identity icon. */
export function metricIcon(key: string): SemanticUiIcon | undefined {
  return (metricIcons as Record<string, SemanticUiIcon>)[key]
}
