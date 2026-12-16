# @unlighthouse/devframe

Lighthouse scores, lab metrics, and failing audits for the page you are developing, in Vite DevTools, Nuxt DevTools, and any [devframe](https://devfra.me) hub.

The dock audits the page in view on your dev server. It follows client-side navigation, so each route you open gets audited. Fix an issue and save: after the hot update, the dock audits again and shows the score change.

- Five category scores: performance, accessibility, best practices, SEO, and agentic browsing.
- Lab metrics: LCP, CLS, TBT, FCP, speed index, and TTFB.
- Failing audits ranked by weight, with the affected selectors and a Copy selector button.
- Mobile and desktop emulation.
- Audits that every dev server fails, such as unminified JavaScript, sit in their own collapsed group.

Audits run on the dev server with Unlighthouse's [riplh](https://github.com/harlan-zw/riplh) auditor. It reads the HTML first and starts Chrome only when the page needs a browser. Chrome closes after a minute without audits, and with the dev server.

```bash
npm install -D @unlighthouse/devframe@beta
```

## Vite

Enable Vite DevTools and add the plugin:

```ts
// vite.config.ts
import { unlighthouse } from '@unlighthouse/devframe/vite'
import { defineConfig } from 'vite'

export default defineConfig({
  devtools: true,
  plugins: [unlighthouse()],
})
```

`@unlighthouse/devframe/vite` needs `@vitejs/devtools` in the project.

## Nuxt

Nuxt DevTools 4 hosts the dock. Add the module:

```ts
// nuxt.config.ts
export default defineNuxtConfig({
  modules: ['@unlighthouse/devframe/nuxt'],
  devtools: { enabled: true },
})
```

Use Nuxt 4.5 or later and Nuxt DevTools 4. The module runs during development only. Set `unlighthouse.enabled: false` to skip it. If Nuxt DevTools is disabled, the module skips the dock too.

## Any devframe hub

`createUnlighthouseDevframe()` returns a devframe definition for any hub or adapter:

```ts
import { initHub } from '@devframes/hub/initiate'
import { createUnlighthouseDevframe } from '@unlighthouse/devframe'

const hub = initHub({
  base: '/__devframes/',
  devframes: [createUnlighthouseDevframe({ site: 'http://localhost:3000' })],
})
```

Outside Vite and Nuxt, the devtool does not know the dev server's address. Set `site`, or type a full URL in the dock.

## Options

| Option | Default | Description |
| --- | --- | --- |
| `site` | None | An extra origin the dock may audit, such as a deployed preview. A bare path resolves against it when the dev server address is unknown. |
| `layer` | `'auto'` | `auto` reads the HTML and starts Chrome only when the page needs it. `static` never starts Chrome. `browser` always does. |
| `executablePath` | Auto-detected | A Chrome or chrome-headless-shell binary. Without it, riplh tries `RIPLH_CHROME_PATH`, `CHROME_PATH`, Playwright's chrome-headless-shell, then the system Chrome. |
| `idleCloseMs` | `60000` | Close Chrome after this many idle milliseconds. |

## Which pages it audits

The dock audits loopback hosts (`localhost`, `*.localhost`, `127.0.0.1`, `::1`), the dev server's own addresses, and the `site` option. It refuses any other origin, because an audit makes the dev server fetch the URL and agents can call it too.

## Performance on a dev server

A dev server serves unminified, unbundled modules without caching. The performance score marks this with a `dev` tag. Compare the change between audits, not the absolute score. Check absolute performance on a production build with the [Unlighthouse CLI](https://unlighthouse.dev/integrations/cli).

## Chrome extension

The same panel builds as a Chrome side panel. It audits the page in the current tab on any site, in your browser: it reads the rendered page and runs riplh's WebAssembly build in the panel. It sends nothing to a server and needs no API key.

```bash
pnpm --filter @unlighthouse/devframe build:extension
```

1. Open `chrome://extensions` and turn on Developer mode.
2. Select Load unpacked, then select `packages/devframe/dist-extension`.
3. Open a page, then select the Unlighthouse toolbar button.

The extension asks for `activeTab` and `scripting`, so it reads only the tab where you select the toolbar button. To audit each page as you browse, select Allow every site in the panel.

The extension audits the page as it is, the way Lighthouse's snapshot mode does. It shows no performance score, because a score needs a throttled lab load. Instead it shows the load measurements Chrome recorded for this visit: LCP, CLS, FCP, and TTFB. After client-side navigation those belong to an earlier route, so the panel leaves them out. Audits that need a network trace, response headers, or layout geometry are left out too, and category scores are recomputed without them.

The panel waits for the page to load and for the DOM to settle before it reads it. If more content arrives in the next ten seconds, such as a route's data, the panel audits again.

### Releasing to the Chrome Web Store

Each release tag builds the extension, and the release workflow's `chrome-web-store` job uploads it and submits it for review through the [Chrome Web Store API](https://developer.chrome.com/docs/webstore/using-api). It publishes when it passes. The job authenticates without a stored key, through Workload Identity Federation, and skips itself until the repository variables below exist.

If a submission is already under review, the job stops before uploading. Wait for the review, or select Cancel review in the dashboard, then rerun the job.

One-time setup, with `PROJECT` as a Google Cloud project ID and `NUMBER` as its project number:

```bash
gcloud services enable chromewebstore.googleapis.com iamcredentials.googleapis.com --project PROJECT
gcloud iam service-accounts create unlighthouse-cws --project PROJECT
gcloud iam workload-identity-pools create github --location global --project PROJECT
gcloud iam workload-identity-pools providers create-oidc unlighthouse --location global --project PROJECT --workload-identity-pool github --issuer-uri https://token.actions.githubusercontent.com --attribute-mapping google.subject=assertion.sub,attribute.repository=assertion.repository --attribute-condition "assertion.repository == 'harlan-zw/unlighthouse'"
gcloud iam service-accounts add-iam-policy-binding unlighthouse-cws@PROJECT.iam.gserviceaccount.com --project PROJECT --role roles/iam.workloadIdentityUser --member principalSet://iam.googleapis.com/projects/NUMBER/locations/global/workloadIdentityPools/github/attribute.repository/harlan-zw/unlighthouse
```

Then add `unlighthouse-cws@PROJECT.iam.gserviceaccount.com` under Account in the Chrome Web Store Developer Dashboard, and set the repository variables. `PUBLISHER_ID` and `ITEM_ID` appear in the item's dashboard URL:

```bash
gh variable set CWS_WORKLOAD_IDENTITY_PROVIDER --repo harlan-zw/unlighthouse --body projects/NUMBER/locations/global/workloadIdentityPools/github/providers/unlighthouse
gh variable set CWS_SERVICE_ACCOUNT --repo harlan-zw/unlighthouse --body unlighthouse-cws@PROJECT.iam.gserviceaccount.com
gh variable set CWS_PUBLISHER_ID --repo harlan-zw/unlighthouse --body PUBLISHER_ID
gh variable set CWS_ITEM_ID --repo harlan-zw/unlighthouse --body ITEM_ID
```

## Coding agents

The `audit-page` function is also an MCP tool. When the host serves MCP (Vite DevTools does), a coding agent can audit a page, read its failing audits and selectors, change the code, and audit again to confirm the score changed.

## License

MIT
