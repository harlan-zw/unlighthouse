---
title: "Chrome Options"
description: "Configure Chrome flags, Lighthouse options, and audit concurrency in Unlighthouse v1."
navigation:
  title: "Chrome Options"
relatedPages:
  - path: /guide/guides/chrome-dependency
    title: Chrome Dependency
  - path: /guide/guides/authentication
    title: Authentication
  - path: /guide/guides/docker
    title: Docker
---

Browser-backed audits use the default `riplh` browser layer (Layer 2) or `--auditor local` (Google Lighthouse through Chrome Launcher).
Both replace the previous Puppeteer cluster.

## Chrome arguments

Set `CHROME_FLAGS` for Chrome process arguments. It applies to both the default `riplh` browser layer and `--auditor local`:

```sh
CHROME_FLAGS="--no-sandbox --disable-setuid-sandbox" pnpm exec unlighthouse --site http://localhost:3000
```

Both auditors launch Chrome in headless mode and check `RIPLH_CHROME_PATH` then `CHROME_PATH`.
Install Chrome where Unlighthouse can find it, or allow automatic Chrome download fallback.

## Lighthouse options

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  lighthouseOptions: {
    onlyCategories: ['performance', 'accessibility'],
  },
})
```

Use [Device Configuration](/guide/guides/device) for device emulation.
Use [Authentication](/guide/guides/authentication) for browser storage seeding.

## Concurrency

Use `scanner.perfConcurrency: 'serial'` to protect performance measurements from concurrent audits.
Parallel performance audits trade measurement reliability for throughput.

## Legacy options

`puppeteerOptions` and `puppeteerClusterOptions` do not configure the local auditor.
Puppeteer page hooks, custom page objects, and cluster methods have no direct replacement.
Use the [migration guide](/guide/guides/migrating-to-v1) to assess custom browser flows.
