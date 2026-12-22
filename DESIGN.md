---
name: Unlighthouse UI
description: Design system for the Unlighthouse dashboard: minimal, editorial, data legibility over visual theatrics.
theme:
  primary: emerald
  neutral: zinc
  radius: 0.5rem
  fonts:
    sans: Mona Sans
    display: Mona Sans
    mono: Fira Code
---

# Unlighthouse UI Design System

Canonical patterns for the Unlighthouse dashboard. Components enforce most rules automatically; use the right component and the rule follows. This doc covers what components don't enforce, how the layers compose, and where new UI belongs.

These rules implement Unlighthouse's design principle: **minimal, editorial, data legibility over visual theatrics.** Chrome stays monochrome and quiet so audit scores, severity, and metric identity do the talking. When a design choice trades clarity for polish, clarity wins.

The design principle as a tradeoff: **we prioritize data legibility over visual impact.**

### Attention budget

Attention is the scarce resource. Each view spends it in this order:

1. **One action.** One primary CTA per view. On the home screen it is `ScanBar`.
2. **What got worse.** A drop, a new issue, or a score below 50 may take size or colour.
3. **Everything steady.** Healthy and unchanged items shrink to identity: favicon, name, mark.

- Say each score once per item. `ScoreMark` or numbers, not both, unless the numbers are the exception.
- The sparks are the only decoration on the canvas. All other chrome stays neutral.
- Fold options that keep their default into one line of text.
- Hide a column when every row says the same thing. A normal state, such as `Complete`, is not news.
- Say what to fix before where it hurts: issues come before the lowest scores.

---

## Architecture: where UI lives

There are three homes for a component. Pick by ownership and reuse, not by what it looks like. Getting this right is what keeps reuse legible across the app.

### 1. Design-system layer (`packages/ui/layers/design-system/`)

Generic UI primitives, tokens, fonts, motion, chart helpers, formatters, and design vocabularies (`Status`, severity, health, data-viz palette). Wired via `extends: ['./layers/design-system']` in `packages/ui/nuxt.config.ts`. Components register globally with `pathPrefix: false` + `priority: 10`, so consume them under their bare name: `<UiButton>`, `<UiTooltip>`, `<UiSparkline>`, `<UiTable>`.

**This layer is a one-way mirror of the canonical design system at `nuxtseo.com`.** Resyncs copy canonical files over local ones; local-only files added here are wiped on the next resync. **Never put Unlighthouse-specific UI in this layer.** Domain components (scan tables, score rings, audit findings) do not belong here and will not survive a sync. Treat it as read-only: consume its primitives, don't extend it in-tree.

Primitives must render with prop fixtures alone: no `useFetch`, no API client, no auth or billing state. Domain data arrives via props or slots.

### 2. App-global (`packages/ui/app/components/`)

Unlighthouse-wide components shared across two or more unrelated features. Auto-imported under their bare name (`<AppShell>`, `<QueryError>`, `<ScoreMark>`). This is where a feature component graduates to once a second feature needs it.

### 3. Feature-local (`packages/ui/app/features/<feature>/components/`)

Components scoped to a single feature (`scan`, `sites`, `compare`, `dashboard`). **Not auto-imported**: import them explicitly (`import ScoreHero from '~/features/scan/components/ScoreHero.vue'`). The explicit import signals that the component is feature-private; promote to app-global only when a second, unrelated feature imports it.

### Placement decision

```
Is it a generic primitive (button, tooltip, table, sparkline, chip)?
  → it already exists in the DS layer. Use it. Do NOT re-implement.
Is it Unlighthouse-domain UI used by ≥2 unrelated features?
  → app/components/ (auto-imported, bare name)
Is it Unlighthouse-domain UI used by one feature?
  → app/features/<feature>/components/ (explicit import)
```

Before building any primitive from scratch, check the DS layer first. A hand-rolled sparkline, ring, stat card, skeleton, or table is almost always a duplicate of an existing `Ui*` primitive.

---

## Component bans: use the wrapper, not the raw primitive

The DS layer ships opinionated wrappers around Nuxt UI primitives so chrome (shadow, ring, motion, semantics) stays consistent. Raw primitives bypass the design system and are review hard-rejects.

