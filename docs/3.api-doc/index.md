---
title: "API Reference"
description: "Complete API reference for Unlighthouse core functions, context methods, and hooks system for building custom integrations."
keywords:
  - unlighthouse api
  - unlighthouse programmatic
  - createUnlighthouse
  - useUnlighthouse
  - unlighthouse hooks
  - unlighthouse integration api
navigation:
  title: "API Reference"
relatedPages:
  - path: /api-doc/config
    title: Config Reference
  - path: /api-doc/glossary
    title: Glossary
  - path: /guide/guides/config
    title: Configuration Guide
---

Programmatic API for building custom integrations and extending Unlighthouse functionality. Use these functions to create custom providers, respond to scan events, and integrate with your build tools.

## Core Package

Functions from `@unlighthouse/core`:

### `createUnlighthouse()`{lang="ts"}

- **Type:** `(userConfig: UserConfig, provider?: Provider) => Promise<UnlighthouseContext>`{lang="ts"}

  This is the entry point to using Unlighthouse, it will initialise Unlighthouse with the provided configuration and an optional provider.

  When no provider is given, a default provider is created which will try and resolve route definitions and URLs.

  ```ts
  import { createUnlighthouse } from '@unlighthouse/core'

  createUnlighthouse(
    // config
    { configFile: 'mysite.config.ts' },
    // provider
    {
      name: 'custom',
      // some custom implementation to find the route definitions
      routeDefinitions: () => generateRouteDefinitions(),
    }
  )
  ```

### `defineUnlighthouseConfig()`{lang="ts"}

- **Type:** `(config: UserConfig) => DefineConfig<UserConfig, ConfigLayerMeta>`{lang="ts"}

  Exported from `unlighthouse/config` (not `@unlighthouse/core`). A simple define wrapper that returns your config with type support for `unlighthouse.config.ts`.

  Powered by [c12](https://github.com/unjs/c12).

  ```ts
  import { defineUnlighthouseConfig } from 'unlighthouse/config'

  export default defineUnlighthouseConfig({
    site: 'harlanzw.com'
  })
  ```

### `generateClient()`{lang="ts"}

- **Type:** `(options?: GenerateClientOptions, unlighthouse?: UnlighthouseContext) => Promise<void>`{lang="ts"}

  This copies over the client from `@unlighthouse/client` to be used to render our scan details.

  It's publicly exposed to provide a tight integration for custom client builds, such as the CI build.

  ```ts
  import { generateClient } from '@unlighthouse/core'

  // ...
  logger.info('Generating static client.')
  await generateClient({ static: true })
  logger.success(`Static client generated at \`${unlighthouse.runtimeSettings.generatedClientPath}\`, ready for hosting.`)
  ```

### `useUnlighthouse()`{lang="ts"}

- **Type:** `() => UnlighthouseContext`{lang="ts"}

  Unlighthouse makes use of a [Composition API](https://github.com/unjs/unctx) to retain the core state. This allows you to access unlighthouse _anywhere_,
  which is great to avoid transferring state between your logic.

  ```ts
  import { useUnlighthouse } from '@unlighthouse/core'

  // access the lighthouse context, pick out the worker
  const { worker } = useUnlighthouse()
  // force whichever route matches home.md to be re-scanned
  worker.invalidateFile('/home.md')
  ```

### `useLogger()`{lang="ts"}

- **Type:** `() => ConsolaInstance`{lang="ts"}

  Get the global logger instance. This is useful for tight unlighthouse integrations which want to make use of the
  `debug` config.

  ```ts
  import { useLogger } from '@unlighthouse/core'

  // you need to instantiate the logger to get the instance
  const logger = useLogger()
  logger.debug('Something weird has happened')
  ```

## @unlighthouse/server

Functions exposed from the `@unlighthouse/server` package.

This package is used for instances where unlighthouse is running without a provider which has an accessible web server. For instance
running Unlighthouse with the `cli` provider will use this package.

### `createServer()`{lang="ts"}

- **Type:** `() => Promise<{ app: any, server: any }>`{lang="ts"}

  Creates a [h3](https://github.com/unjs/h3) app which uses [listhen](https://github.com/unjs/listhen) as a web server.
  This is used to host the API and the client.

  ```ts
  import { createServer } from '@unlighthouse/server'

  // ...
  const { server, app } = await createServer()
  // server is an instance of listhen, app is an instance of h3
  await unlighthouse.setServerContext({ url: server.url, server: server.server, app })
  await unlighthouse.start()
  ```

## Unlighthouse Context

Functions exposed from unlighthouse context provided by `useUnlighthouse()` or `createUnlighthouse()`.

### `start()`{lang="ts"}

- **Type:** `() => Promise<UnlighthouseContext>`{lang="ts"}

  Start the client and the queue worker. A server context must be provided before this function is called.

### `setCiContext()`{lang="ts"}

- **Type:** `() => Promise<UnlighthouseContext>`{lang="ts"}

  Running Unlighthouse via CI does not require a server or the client, so we have a special utility for it.

### `setServerContext()`{lang="ts"}

- **Type:** `(arg: ServerContextArg) => Promise<UnlighthouseContext>`{lang="ts"}

  To use Unlighthouse with a client, it needs a server / app to register the API and client middleware.

### `setSiteUrl()`{lang="ts"}

- **Type:** `(url: string) => void`{lang="ts"}

  Sets the site URL that will be scanned if it's not known at initialisation.

## Hooks

Unlighthouse provides hooks using [hookable](https://github.com/unjs/hookable) which allow you tailor the core behaviour.

Hooks can be accessed on the `hooks` property of the context and will always return a `Promise<void>|void`.

```ts
export type HookResult = Promise<void> | void
```

```ts
import { useUnlighthouse } from '@unlighthouse/core'

