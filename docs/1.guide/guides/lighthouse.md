---
title: "Lighthouse Configuration"
description: "Customize Google Lighthouse audit settings, categories, and performance thresholds within Unlighthouse scans."
keywords:
  - lighthouse options
  - lighthouse configuration
  - lighthouse categories
  - customize lighthouse
  - lighthouse audit settings
navigation:
  title: "Lighthouse Config"
relatedPages:
  - path: /guide/guides/device
    title: Device Configuration
  - path: /api-doc/config
    title: Config Reference
  - path: /glossary
    title: Core Web Vitals Glossary
---

# Lighthouse Configuration

Customize audit categories, performance thresholds, and behavior through the `lighthouseOptions` configuration key. Unlighthouse passes these options directly to Google Lighthouse.

Unlighthouse v1 runs **Lighthouse 13**. See the [Lighthouse 13 release notes](https://github.com/GoogleChrome/lighthouse/releases) for the full changelog; the additions that affect Unlighthouse are the new `agentic-browsing` category and the expanded insight audits, both covered below.

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  lighthouseOptions: {
    throttlingMethod: 'devtools',
  },
})
```

For complete options, see the [Lighthouse Configuration docs](https://github.com/GoogleChrome/lighthouse/blob/master/docs/configuration.md).

## Aliases

Unlighthouse aims to minimise and simplify configuration, where possible.

For this reason, several configuration aliases are provided for your convenience.

- [Switching device: mobile and desktop](/guide/guides/device)
- [Toggle Throttling](/guide/guides/device#network-throttling)

You can always configure lighthouse directly if you are comfortable with the configuration.

## Selecting Categories

By default, Unlighthouse will scan the categories: `'performance', 'accessibility', 'best-practices', 'seo', 'agentic-browsing'`.

The Performance category uses Lighthouse lab measurements, including LCP, CLS, and TBT.
TBT is a responsiveness diagnostic, not a Core Web Vital.
Core Web Vitals are LCP, INP, and CLS. A field assessment requires eligible real-user measurements.
The `agentic-browsing` category is new in Lighthouse 13 (see below).

It can be useful to remove certain categories from being scanned to improve scan times. The Unlighthouse UI will adapt
to any categories you select.

### Only Performance

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  lighthouseOptions: {
    onlyCategories: ['performance'],
  },
})
```

## Plugins

Install the plugin and `lighthouse` in your project, then list the plugin in `lighthouseOptions.plugins`:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  auditor: { name: 'local' },
  lighthouseOptions: {
    plugins: ['lighthouse-plugin-example'],
  },
})
```

Plugins need the `local` auditor. The default `riplh` auditor skips them and logs a warning.
Run Unlighthouse from the project directory so Lighthouse can find the plugin.
If you set `onlyCategories`, include the plugin name in the list.

Each plugin adds a category named after its package to the route report and CI exports.
The dashboard tables do not add a column for it.

## Agentic Browsing (Lighthouse 13)

Lighthouse 13 adds the `agentic-browsing` category, which measures how well a page can be driven by AI agents. Unlighthouse scans it by default and surfaces it as a fifth score alongside performance, accessibility, best-practices, and SEO.

Chrome's [agentic browsing scoring docs](https://developer.chrome.com/docs/lighthouse/agentic-browsing/scoring) mark this category as experimental. Current Chrome guidance requires Chrome 150 or later for the category, and WebMCP-specific audits require the WebMCP origin trial. Unlighthouse enables the DevTools WebMCP feature flag for local Lighthouse launches, but the final result still depends on the Chrome binary and remote browser service you run against.

Unlike the traditional categories, agentic browsing is displayed as a fraction rather than a 0-100 gauge. Unlighthouse preserves that display mode in the UI, API, and JSON reports.

The category rolls up these audits:

- `agent-accessibility-tree`: checks whether the page accessibility tree is usable by an agent.
- `webmcp-registered-tools`: checks whether the page registers [WebMCP](https://github.com/webmachinelearning/webmcp) tools.
- `webmcp-form-coverage`: measures how many forms are exposed as agent-callable tools.
- `webmcp-schema-validity`: validates registered tool schemas.
- `cumulative-layout-shift`: checks whether layout shifts interfere with agent interaction.
- `llms-txt`: checks whether an optional `llms.txt` file follows Lighthouse recommendations.

The built-in [`agentic-browsing` check](/api-doc#checks) reconciles these across every route into a single readiness report (WebMCP coverage, `llms.txt` presence, agent-accessibility pass rate). Drop the category to skip the work:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  lighthouseOptions: {
    onlyCategories: ['performance', 'accessibility', 'best-practices', 'seo'],
  },
})
```

### Adapter support

| Auditor adapter | Agentic browsing support | Notes |
| --- | --- | --- |
| `riplh` (default) | Yes | Static analysis checks `agentic-browsing` rules directly. Pass `CHROME_FLAGS="--enable-features=DevToolsWebMCPSupport"` when running the browser layer with Chrome 150+ for WebMCP origin-trial checks (only `--auditor local` auto-adds that flag). |
| Local Lighthouse (`local`) | Yes, with compatible Chrome | Unlighthouse launches Chrome with `DevToolsWebMCPSupport` enabled unless you explicitly disable that Chrome feature. Use Chrome 150+ for full category support. |
| Cloudflare Lighthouse Container | Depends on Browser Run Chrome | The Worker passes Lighthouse flags and device through to the Container; the Container runs Lighthouse over CDP. WebMCP coverage depends on the remote Browser Run CDP surface. |
| Remote Lighthouse | Configurable | The default Browserless-compatible transport sends `{ url, config }`. Use a custom transport when your remote service accepts Lighthouse flags, and narrow `capabilities.categories` if the vendor is not on Lighthouse 13 or does not expose WebMCP. |
| PageSpeed Insights | No | PSI does not support `agentic-browsing`; Unlighthouse rejects that category before calling the API. |
| Cloudflare edge `riplh` (`@unlighthouse/cloudflare/auditors/riplh`) | Static only | Static analysis covers `agentic-browsing` rules, while Cloudflare Browser Rendering bindings do not expose Chrome feature flags for WebMCP origin-trial audits. |

## Insight Audits

Lighthouse insight audits retain their native IDs and titles.
Timing savings use milliseconds. CLS savings are dimensionless.
The `insights` check groups affected URLs and estimates for each metric.
`priorityOrderByMetric` ranks insights within each metric.
`worstRoutesByMetric` lists the largest estimates for that metric.
The main insight list follows native ID order. Estimates across metrics are not additive.
