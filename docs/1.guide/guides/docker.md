---
title: "Run Lighthouse in Docker"
description: "Run Unlighthouse site-wide Lighthouse scans in Docker containers. Dockerfile examples and CI/CD configuration."
keywords:
  - lighthouse docker
  - docker lighthouse
  - lighthouse container
  - puppeteer docker
  - lighthouse ci docker
navigation:
  title: "Docker"
relatedPages:
  - path: /integrations/ci
    title: CI Integration
  - path: /guide/guides/puppeteer
    title: Puppeteer Configuration
  - path: /guide/guides/chrome-dependency
    title: Chrome Dependency
---

Run Unlighthouse in Docker containers for consistent CI/CD environments. Docker requires special Puppeteer configuration due to sandboxing restrictions.

::warning
Docker support is community-maintained and experimental. Use the CI integration for best results.
::

## Unlighthouse Config

It's recommended you only use `unlighthouse-ci` (from `@unlighthouse/cli` or `unlighthouse`) with Docker. Hosting the client does not have known support.

Unlighthouse automatically adds `--no-sandbox` and `--disable-setuid-sandbox` when running as root. For non-root containers or extra flags such as `--disable-dev-shm-usage`, configure `puppeteerOptions.args` explicitly in `unlighthouse.config.ts`:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  puppeteerOptions: {
    headless: true,
    args: [
      '--no-sandbox',
      '--disable-setuid-sandbox',
      '--disable-gpu',
      '--ignore-certificate-errors',
    ],
  },
})
```

If you're using the `unlighthouse` binary instead of the CI integration, then you will need to tell Unlighthouse not to use the server and close when
the reports are finished.

```ts
export default defineUnlighthouseConfig({
  server: {
    open: false,
  },
  hooks: {
    'worker-finished': async () => {
      process.exit(0)
    },
  },
})
```

## Docker File

Please see the following community repos:

- [indykoning: Unlighthouse Docker](https://github.com/indykoning/unlighthouse-docker)
