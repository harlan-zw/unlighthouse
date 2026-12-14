---
title: "Unlighthouse --desktop Flag & Device Configuration"
description: "Run Unlighthouse in desktop mode with the --desktop flag: npx unlighthouse --site <url> --desktop. Configure mobile, desktop, or custom viewports with throttling."
keywords:
  - unlighthouse --desktop
  - unlighthouse --desktop flag
  - unlighthouse cli --desktop flag
  - unlighthouse cli desktop option
  - unlighthouse cli desktop flag
  - lighthouse mobile
  - lighthouse desktop
  - lighthouse device emulation
  - lighthouse viewport
  - lighthouse throttling
  - mobile performance testing
navigation:
  title: "Device Configuration"
relatedPages:
  - path: /guide/guides/lighthouse
    title: Lighthouse Configuration
  - path: /api-doc/config
    title: Config Reference
  - path: /glossary
    title: Core Web Vitals Glossary
---

Run Unlighthouse in desktop mode with the `--desktop` flag:

```bash
npx unlighthouse --site https://example.com --desktop
```

This overrides the default mobile emulation and scans every page using a desktop viewport. Prefer a config file? Set `scanner.device: 'desktop'` instead.

## When to use `--desktop`

Mobile is the default because Google uses mobile-first indexing. But desktop scans still matter for:

- B2B SaaS dashboards
- Admin panels and internal tools
- Documentation sites
- Benchmarking against PageSpeed Insights desktop scores

Use `--desktop` or `--mobile` on the CLI to override `scanner.device` from your config file.

## Device Types

### Desktop Scanning

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  scanner: {
    device: 'desktop',
  },
})
```

### Mobile Scanning (Default)

```ts
export default defineUnlighthouseConfig({
  scanner: {
    device: 'mobile',
  },
})
```

## Custom Dimensions

Because Unlighthouse derives `lighthouseOptions.screenEmulation` and `puppeteerOptions.defaultViewport` from `scanner.device` during config resolution, override both inside `hooks['resolved-config']` to test custom viewport dimensions:

```ts
export default defineUnlighthouseConfig({
  hooks: {
    'resolved-config': (config) => {
      config.lighthouseOptions.screenEmulation = {
        mobile: false,
        width: 1800,
        height: 1000,
        deviceScaleFactor: 1,
        disabled: false,
      }
      config.puppeteerOptions.defaultViewport = {
        width: 1800,
        height: 1000,
        deviceScaleFactor: 1,
        isMobile: false,
      }
    },
  },
})
```

## Network Throttling

Throttling simulates a slower network without extra CPU slowdown (`cpuSlowdownMultiplier: 1`). Set `lighthouseOptions.throttling` directly if you also want CPU throttling:

```ts
export default defineUnlighthouseConfig({
  scanner: {
    throttle: true,
  },
})
```

::note
Throttling is enabled by default for remote sites and disabled for local sites, such as `localhost`. Set `scanner.throttle` to `true` or `false` to override it.
::
