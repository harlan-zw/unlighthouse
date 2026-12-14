---
title: "Chrome Dependency"
description: "Configure Chrome detection, automatic browser downloads, and shared runtime caches for local audits."
navigation:
  title: "Chrome Dependency"
relatedPages:
  - path: /guide/guides/puppeteer
    title: Chrome Options
  - path: /guide/guides/common-errors
    title: Common Errors
  - path: /guide/guides/docker
    title: Docker
---

Browser-backed audits (`riplh` Layer 2 and `--auditor local`) require Chrome.
Pass `--layer static` with the default `riplh` auditor to run without Chrome.
Unlighthouse uses an installed browser when available.
If no browser exists, Unlighthouse downloads Chrome before the first browser-backed audit.
Later audits reuse that browser.

## Select an installed browser

```sh
CHROME_PATH=/usr/bin/google-chrome pnpm exec unlighthouse --site https://example.com
```

Both `riplh` Layer 2 and `--auditor local` resolve `RIPLH_CHROME_PATH` first, then `CHROME_PATH` (skipped in `--layer static`).
Set either variable to the executable available on your machine or container.
Use `CHROME_FLAGS` for process arguments.
See [Chrome Options](/guide/guides/puppeteer).

## Automatic downloads

Set `chrome.useSystem: false` to use the downloaded browser.
An existing `RIPLH_CHROME_PATH` or `CHROME_PATH` takes precedence over this setting.
Clear both variables to force the downloaded browser.
Set `chrome.useDownloadFallback: false` to require an installed browser.
Set `chrome.downloadFallbackVersion` to select a Chrome build.
Set `chrome.downloadFallbackCacheDir` to select the browser cache directory.
The CLI checks `~/.unlighthouse` by default. If its permissions fail, Chrome uses the private replacement directory described below.

The Lighthouse and Puppeteer runtime downloads as one prebuilt archive on first use of `--auditor local` or `--auditor cdp-connect`, or when Chrome must be downloaded.
By default, the audit archive downloads over native HTTP and verifies the pinned archive hash; proxies, custom registries, credentials, certificates, or a detected `.npmrc` file use `npm` instead.
The dashboard downloads via `npm` when you open the CLI server or export a static report.
First-use downloads require network access.
Cached dependencies work offline.

The CLI excludes Lighthouse's upstream error-reporting dependencies from audit downloads.
Lighthouse library audits do not initialize that reporting system.
The CLI also excludes source maps, type declarations, unused assets, and translated audit text.
CLI audit output uses English.
Audit logic remains upstream Lighthouse code.
The standalone Core package keeps the dependencies supplied by its host.

Set `UNLIGHTHOUSE_RUNTIME_CACHE` to select the shared dependency cache.
The default follows `XDG_CACHE_HOME`, or uses `~/.cache/unlighthouse/runtime`.
If the default fails permission checks, Unlighthouse uses `$XDG_CACHE_HOME/unlighthouse-runtime` or `~/.unlighthouse-runtime` when XDG is unset.
It checks the new directory before use and downloads the required files again.
Explicit cache paths must pass the same checks. Unlighthouse never redirects them.

`puppeteerOptions.executablePath` has no effect on v1 auditors.
