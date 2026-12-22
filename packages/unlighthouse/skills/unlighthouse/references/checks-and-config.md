# Unlighthouse v1 Checks and Configuration Reference

## Built-in Checks

Run any Check with `unlighthouse pack run --scanId <id> --pack <name> --site <url>` (or MCP `pack_run`).

| Check name | What it reports |
| --- | --- |
| `overview` | Compact summary: route counts, category averages, score distribution, worst routes, and route families (`templateGroups`). |
| `cwv` | Core Web Vitals (LCP, CLS, INP, FCP, TTFB, TBT) across measured URLs with source and coverage. |
| `crux` | Chrome UX Report field p75 LCP, CLS, and INP per route (zero-config origin fallback via `crux.unlighthouse.dev` on public sites, or per-URL with `CRUX_API_KEY` / `GOOGLE_API_KEY`), plus **Lab vs Field gap analysis** (`goodLabPoorField`, `poorLabGoodField`, `aligned`). |
| `images` | Image compression, modern formats, LCP preloading, explicit dimensions, and missing `alt` attributes. |
| `a11y-quick-wins` | Accessibility violations grouped by rule with DOM element samples and fix hints. |
| `js-bundle` | Unused JS and CSS, render-blocking resources, third-party scripts, legacy polyfills, and duplicate modules. |
| `seo-basics` | Lighthouse SEO audits and crawlability checks, separating unavailable checks and coverage. |
| `best-practices` | HTTPS, security headers, console errors, deprecated APIs, and image sizing issues. |
| `insights` | Lighthouse 13 performance insights ranked by estimated time or CLS savings. |
| `agentic-browsing` | Lighthouse 13 agent readiness: WebMCP coverage, `llms.txt`, agent accessibility, and layout stability. |

Opt-in framework Check: import `@unlighthouse/core/packs/nuxt` and register it in `packs` inside `unlighthouse.config.ts`.

## Configuration (`unlighthouse.config.ts`)

Use `defineUnlighthouseConfig` from `unlighthouse/config`:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  outputPath: '.unlighthouse',
  cache: true,
  scanner: {
    device: 'mobile',
    samples: 1,
    perfConcurrency: 1,
    maxRoutes: 200,
    crawler: true,
    sitemap: true,
    robotsTxt: true,
    exclude: ['/admin/**'],
    include: ['/'],
    ignoreI18nPages: true,
  },
  routeDefinitions: {
    framework: 'nuxt', // or 'next'
    pagesDir: 'pages',
    extensions: ['vue', 'md'],
  },
  ci: {
    budget: {
      'performance': 80,
      'accessibility': 95,
      'best-practices': 90,
      'seo': 95,
    },
    reporter: 'agentSummary',
    buildStatic: false,
  },
})
```

### CI reporters

| Reporter | Output file | Best for |
| --- | --- | --- |
| `jsonSimple` / `json` | `ci-result.json` | Machine summaries of route scores. |
| `jsonExpanded` | `ci-result.json` | Full reconciled route metrics and details. |
| `csvSimple` / `csv` | `ci-result.csv` | Spreadsheet score export. |
| `csvExpanded` | `ci-result.csv` | Custom audit columns via `ci.reporterConfig.columns`. |
| `ndjson` | `ci-result.ndjson` | Streaming line-by-line processing. |
| `agentSummary` | `ci-result.md` | Compact Markdown summary tailored for AI agents and PR reviews. |
| `lighthouseServer` | Remote upload | Uploading to a Lighthouse CI server (`--lhci-host`, `--lhci-build-token`). |
| `false` | None | Enforcing budgets and assertions without writing report files. |

## Authentication

- **Basic auth**: `auth: { username, password }` or `--auth user:pass`.
- **Headers**: `extraHeaders` or `--extra-headers key=val,key2=val2`. Sent by the HTML crawler and auditors on same-origin requests only.
- **Cookies and storage**:
  - `riplh` supports `cookies`, `localStorage`, `sessionStorage`, and `indexedDb`.
  - `--auditor local` (Chrome Lighthouse) supports `localStorage`, `sessionStorage`, and `indexedDb`, and ignores `cookies`. Pass cookies via `extraHeaders.Cookie` when using `--auditor local`.
- **Hooks**: Config-file `hooks` are removed in v1. For programmatic event hooks, create a host with `createUnlighthouseHost` and attach listeners to `host.hooks`.

## Storage and `.gitignore`

Add `.unlighthouse` to `.gitignore`. Unlighthouse stores SQLite databases, compressed LHR blobs, and generated dashboards under `outputPath` (`.unlighthouse/<hostname>/<configHash>/`).