const { hooks } = useUnlighthouse()

hooks.hook('task-complete', (path, response) => {
  console.log('task is finished at path', path)
})
```

### `site-changed`{lang="ts"}

- **Type:** `(site: string) => HookResult`{lang="ts"}

  It's possible the site is not known at initialisation, this hook is called when it's set or changed.

  ```ts
  hooks.hook('site-changed', (site) => {
    // generate payload for site
  })
  ```

### `resolved-config`{lang="ts"}

- **Type:** `(resolvedConfig: ResolvedUserConfig) => HookResult`{lang="ts"}

  Fired once user configuration has been resolved. Useful for mutating resolved options such as `client.columns`, `lighthouseOptions.screenEmulation`, or `puppeteerOptions.defaultViewport`.

### `worker-finished`{lang="ts"}

- **Type:** `() => HookResult`{lang="ts"}

  Called when the worker has finished processing all queued routes. Will be called multiple times if routes are re-queued.

  Mostly useful for the CI environment.

  ```ts
  hooks.hook('worker-finished', () => {
    console.log('all done :)')
  })
  ```

### `route-definitions-provided`{lang="ts"}

- **Type:** `(routeDefinitions: any[]) => HookResult`{lang="ts"}

  When route definitions are provided to Unlighthouse this function will be called useful for delaying internal logic
  until the definitions are found.

### `visited-client`{lang="ts"}

- **Type:** `() => HookResult`{lang="ts"}

  Called when a user visits the path of `@unlighthouse/client` for the first time. Useful for starting the worker on-demand.

  ```ts
  // only start when the user wants to see the client
  hooks.hookOnce('visited-client', () => {
    unlighthouse.start()
  })
  ```

### `task-added`{lang="ts"}

- **Type:** `(path: string, response: UnlighthouseRouteReport) => HookResult`{lang="ts"}

  Fired when a new task is added to the queue worker.

### `task-started`{lang="ts"}

- **Type:** `(path: string, response: UnlighthouseRouteReport) => HookResult`{lang="ts"}

  Fired when a task has started to work.

### `task-complete`{lang="ts"}

- **Type:** `(path: string, response: UnlighthouseRouteReport, taskName: string) => HookResult`{lang="ts"}

Fired when a task has completed its work.

### `discovered-internal-links`{lang="ts"}

- **Type:** `(path: string, internalLinks: string[]) => HookResult`{lang="ts"}

Fired when a path discovered internal links, used for "crawl" mode.

### `puppeteer:before-goto`{lang="ts"}

- **Type:** `(page: Page) => HookResult`{lang="ts"}

Fired before Lighthouse navigates the page to its URL.
Unlighthouse re-applies the configured cookies, extra headers and
user agent before it calls this hook.

Use it to prepare the page. For example, intercept requests, inject a
script, or seed extra state.

### `authenticate`{lang="ts"}

- **Type:** `(page: Page) => HookResult`{lang="ts"}

Fired once before scanning starts to run programmatic authentication on the Puppeteer page. See [Authentication](/guide/guides/authentication#programmatic-login-complex-flows).