| Raw (banned) | Use instead |
|--------------|-------------|
| `UButton` | `UiButton` |
| `UTooltip` | `UiTooltip` |
| `UPopover` | `UiPopover` |
| `UTable` | `UiTable` |
| `UAlert` | `UiAlert` |
| `UCard` | `UiCard` |
| `USkeleton` | `UiSkeleton` |
| `UChip` | `UiChip` |
| `UInput` | `UiInput` |
| `USelect` | `UiSelect` |
| `UTabs` (without panel slots) | `UiTabs` (page/subnav) or `UiTogglePill` (compact segmented toggle) |
| `UProgress` | `UiMeter` (`progress` prop for `role="progressbar"`) |
| `UModal` (confirm dialogs) | `useConfirm()` / `UiConfirmDialog` |

`UDrawer`, `UModal` (form modals and lightboxes), `USlideover`, `UAccordion`, `USwitch`, `UFormField`, `UDropdownMenu`, `USeparator`, and reka `Splitter*` have no wrapper yet; use them raw, themed via `app.config.ts`.

---

## Voice & Copy

COPY.md records reused dashboard strings and follows this section. GLOSSARY.md owns navigation nouns.

UI strings, empty states, error messages and tooltips read like CLI output, not marketing copy. Opinionated, terminal-shaped, assumes the reader runs Lighthouse audits and edits code.

| Don't | Do |
|-------|-----|
| "Optimize your site's performance" | "12 routes scoring below 50 on performance" |
| "Configure scan settings" | "Set throttling, device, and route discovery" |
| "Welcome! Let's get started" | "Connect a site to run your first audit" |
| "There was an error" | "Scan failed: connection refused on `:3000`. Check the server is running and retry." |
| "Good job!" | "92, passing" |

**Rules:**
- Lead with the noun and the number. State what is, not what could be.
- File paths, route names, status codes, exact counts > adjectives.
- Empty-state titles sell the value of the feature, not the absence of data ("Run a scan to surface render-blocking resources" > "No scans yet").
- "View report" is canonical for opening a scan result. No "Learn more", "Get started", "Discover", "Unlock".
- Error strings name the failure and the next action in one sentence.
- Button labels are `verb + object`: `Run scan`, `Export results`, `View report`. Never `OK`, `Submit`, or bare verbs.
- Score copy pairs number with status: `92, passing` not `Good`.
- Severity labels: `critical / serious / moderate / minor / info`. Match audit conventions; do not soften.

---

## Diagnose, don't display

Every score, hero metric and audit row earns its place by answering **"so what?"** in a way the user can act on without leaving the page.

- A naked score is a vanity tile. Pair it with a status word (`passing / needs work / poor`) or a delta vs the prior scan.
- Metric cards (`MetricStatCard`) ship value + distribution + percentile row by default. A bare value is incomplete.
- Issue/finding rows carry severity, affected page count, and an expandable page list. A row without affordance is a stat, not a diagnosis.
- Result tables include the action: "View report", "Open route", "Copy selector". If the user has to take a value elsewhere to understand it, the view failed.

---

## Colors

### Mode

Light **and** dark. `colorMode.preference: 'system'`. Every surface must resolve through semantic `--ui-*` tokens so both modes work without per-mode class pairs. Never hardcode a color that only reads in one mode.

### Identity

```ts
// packages/ui/app/app.config.ts
ui: { colors: { primary: 'emerald', neutral: 'zinc', pro: 'emerald' } }
```

App tokens override the canonical layer without changing the mirror.
`packages/ui/app/assets/css/brand.css` defines the White canvas (`#FFFFFF`), Warm Obsidian (`#07080A`), and Signal Emerald (`#10B981`).
`Brand` pairs the lowercase `unlighthouse` wordmark (Bricolage Grotesque 800, as on unlighthouse.dev) with `UnlighthouseMark`, the Chromatic Spark Strobe vector asset.
The mark uses five sparks above 20px and three sparks at smaller sizes.
Its chromatic colors are registered brand assets.

### Sparks as data

Each spark is one category, in the fixed order of `SPARK_ORDER`: Agentic Browsing, Accessibility, Performance, Best Practices, SEO.

