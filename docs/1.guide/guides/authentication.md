---
title: "Authentication"
description: "Audit authenticated pages using basic auth, request headers, cookies, localStorage, sessionStorage, and IndexedDB."
navigation:
  title: "Authentication"
relatedPages:
  - path: /guide/guides/debugging
    title: Debugging
  - path: /guide/guides/puppeteer
    title: Chrome Options
  - path: /guide/guides/config
    title: Configuration
---

Both the default `riplh` auditor and `--auditor local` support basic auth, request headers, and browser storage seeding.
Neither auditor exposes Puppeteer pages for interactive login.

## Basic auth

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  auth: { username: process.env.SCAN_USERNAME || '', password: process.env.SCAN_PASSWORD || '' },
})
```

Keep credentials in environment variables.

## Headers and cookie headers

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  extraHeaders: {
    Authorization: `Bearer ${process.env.SCAN_TOKEN || ''}`,
    Cookie: `session=${process.env.SCAN_SESSION || ''}`,
  },
})
```

Headers reach `htmlCrawler`, fetch helpers, and both `riplh` and `--auditor local`.
The `cookies` config option works with `htmlCrawler` and the default `riplh` auditor, while `--auditor local` ignores `cookies` and requires `extraHeaders.Cookie`.

## Browser storage

```ts
import { defineUnlighthouseConfig } from 'unlighthouse/config'

export default defineUnlighthouseConfig({
  site: 'https://example.com',
  localStorage: { token: process.env.SCAN_TOKEN || '' },
  sessionStorage: { session: process.env.SCAN_SESSION || '' },
  indexedDb: {
    app: {
      stores: {
        auth: {
          keyPath: 'id',
          records: [{ id: 'current', token: process.env.SCAN_TOKEN || '' }],
        },
      },
    },
  },
})
```

Unlighthouse seeds these values before auditing the page.
Match the storage keys your application reads.

## Protected route discovery

`htmlCrawler` sends configured `auth`, `extraHeaders`, and `cookies` on same-origin requests, stripping credentials on cross-origin redirects.
Browser storage (`localStorage`, `sessionStorage`, and `indexedDb`) only seeds browser audits and does not authenticate HTML discovery.
For pages gated solely by browser storage, supply explicit `urls` or a sitemap instead of relying on link crawling.

## Page-based login

Legacy `authenticate(page)` and `puppeteer:before-goto` hooks have no v1 page replacement.
`audit:before` provides metadata and does not expose a browser page.
Read [Migrating to v1](/guide/guides/migrating-to-v1) before replacing a login flow.
