![Unlighthouse: Scan your entire website with Google Lighthouse.](./.github/banner.png)

<h1>Unlighthouse</h1>

[![npm version][npm-version-src]][npm-version-href]
[![npm downloads][npm-downloads-src]][npm-downloads-href]
[![License][license-src]][license-href]

<p align="center">
Scan your entire website with Google Lighthouse 13, audit packs, scan comparisons, CI budgets, and a local MCP server.
</p>

<p align="center"><a href="https://demo.unlighthouse.dev/">View Demo</a> &middot; <a href="https://unlighthouse.dev/v1/guide/getting-started/installation">Documentation</a></p>

<p align="center">
<table>
<tbody>
<tr>
<td align="center">
<sub>Supported by the <a href="https://github.com/sponsors/harlan-zw">Sponsor Program</a><br>Follow <a href="https://x.com/harlan_zw">@harlan_zw</a> on X • Join <a href="https://discord.gg/275MBUBvgP">Discord</a> for help</sub><br>
</td>
</tr>
</tbody>
</table>
</p>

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

Install the package in your project and run `unlighthouse-ci` to check score budgets and export reports:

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

## Audit Packs

Unlighthouse includes ten built-in audit packs:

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

You can also register the opt-in `@unlighthouse/core/packs/nuxt` pack or custom packs.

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

<!-- Badges -->
[npm-version-src]: https://img.shields.io/npm/v/unlighthouse/latest.svg?style=flat&colorA=18181B&colorB=28CF8D
[npm-version-href]: https://npmjs.com/package/unlighthouse

[npm-downloads-src]: https://img.shields.io/npm/dm/unlighthouse.svg?style=flat&colorA=18181B&colorB=28CF8D
[npm-downloads-href]: https://npmjs.com/package/unlighthouse

[license-src]: https://img.shields.io/github/license/harlan-zw/unlighthouse.svg?style=flat&colorA=18181B&colorB=28CF8D
[license-href]: https://github.com/harlan-zw/unlighthouse/blob/main/LICENSE.md