- `ScoreMark` draws the brand mark from scores. Each spark scales linearly from zero. A perfect site draws the logo.
- A category without a score has no spark. Missing is not zero.
- `CategorySpark` marks one category beside its name or number. Never rely on its hue alone: pair it with a visible label, a column head, or hidden text.
- `ScanField` draws a running scan: one spark per audit, lit as it lands. It replaces a progress bar on the overview. Sparks there are neutral, because the category is not the point.
- Spark hues identify a category. They never mean pass or fail.

- **Primary CTAs** resolve to inverted neutral (`bg-inverted` / `text-inverted`), near-white on dark and dark slate on light. The "lit from above" Vercel / Linear pattern. The CTA reads as a typographic moment, not a colored splash.
- **Signal Emerald** supplies the primary and `pro` token scales. Standard CTAs retain inverted neutral styling.
- **Active nav, selected rows, hovered links** use `text-highlighted` and `bg-elevated`, never a saturated tint.

### Semantic tokens (never hardcode hex)

**Text:** `text-default`, `text-muted` (secondary), `text-dimmed` (tertiary), `text-highlighted` (active), `text-toned` (labels), `text-inverted` (on CTAs).

**Backgrounds:** `bg-default` (page), `bg-elevated` (cards), `bg-muted` (pills), `bg-accented` (hover), `bg-inverted` (CTAs).

**Borders:** `border-default`, `border-accented` (active).

Prefer Nuxt UI shorthands. Use `[var(--ui-*)]` only for opacity modifiers or `color-mix()`. Never write a raw hex in a template; route status hex through the composables below.

### Status & vocabulary colors

Saturated color in chrome is permitted only when it encodes information. Source it, never inline it.

| Need | Source (`layers/design-system/app/composables/`) |
|------|--------------------------------------------------|
| Status (`success / error / warning / info / neutral`) | `semanticColors`, `thresholdToSemantic(value, good, poor)`, `thresholdHex(...)` |
| Health rollup (`healthy / attention / issues / unknown`) | `healthToSemantic`, `healthColors` |
| Chart series identity | `dataVizColors` (`vizColorMap`) |
| Lighthouse score → color / label | `useScoreColor()` (app): `scoreToColor`, `scoreToRingColor`, `scoreToLabel` |

Lighthouse thresholds: `>= 0.9` good, `>= 0.5` middling, `< 0.5` poor. **Only a poor score takes a hue.** Good and middling scores are plain numerals. Metric thresholds (LCP, CLS, TBT), severity labels, and compare deltas keep their colours.

### Color budget

Before adding color outside the registered brand mark, check its purpose.
Use the matching composable for status, health, or chart series identity.
Use neutral tokens for decoration.

---

## Typography

| Token | Font | Usage |
|-------|------|-------|
| `--font-sans` / `--font-display` | Mona Sans (variable, wght 400 to 700, wdth 75 to 125%) | Body, UI, headings |
| `--font-mono` | Fira Code | URLs, route paths, status codes, raw audit output |

Mona Sans is a single variable family driving both body and display via axis tokens; there is no separate display font. It replaces the mirrored layer's Hubot Sans at the app seam, because Hubot Sans slashes every zero. Bricolage Grotesque sets the wordmark only. Avoid the top 5 web fonts (Inter, Roboto, Open Sans, Lato, Montserrat) and bare `system-ui`.

**Type axes** (`:root` in `css/global.css`, the single source of truth):

```css
--wght-body: 430;  --wght-emphasis: 540;  --wght-heading: 620;  --wght-title: 680;  --wght-numeral: 560;
--wdth-body: 100%; --wdth-heading: 92%;   --wdth-numeral: 95%;
--tracking-tight: -0.02em; --tracking-snug: -0.01em; --tracking-eyebrow: 0.08em;
--size-title: 1.5rem; --size-heading: 1.125rem; --size-subheading: 1rem;
```

`.dashboard-theme` overrides the size tokens (title 1.3125rem / heading 1rem / sub 0.75rem) and sets tabular numerals globally. Use the semantic text classes (`.text-title`, `.text-heading`, `.text-subheading`, `.numerals-display`, `.eyebrow`) so context retunes them automatically.

