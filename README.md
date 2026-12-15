<p align="center">
  <a href="https://unlighthouse.dev">
    <picture>
      <source media="(prefers-color-scheme: dark)" srcset="./.github/banner-dark.webp">
      <source media="(prefers-color-scheme: light)" srcset="./.github/banner-light.webp">
      <img alt="Unlighthouse: Lighthouse for your entire site. Scan every page of your site with Google Lighthouse audits." src="./.github/banner-light.webp" width="100%">
    </picture>
  </a>
</p>

<p align="center">
  <a href="https://npmjs.com/package/unlighthouse"><img alt="npm version" src="https://img.shields.io/npm/v/unlighthouse/latest.svg?style=flat&colorA=111316&colorB=10B981"></a>
  <a href="https://npmjs.com/package/unlighthouse"><img alt="npm beta version" src="https://img.shields.io/npm/v/unlighthouse/beta.svg?style=flat&colorA=111316&colorB=0EA5E9"></a>
  <a href="https://npmjs.com/package/unlighthouse"><img alt="npm downloads" src="https://img.shields.io/npm/dm/unlighthouse.svg?style=flat&colorA=111316&colorB=10B981"></a>
  <a href="./LICENSE.md"><img alt="MIT license" src="https://img.shields.io/github/license/harlan-zw/unlighthouse.svg?style=flat&colorA=111316&colorB=10B981"></a>
</p>

<p align="center">
  Scan every page of your site with Google Lighthouse audits.
</p>

<p align="center">
  <a href="https://demo.unlighthouse.dev/">Live Demo</a> &middot;
  <a href="https://unlighthouse.dev/v1/guide/getting-started/installation">Documentation</a> &middot;
  <a href="https://unlighthouse.dev/v1/integrations/cli">CLI</a> &middot;
  <a href="https://unlighthouse.dev/v1/integrations/ci">CI</a> &middot;
  <a href="https://unlighthouse.dev/v1/integrations/mcp">MCP</a>
</p>

<div align="center">
<table>
<tbody>
<tr>
<td align="center">
<sub>Supported by the <a href="https://github.com/sponsors/harlan-zw">Sponsor Program</a><br>Follow <a href="https://x.com/harlan_zw">@harlan_zw</a> on X • Join <a href="https://discord.gg/275MBUBvgP">Discord</a> for help</sub>
</td>
</tr>
</tbody>
</table>
</div>

## Why Unlighthouse

Google Lighthouse audits one URL at a time. Unlighthouse crawls your site, audits every page with Google Lighthouse, and collects scores, regressions, and fixes in one dashboard, CI check, or local MCP server.

## Requirements

- Node.js `>= 24.13.1`

## Quickstart

### Interactive CLI and dashboard

Run a scan and open the local dashboard:

```bash
npx unlighthouse@beta --site https://example.com
# or pnpm
pnpm dlx unlighthouse@beta --site https://example.com
```

### CI runner

Install the package in your project and run `unlighthouse-ci` to enforce score budgets and export reports:

```bash
pnpm add -D unlighthouse@beta
pnpm exec unlighthouse-ci --site https://example.com --budget 80 --reporter json
```

### MCP server for AI agents

Add the local stdio MCP server (`unlighthouse-mcp`) to Claude Code or another MCP client:

```bash
claude mcp add unlighthouse -- npx -y -p unlighthouse@beta unlighthouse-mcp --site https://example.com
```

### Agent Skill

Generate an Agent Skill for this package with [skilld](https://github.com/harlan-zw/skilld):

```bash
npx skilld add unlighthouse
```

## Checks

Unlighthouse includes ten built-in checks:

- `overview`: sub-1KB summary with category averages, score distribution, worst routes, and template groups
- `cwv`: performance metrics across audited URLs with source and coverage
- `crux`: Chrome User Experience Report field metrics joined per route
- `images`: image optimization findings and estimated byte savings
- `a11y-quick-wins`: accessibility violations grouped by rule with element samples
- `js-bundle`: unused, blocking, duplicated, and third-party JavaScript findings
- `seo-basics`: SEO audit findings and crawlability checks
- `best-practices`: Lighthouse Best Practices findings grouped by rule
- `insights`: Lighthouse performance insights ranked by estimated metric savings
- `agentic-browsing`: Lighthouse 13 WebMCP, `llms.txt`, and agent accessibility checks

You can also register the opt-in `@unlighthouse/core/packs/nuxt` check or custom checks.

## Storage and `.gitignore`

Unlighthouse stores scan databases, report blobs, and generated dashboards under `outputPath` (`.unlighthouse` by default). Add `.unlighthouse` to `.gitignore`:

```text
.unlighthouse
```

## Debugging

Enable debug logging when diagnosing configuration, discovery, or browser errors:

```bash
npx unlighthouse@beta --site https://example.com --debug
```

## Documentation

- [Installation](https://unlighthouse.dev/v1/guide/getting-started/installation)
- [CLI](https://unlighthouse.dev/v1/integrations/cli)
- [CI/CD](https://unlighthouse.dev/v1/integrations/ci)
- [Compare a Vercel preview on a pull request](packages/github-action#compare-vercel-previews-automatically)
- [MCP for AI Agents](https://unlighthouse.dev/v1/integrations/mcp)
- [Self-Hosted](https://unlighthouse.dev/v1/integrations/self-hosted)
- [Configuration](https://unlighthouse.dev/v1/guide/guides/config)
- [API Reference](https://unlighthouse.dev/v1/api-doc)

## Sponsors

<p align="center">
  <a href="https://raw.githubusercontent.com/harlan-zw/static/main/sponsors.svg">
    <img src="https://raw.githubusercontent.com/harlan-zw/static/main/sponsors.svg" alt="Sponsors">
  </a>
</p>

## License

Licensed under the [MIT license](./LICENSE.md).
