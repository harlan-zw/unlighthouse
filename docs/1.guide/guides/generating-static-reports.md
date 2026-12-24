---
title: "Generating Static Reports"
description: "Export a standalone static Unlighthouse dashboard from the CI runner or host API."
navigation:
  title: "Static Reports"
relatedPages:
  - path: /integrations/ci
    title: CI Integration
  - path: /guide/guides/config
    title: Configuration
  - path: /guide/recipes/client
    title: UI Customization
---

The CI executable can export a dashboard after a successful scan.

```sh
pnpm add -D unlighthouse@beta
pnpm exec unlighthouse-ci --site https://example.com --build-static --reporter json
```

The runner prints the report directory as `Built static report at <path>`.

## Publish the report

Upload the complete directory to a static host such as GitHub Pages, Netlify, Cloudflare Pages, or S3.
The report includes its scan data and needs no Unlighthouse server.
Open it through a web server, rather than from the file system.

::warning
The directory also holds the scan storage. Restrict access to the host if your results are private.

Reports built with v1.0.0-beta.7 or earlier v1 betas contain your resolved config, including `auth`, `cookies`, `extraHeaders`, browser storage values, and API keys. If a scan used credentials, rebuild its report with a newer version before publishing.
::

GitHub Pages branch deployments skip the `_nuxt` directory by default. Add an empty `.nojekyll` file to the root of the published branch.

### Host under a sub-path

Set `--router-prefix` when the report is not at the domain root, as with GitHub Pages project sites:

```sh
pnpm exec unlighthouse-ci --site https://example.com --build-static --router-prefix /reports/
```

Serve the directory at the same path, such as `https://example.com/reports/`.

## Programmatic export

```ts
import { createUnlighthouseHost } from 'unlighthouse'

const host = await createUnlighthouseHost({
  userConfig: { site: 'https://example.com' },
  behavior: { ws: null },
})
const crawl = await host.start()
await crawl.done
host.runtimeSettings.currentScanId = crawl.scanId
await host.generateClient({ static: true })
await host.close?.()
```

## CI result files

JSON exports use `ci-result.json`; CSV exports use `ci-result.csv`.
These exports are separate from the static dashboard.
See [CI Integration](/integrations/ci) for reporter selection and device rows.