**Launch type** (`brand.css`): `.text-launch` sets the one page statement on the home screen. `.text-site` sets site names and lead counts. Both use the wide cut and proportional figures. `.text-count` sets a number that got worse, or the one lead average of a scan. Report pages use `.text-site` for the site name and lead scores only.

Use `tabular-nums` / `.numerals-display` on every columnar or hero number: scores, durations, byte counts, and percentages. Type scale is rem-fixed; this is application UI, so avoid `clamp()` fluid scales in dashboard text. With chrome stripped of saturation, typography carries the hierarchy color used to provide; lean on size, weight, and width axes.

---

## Surfaces, elevation & radius

Flat tinted surfaces. **No backdrop blur, glass, mesh, or hand-rolled gradient backgrounds.**  Hierarchy follows a light-from-above depth ladder defined in `packages/ui/app/assets/css/brand.css`:

- **L0 canvas (`--ui-bg`):** White (`#FFFFFF`) in light, Warm Obsidian (`#07080A`) in dark.
- **L1 cards (`--ui-card-bg`):** White with a hairline border in light, `#11141B` in dark. Use default `<UiCard>`; avoid `variant="surface"` or gray boxes (`bg-muted`, `bg-default/60`) nested inside lifted cards. Separate grouped fields with hairline dividers (`border-t border-default`) instead of boxed sub-containers.
- **L2 emphasis (`--ui-card-bg-emphasis`):** `#FFFFFF` in light, lifted obsidian in dark. Max one per page.
- **L3 overlays (`--ui-overlay-bg`):** `#FFFFFF` in light, lifted obsidian in dark for floating tooltips, popovers, dropdowns, and chart tooltips. Modals use `--ui-card-bg`; slideovers that host cards stay on `--ui-bg`.
- **Controls & hover (`--ui-input-bg`, `--ui-control-bg`, `--ui-hover-bg`, `--ui-segmented-*`):** Inputs and secondary buttons render `#FFFFFF` in light mode and sunken/elevated obsidian in dark mode. Interactive rows and buttons inside cards use `hover:bg-(--ui-hover-bg)` (never `hover:bg-elevated`, which matches L1 cards, or `hover:bg-muted`, which darkens in dark mode). Segmented controls recess the track (`--ui-segmented-track-bg`) and lift the active tile (`--ui-segmented-active-bg`).

Depth lives in CSS vars (not Tailwind `shadow-*`, which would inline at build and break the runtime remap). Components reference **only** the presets:

| Preset | Use |
|--------|-----|
| `--elevation-inset` | Recessed carved edge: resting stat cards, skeletons |
| `--elevation-flat` | 1px hairline, zero lift: dashboard cards, table shells |
| `--elevation-raised` | Resting drop shadow + bevel: marketing cards, hover |
| `--elevation-overlay` | Atmospheric shadow: modals, drawers, alerts |
| `--elevation-popover` | Atmospheric + brand bevel: tooltips, popovers, dropdowns |
| `--elevation-emphasis` | The one in-page contrast move: max one surface per page |
| `--elevation-hover` | Accent-tinted halo, hover-only |

`.dashboard-theme` remaps `--elevation-raised` to `--elevation-flat`, so dashboard cards resolve to a hairline ring and sit flat instead of floating. `--shadow-focus` is the standalone focus ring, orthogonal to the ladder.

**Radius:** `--ui-radius: 0.5rem`. Buttons, chips, and single-line fields are pills (`rounded-full`). Cards use `--ui-card-radius` (`1.25rem`). Segmented controls (`UiTogglePill`, `UiTabs`) keep the DS rounded rectangle, because `UiTabs` fixes that shape. Code blocks, tooltips, and popovers use `rounded-md` or `rounded-lg`. Never set `rounded-xl` or `rounded-2xl` by hand; use the card token.

---

## Buttons

`UiButton` exposes one styling knob: a semantic `purpose` prop. There is no raw `color` / `variant`.

