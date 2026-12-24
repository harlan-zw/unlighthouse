---
name: unlighthouse
description: Run sitewide Google Lighthouse 13, fast riplh audits, and Chrome UX Report (CrUX) lab-vs-field gap analysis across every route with Unlighthouse v1 (unlighthouse CLI, unlighthouse-ci, and unlighthouse-mcp). Use whenever a task mentions unlighthouse, unlighthouse-ci, unlighthouse-mcp, sitewide Lighthouse or Core Web Vitals scans, CrUX field data or lab-vs-field gaps, riplh static or browser audits, CI performance budgets or scan comparisons, unlighthouse.config.ts, defineUnlighthouseConfig, sitewide accessibility, SEO, bundle, image, or agentic-browsing checks, or troubleshooting a scan that hangs, skips JS-rendered links, ignores cookies, or cannot find a stored scan.
license: MIT
compatibility: "Requires Node.js >=24.13.1."
---

# unlighthouse

Scan an entire site with fast `riplh` checks, full Google Lighthouse 13, and Chrome UX Report (CrUX) real-user field data.
Unlighthouse joins lab audits and field p75 metrics per route, runs ten built-in Checks, enforces CI budgets, and diffs scans.
Requires Node.js `>=24.13.1`. Docs: https://unlighthouse.dev/v1/guide/getting-started/installation

## Pick the right command

Install the `unlighthouse` package (do not install deprecated `@unlighthouse/cli`, `@unlighthouse/nuxt`, `@unlighthouse/vite`, or `@unlighthouse/webpack`). It ships three binaries:

- **Projected subcommands (`unlighthouse <group> <command>`)**: best for agents and scripts. Each subcommand runs once, outputs JSON (or NDJSON with `$schema` when stdout is not a TTY or `--agent` is set), closes database and browser handles, and exits.
- **`unlighthouse-ci`**: best for CI gates, score budgets (`--budget`), static HTML dashboards (`--build-static`), scan diffs (`--compare`), and exported report files (`ci-result.json`, `ci-result.csv`, `ci-result.md`). Exits 0 on pass and 1 on failure.
- **`unlighthouse-mcp`**: local stdio MCP server exposing 26 tools (`scan_start`, `scan_summary`, `pack_list`, `pack_summaries`, `pack_run`, `route_audits`, `route_rescan`, `query_sql`, `compare_run`, and more).
- **Bare `unlighthouse --site <url>`**: starts the interactive dashboard on `http://127.0.0.1:5678` and stays open until killed. Never run it in a non-interactive script or agent shell.

## Core workflow: combine fast sweeps, full Chrome, and CrUX field data

No single audit mode sees everything. Use these three layers together:

| Layer | Command / Flags | What it catches |
| --- | --- | --- |
| 1. Sitewide fast sweep (default) | `--auditor riplh --layer auto` | Audits 150+ routes in seconds via static Layer 1 plus Chrome Layer 2 escalation. Finds sitewide SEO, contrast tokens, heading order, labels, links, and agentic-browsing gaps. |
| 2. Route family Chrome Lighthouse 13 | `--auditor local --urls "/,/docs/..."` | Runs full local Chrome Lighthouse on 1 to 2 representative URLs per route family. Catches rendered syntax-token contrast, full LCP breakdown, unused JS, and network payload weight. |
| 3. Real-user CrUX field data | Built-in origin proxy (zero config), or `CRUX_API_KEY` / `GOOGLE_API_KEY` for per-URL CrUX | Joins field p75 LCP, CLS, and INP against lab verdicts to expose **Lab vs Field gaps** (`goodLabPoorField`, `poorLabGoodField`, `aligned`), and saves 25-week `scan_crux` history. |

Other auditor options:
- `--auditor riplh --layer static`: Chrome-free static pass (fastest in minimal CI containers).
- `--auditor riplh --layer browser`: forces Chrome Layer 2 on every route.
- `--auditor psi`: uses PageSpeed Insights (`GOOGLE_API_KEY` or `UNLIGHTHOUSE_GOOGLE_API_KEY`).

Only pass `--layer` with `--auditor riplh`. Combining `--layer` with `--auditor local` fails with `INPUT_INVALID`.

## Agent audit and fix loop

Run from the directory that holds (or should hold) `.unlighthouse/`, because default `outputPath` resolves relative to the working directory.

### 1. Run a sitewide scan

```bash
# Sitewide sweep (with CrUX field enrichment when CRUX_API_KEY is available)
CRUX_API_KEY="$CRUX_API_KEY" npx unlighthouse scan start --site https://example.com
```

`unlighthouse scan start` waits until the scan completes and prints JSON with `scanId`, `status`, `discovered`, `scanned`, and `failed`.

### 2. Triage compactly first

```bash
# Sub-1KB overview: category averages, distribution, worst 5 routes, route families
npx unlighthouse scan summary --scanId <scanId> --site https://example.com

# Issue counts across all 10 built-in Checks
npx unlighthouse pack summaries --scanId <scanId> --site https://example.com
```

Pass `--device mobile` or `--device desktop` on multi-device matrix scans so summaries stay scoped to one device.

### 3. Surface Lab vs Field CrUX gaps and failing Checks

```bash
# Real-user CrUX p75 joined with lab results (prioritize goodLabPoorField routes)
npx unlighthouse pack run --scanId <scanId> --pack crux --site https://example.com

# Drill into every Check that reported issues
npx unlighthouse pack run --scanId <scanId> --pack a11y-quick-wins --site https://example.com
npx unlighthouse pack run --scanId <scanId> --pack seo-basics --site https://example.com
npx unlighthouse pack run --scanId <scanId> --pack agentic-browsing --site https://example.com
npx unlighthouse pack run --scanId <scanId> --pack insights --site https://example.com
```

