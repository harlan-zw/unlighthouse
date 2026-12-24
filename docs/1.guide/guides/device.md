---
title: "Unlighthouse --desktop Flag & Device Configuration"
description: "Run Unlighthouse in desktop mode with the --desktop flag: pnpm exec unlighthouse --site <url> --desktop. Configure mobile, desktop, or multi-device matrix scans with throttling."
keywords:
  - unlighthouse --desktop
  - unlighthouse --desktop flag
  - unlighthouse cli --desktop flag
  - unlighthouse cli desktop option
  - unlighthouse cli desktop flag
  - unlighthouse --device desktop
  - unlighthouse cli device desktop option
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
pnpm exec unlighthouse --site https://example.com --desktop
```

This overrides the default mobile emulation and scans every page using a desktop viewport. Prefer a config file? Set `scanner.device: 'desktop'` instead.

## When to use `--desktop`

Mobile is the default because Google uses mobile-first indexing. But desktop scans still matter for:

- B2B SaaS dashboards (95%+ desktop traffic)
- Admin panels and internal tools
- Documentation sites
- Benchmarking against PageSpeed Insights desktop scores

The `--desktop` flag is equivalent to the `--device desktop` long form and takes precedence over any config file setting.

## Device matrix

Use `--device mobile,desktop` to audit both device profiles.
Each route has one report per device.

```sh
pnpm exec unlighthouse-ci --site https://example.com --device mobile,desktop --reporter json
```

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
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  scanner: {
    device: 'mobile',
  },
})
```

## Custom Dimensions

::note
Unlighthouse v1 locks `screenEmulation` to the two `formFactor` presets (`mobile`: 412x823, `desktop`: 1350x940). Browser auditors overwrite custom `lighthouseOptions.screenEmulation` values from the selected device profile.
::

## Network Throttling

Throttling simulates slower network and CPU conditions for more realistic performance testing:

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  scanner: {
    throttle: true,
  },
})
```

::note
Throttling is automatically enabled for production sites and disabled for localhost and CI environments by default.
Each device uses its own network profile. Set `lighthouseOptions.throttling` to apply one profile to every device.
::