| `purpose` | Intent | Resolves to |
|-----------|--------|-------------|
| `cta` | Primary commit / page action | neutral solid (inverted) |
| `secondary` (default) | Alternative action | neutral outline |
| `quiet` | Low-emphasis: icon-only, inline, nav, alerts | neutral ghost |
| `danger` | Destructive | error soft (ghost when icon-only) |
| `link` | Tertiary action below a cta/secondary | neutral link, no chrome |

`cta` at `lg`/`xl` gets the full cursor-tracked CTA motion; smaller and `quiet` buttons stay subtle.
Standard CTAs use inverted neutral tokens.

---

## Spacing, density & motion

4pt base grid: `1 2 3 4 6 8 12 16`. Avoid `5 7 9 10 11`. Density tokens (`--density-card-padding`, `--density-element-gap`, `--density-section-gap`) are the central knobs consumed by `UiCard`: tune there, not per-page. Dashboards use the compact end; reserve generous spacing (`py-12`+) for the home screen.

Motion-v is imported directly in components (`import { m } from 'motion-v'`); there is no Nuxt module in this version. Easing tokens:

```css
--ease-standard: cubic-bezier(0.4, 0, 0.2, 1);
--ease-spring:   cubic-bezier(0.34, 1.56, 0.64, 1);
--ease-exit:     cubic-bezier(0.4, 0, 1, 1);
```

Hover/toggle 150 to 200ms standard; enter 200ms standard; leave 100 to 150ms exit; reveal-with-overshoot 400ms spring. No animation over 400ms in dashboard surfaces. The one flourish is `ScoreMark` opening once when a scan's scores arrive (`bloom`). Stagger only on initial load, never on data refresh. `prefers-reduced-motion` collapses entrances to instant opacity. Focus uses `focus-visible:ring-2`, never `focus:`.

---

## Data visualization

**A sparkline trend is always bars.** Use `UiSparkColumns`, oldest scan first, one column per scan, on a zero baseline. Tint only the last column, and only when it needs action. For full history use `TrendBars`: one row per measure, scores on a shared 0 to 100 scale. Never use `UiSparkline` for a trend.

Charts and sparklines come from the DS layer (`UiSparkColumns`, `UiStat` / `UiStats`, `UiTrend`, `UiTable*`), plus the chart-frame helpers (`UiChartFrame`, `UiChartTooltip`, `useChartHover`, `useChartBrush`, `useChartTickPlan`). Series colors resolve through `dataVizColors`; metric and score colors resolve through `useScoreColor`. A sparkline without a legend uses a neutral token. Distribution histograms color bars by threshold band via the semantic palette. Never hand-roll a chart primitive the layer already ships.

---

## Formatting

Display values go through shared formatters, never inline `toFixed` / `Intl` calls.

| Need | Source |
|------|--------|
| Friendly counts (1.2K, 45M) | `useHumanFriendlyNumber` (`formatting.ts`) |
| Plain number / percent / currency | `formatNumber`, `formatPercent`, `formatCurrency` (`formatting.ts`) |
| Relative time | `formatTimeAgo` (`formatting.ts`) |
| Trend delta % | `calcTrendPercent` (`formatting.ts`) |
| Clamp / percent-change math | `clamp`, `percentChange` (`utils/number.ts`) |
| App-side formatting helpers | `useFormat()` (`app/composables/useFormat.ts`) |

---

## Manual review checklist

Rules not enforced by components:

- Use DS wrappers, never the raw banned primitives (see Component bans).
- No new components in `layers/design-system/`: it is a mirror; app UI goes in `app/components/` or `app/features/*/components/`.
- Check the DS layer before hand-rolling any primitive (sparkline, ring, stat, skeleton, table).
- No `text-gray-*` / `slate-*` / `zinc-*` / `stone-*` literals: use semantic `--ui-*` tokens. Both light and dark must resolve.
- No hardcoded hex / rgb / rgba in templates; status color goes through `semanticColors` / `dataVizColors` / `useScoreColor`. Inline `:style` for *computed geometry* (width / height / left) or *sourced colors* is fine.
- No `bg-white` / `text-black`, no `backdrop-blur`, no glass or mesh. No decorative gradients.
- No drop shadows on cards beyond the elevation presets; overlays use `--elevation-popover`.
- No `rounded-xl` / `rounded-2xl`; cards use `--ui-card-radius`, buttons, chips, and single-line fields are pills.
- No emoji in UI copy. No bouncy easing beyond `--ease-spring`.
- `font-mono` + `truncate` + `UiTooltip` for URLs / selectors / routes in tables.
- Numeric columns right-aligned, `tabular-nums`. Tap targets ≥ 44×44px on mobile. Body text ≥ 14px (prefer 16px). Contrast AA minimum.
- "View report" is the canonical label for opening a scan result.

