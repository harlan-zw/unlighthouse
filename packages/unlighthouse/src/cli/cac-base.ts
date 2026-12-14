// The `unlighthouse-ci` runner (cli/ci.ts) keeps its own cac program: it is a
// non-interactive scan-and-assert entry with CI-specific flags, not a projection
// of the command registry (that is the citty CLI in createCli.ts, D-033). This
// builds the shared base option surface CI extends.

import cac from 'cac'
import { version } from '../../package.json'

export function createCiBaseCli() {
  const cli = cac('unlighthouse-ci')

  cli
    .help()
    .version(version)

  cli.option('--root <root>', 'Working directory for reading config and sampling routes.')
  cli.option('--config-file <config-file>', 'Path to config file.')
  cli.option('--output-path <output-path>', 'Directory to save dashboard files and reports.')
  cli.option('--cache', 'Enable result caching (default). Use --no-cache to disable.')

  cli.option('--desktop', 'Simulate desktop device.')
  cli.option('--mobile', 'Simulate mobile device.')
  cli.option('--device <devices>', 'Devices to audit (comma-separated): mobile, desktop, or mobile,desktop.')

  cli.option('--site <site>', 'Site URL to scan.')
  cli.option('--user-agent <user-agent>', 'User-Agent header sent on all requests.')
  cli.option('--auditor <auditor>', 'Audit backend: riplh (default), local (Chrome Lighthouse), psi, crux, or mock.')
  cli.option('--layer <layer>', 'riplh execution layer: auto (default), static (no Chrome), escalate, or browser.')
  cli.option('--router-prefix <prefix>', 'URL path prefix for the dashboard and API.')
  cli.option('--sitemaps <sitemaps>', 'Comma-separated sitemap URLs to scan. Overrides sitemaps in robots.txt.')
  cli.option('--samples <samples>', 'Number of audit samples to run per route.')
  cli.option('--throttle', 'Enable network and CPU throttling.')
  cli.option('--enable-javascript', 'Wait for JavaScript execution when inspecting HTML (useful for SPAs; off by default).')
  cli.option('--disable-javascript', 'Skip waiting for JavaScript execution when inspecting HTML (default).')
  cli.option('--enable-i18n-pages', 'Include localized (i18n) duplicate pages in the scan.')
  cli.option('--disable-i18n-pages', 'Skip localized duplicate pages whose x-default link points elsewhere (default).')
  cli.option('--urls <urls>', 'Comma-separated relative paths to scan. Disables link crawling.')
  cli.option('--exclude-urls <urls>', 'Comma-separated path patterns (string or regex) to exclude.')
  cli.option('--include-urls <urls>', 'Comma-separated path patterns (string or regex) to include.')
  cli.option('--disable-robots-txt', 'Disable robots.txt crawling.')
  cli.option('--disable-sitemap', 'Disable sitemap.xml crawling.')
  cli.option('--disable-dynamic-sampling', 'Disable dynamic route sampling.')

  cli.option('--extra-headers <extra-headers>', 'Extra request headers (comma-separated). Example: --extra-headers foo=bar,bar=foo')
  cli.option('--cookies <cookies>', 'Request cookies (semicolon-separated). Example: --cookies foo=bar;bar=foo')
  cli.option('--auth <auth>', 'Basic auth credentials. Example: --auth username:password')
  cli.option('--default-query-params <default-query-params>', 'Default query params (comma-separated). Example: --default-query-params foo=bar,bar=foo')

  cli.option('-d, --debug', 'Enable debug logging.')
  cli.option('--history', 'Start the dashboard in history-only mode without running a scan.')
  cli.option('--assert', 'Evaluate CI assertions after the scan. Exits with code 1 on failure.')

  return cli
}
