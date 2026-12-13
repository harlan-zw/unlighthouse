---
title: "webpack Migration"
icon: i-logos-webpack
description: "Run Unlighthouse alongside a webpack development or preview server after migrating from the removed webpack integration."
keywords:
  - webpack lighthouse
  - webpack performance
  - webpack lighthouse migration
navigation:
  title: "webpack migration"
deprecated: true
relatedPages:
  - path: /integrations/cli
    title: CLI Integration
  - path: /integration-deprecations
    title: Deprecation Notice
  - path: /guide/guides/config
    title: Configuration
---

# webpack migration

::warning
`@unlighthouse/webpack` was removed in Unlighthouse v1. Remove it from `package.json` and your webpack configuration. Use the [CLI](/integrations/cli) or [CI runner](/integrations/ci) instead. See [the deprecation notice](/integration-deprecations).
::

## Development

Start your webpack dev server as usual:

```bash
pnpm webpack serve
```

Then run Unlighthouse against it from another terminal:

```bash
npx unlighthouse --site http://localhost:8080
```

You can rescan individual routes from the dashboard while developing without coupling scans to webpack hooks.

## Build and CI

Serve your built bundle from an earlier process or CI service step, or target a deployed preview URL:

```bash
npx unlighthouse-ci --site http://localhost:8080
```

## Configuration

Move options previously passed to `Unlighthouse({ ... })` into `unlighthouse.config.ts`:

```ts [unlighthouse.config.ts]
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  scanner: {
    device: 'desktop',
  },
})
```

See [route definitions](/guide/guides/route-definitions) if your project uses file-based routing.