---

## Design Decisions

- **One header, no sidebar.** `AppShell` stays mounted on every page: mark, Agents, colour mode, and one `Run scan` action. The home screen omits that action because `ScanBar` is there. Every page shares one width, so the header never moves.
- **Site switching sits beside the site name.** `SiteSwitcher` filters by name or host from nine sites up. It keeps the section on the other site's latest scan and drops scan and route IDs. If no scan exists, it opens site history.
- **Canonical navigation refresh.** Tabs, terminal, and contrast tokens follow nuxtseo.com commit `f944d7773bf4c2a76097f8166f8fc075950e1b1e`. Preserve Unlighthouse assets and existing atmosphere tokens. The terminal uses purpose-driven buttons.
- **Agents setup uses local tools.** MCP runs through stdio. Skill instructions save manually as SKILL.md. Setup commands use the original project root and installed v1 executable.

- **DS layer is a canonical mirror, not editable in-tree.** `packages/ui/layers/design-system` is copied one-way from `nuxtseo.com`. Adopt it as-is; never add Unlighthouse-specific components there (a resync wipes them). App UI lives in `app/components/` (cross-feature) or `app/features/*/components/` (feature-local, explicit import).
- **The home screen is the front door.** There is no onboarding page. With no sites, home shows only the scan bar. `UiAtmosphere` is unused.
- **Light + dark via `system`.** The dashboard is an SPA (`ssr: false`) with `colorMode.preference: 'system'`. Every surface resolves through semantic tokens; no per-mode class pairs.
- **Chromatic Spark Strobe identity.** App tokens use emerald and zinc, with White and Warm Obsidian surfaces. The sparks are the only colour on the canvas. Standard CTAs invert to neutral (`bg-inverted`).
- **`UiButton` uses purpose.** `cta / secondary / quiet / danger / link` map to fixed color and variant pairs.
- **Mona Sans is the only text family.** One variable font drives body and display via axis tokens; Fira Code for mono. The wordmark is the single exception.
- **Two-tier elevation in CSS vars.** Components reference `--elevation-*` presets only; `.dashboard-theme` remaps `raised → flat` so dense data surfaces sit on a hairline ring.
- **`.dashboard-theme` must wrap the app root.** It was applied nowhere, so every card rendered at editorial elevation/type scale; `packages/ui/app/app.vue` now wraps `NuxtLayout`/`NuxtPage` in it, inside `UApp`.
- **Text budget and disclosure.** Keep card headers, section headers, and controls free of inline prose descriptions or decorative eyebrows. Move methodology, score formulas, and scope caveats into `UiHelpLabel` or collapsed `UiDisclosure`.
- **Canonical DS sync.** `packages/ui/layers/design-system` is synced with `nuxtseo.com` (`UiTable`, `UiProgressCircle` color/rounded, `UiSegmentedBar`, `UiDisclosure`, `UiHelpLabel`, `UiTogglePill`, `UiTrend`, `:where()` CSS seams, contrast fixes). Local `Disclosure.vue`, `DistributionBar.vue`, and `UiPillSelect.vue` were removed in favor of canonical primitives.

### Upstream queue (nuxtseo.com DS)

Local patterns that remain candidates for upstreaming:

- A threshold-aware muted variant of `UiTableTrendCell` (compare's noise-threshold pattern, currently in `features/compare/presentation.ts`).
- **Check terminology in UI.** User-facing copy uses `Check` and `Checks` (`Issues by check`, `Check changes`, `View Insights`). Internal command, config, and route identifiers (`pack.list`, `pack.run`, `/packs/[pack]`) stay unchanged.
- The findings-accordion pattern (severity + count + expandable route list), shared across check reports via `FindingsAccordion.vue`.