Public sites get origin-level CrUX field data and 25-week `scan_crux` history automatically through `https://crux.unlighthouse.dev` (disable with `UNLIGHTHOUSE_CRUX_PROXY_URL=false`). Export `CRUX_API_KEY`, `UNLIGHTHOUSE_GOOGLE_API_KEY`, or `GOOGLE_API_KEY` (or set `googleApiKey` in `unlighthouse.config.ts`) to upgrade to per-URL CrUX plus desktop history.

### 3b. Cross-table analysis with read-only SQL

When built-in Checks do not slice the data the way you need (for example, joining `scan_routes`, `pack_runs`, and `scan_crux` across scans), query SQLite directly with `query sql`:

```bash
# Inspect all 8 tables, column types, grain, and row counts
npx unlighthouse query sql --schema --site https://example.com

# Run a read-only SELECT or WITH query (also supports --file query.sql and --stdin)
npx unlighthouse query sql --site https://example.com --limit 25 \
  --sql "SELECT path, score_performance, lcp, cls FROM scan_routes ORDER BY lcp DESC"
```

### 4. Spot-check route families with full Chrome Lighthouse

Run `unlighthouse-ci --auditor local` on one representative URL per route family (add `--throttle` when auditing `localhost` to reproduce mobile 4G LCP):

```bash
npx unlighthouse-ci --site https://example.com --auditor local \
  --urls "/,/docs/getting-started,/blog/example" \
  --reporter agentSummary --no-cache
```

### 5. Inspect route-level audit items and fix root causes

```bash
npx unlighthouse route audits --scanId <scanId> --url https://example.com/pricing --site https://example.com --category accessibility
```

Fix shared tokens, layouts, and components first so one change clears entire route families.
Before fixing `seo-basics` `is-crawlable` findings, verify whether the routes intentionally carry `noindex` (for example, duplicate beta docs).

### 6. Re-scan and compare until clean

- Re-audit a single route fast:
  ```bash
  npx unlighthouse route rescan --scanId <scanId> --url https://example.com/pricing --site https://example.com
  npx unlighthouse pack run --scanId <scanId> --pack a11y-quick-wins --refresh --site https://example.com
  ```
- Re-scan the full site and generate a diff:
  ```bash
  npx unlighthouse scan start --site https://example.com
  npx unlighthouse compare markdown --baseScanId <oldId> --currentScanId <newId> --site https://example.com
  ```

For all projected CLI subcommands, exit codes, and MCP tools, read [references/cli-and-mcp.md](references/cli-and-mcp.md).

## CI budgets, comparisons, and config

```bash
npx unlighthouse-ci --site https://staging.example.com --budget 80 --reporter agentSummary
npx unlighthouse-ci --site https://staging.example.com --compare latest --compare-output diff.md
```

Configure `unlighthouse.config.ts` with `defineUnlighthouseConfig`:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://staging.example.com',
  scanner: {
    exclude: ['/admin/**', '/api/**'],
    maxRoutes: 100,
    samples: 1,
  },
  ci: {
    budget: {
      'performance': 80,
      'accessibility': 95,
      'best-practices': 90,
      'seo': 95,
    },
    reporter: 'jsonExpanded',
  },
})
```

For all 10 built-in Checks, CrUX configuration, CI reporters, and authentication options, read [references/checks-and-config.md](references/checks-and-config.md).

## Traps that waste time

- **Omitting `--site` or switching directories on follow-up subcommands**: Storage lives at `<outputPath>/<hostname>/<configHash>/` relative to the current working directory. Always run follow-up subcommands from the same working directory with the exact same `--site`, or you will hit `SCAN_NOT_FOUND`.
- **Expecting `--enable-javascript` to crawl SPA links**: The v1 crawler fetches server-rendered HTML with native `fetch` and never runs JS to discover links. Provide `scanner.sitemap` or explicit `urls` for client-rendered navigation.
- **Expecting `robots.txt` `Disallow` or `dynamicSampling` to filter routes**: In v1, `scanner.robotsTxt` reads `/robots.txt` only to find sitemap URLs. It does not enforce `Disallow` exclusions, and legacy `dynamicSampling` is inactive. Use `scanner.exclude` and `scanner.maxRoutes`.
- **Passing `cookies` with `--auditor local`**: `riplh` applies `cookies` in Layer 1 and Layer 2, while `--auditor local` ignores `cookies`. Use `extraHeaders.Cookie` with `--auditor local`.
- **Stale Check cache after `route rescan`**: Check reports cache by `(scanId, packName, packVersion, device)`. Pass `--refresh` to `pack run` after rescanning routes.
- **Localhost scan artifacts**: Scanning `http://127.0.0.1` or `http://localhost` triggers `is-on-https` and `modern-http-insight` failures and disables network throttling by default. Pass `--throttle` to test mobile LCP locally.
- **CI preserves cache by default in v1**: Unlike 0.x, `unlighthouse-ci` keeps `.unlighthouse` unless you pass `--no-cache`.
- **Glossary alignment**: Call analyses **Checks** in user-facing output while keeping the literal CLI and MCP command identifiers (`pack list`, `pack summaries`, `pack run`, `pack_list`, `pack_summaries`, `pack_run`).
