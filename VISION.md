# Unlighthouse Vision

> The composable Lighthouse scan primitive for CLI, CI, and AI agents.
>
> Sitewide Lighthouse audits with historical diffs, MCP, and a typed API. Runs in Node.js, Cloudflare Workers, or any modern JavaScript runtime.

## Features

- **Built for AI agents**: layered, sub-1KB scan summaries and typed pack reports sized for agent context windows.
- **Built-in dashboard**: scan history, side-by-side scan comparison, and per-pack analysis.
- **One scan, both devices**: audit mobile and desktop together in a single pass.
- **Portable runtime**: run the scan engine in Node.js or Cloudflare Workers with local Chrome, Browserless, or Cloudflare Browser Rendering.
- **Audit packs**: targeted fixes for Core Web Vitals, images, JS bundles, accessibility, SEO, best practices, Lighthouse insights, CrUX field data, and Lighthouse 13 agentic browsing (`WebMCP`, `llms.txt`, agent accessibility), plus custom packs.
- **CI gates**: track every release, assert score budgets, post Markdown diffs to pull requests, and fail builds on regression.
- **Embeddable engine**: run the scan core directly inside your SaaS, agency tool, or internal platform.

## Why v1?

Lighthouse and Lighthouse CI are single-node tools without typed contracts, whole-site grouping, or agent-ready output. Unlighthouse v1 addresses all four.

Most Lighthouse MCP servers wrap a single URL and dump raw JSON. They do not crawl a site, group routes by template, assert budgets, run in a Cloudflare Worker, or accept custom audit packs. Unlighthouse v1 fills that gap with one shared engine.

## What is Unlighthouse?

Unlighthouse crawls your site, runs Lighthouse across every discovered route, and produces prioritized reports with scan-over-scan diffs. v1 turns that pipeline into a composable scan primitive. The same core engine powers the local dashboard, the CI runner, the MCP server, and serverless Worker deployments.

The original Unlighthouse was a CLI that wrapped Lighthouse. In v1, the core engine stands on its own, and the CLI is one host that consumes it. Other hosts live in the same monorepo: an MCP server for AI agents, Cloudflare Workers adapters for serverless deployments, and a programmatic host factory for embedding into your own applications. Every surface projects the same typed command registry.

The dashboard is rebuilt on top of that command registry. Browse scan history across sites, compare two scans side by side across mobile and desktop, inspect per-pack reports, and open raw Lighthouse JSON when you need full trace detail. Browser, terminal, and agent views share one source of truth.

## Who is it for?

Built by [Harlan Wilton](https://harlanzw.com), maintainer of [Nuxt SEO](https://nuxtseo.com) and [Nuxt SEO Pro](https://nuxtseo.com/pro), to power his own products.

- **Product builders**: embed `@unlighthouse/core` with your own browser (`local`, `cdp-connect`, Browserless, or Cloudflare Browser Rendering) and storage (`node:sqlite`, libSQL/Turso, D1, R2, S3, or a custom `Storage` adapter).
- **Agent operators**: add `unlighthouse-mcp` to Claude Code, Cursor, or any stdio MCP client to run sitewide scans and read typed, layered results.
- **Engineering teams**: run `unlighthouse-ci` on every release to enforce budgets, post Markdown comparisons to pull requests, fail builds on regression, and store scan history.

## What Unlighthouse is NOT

Explicit scope boundaries for v1:

- **Not a Lighthouse fork.** Unlighthouse consumes Google Lighthouse, isolates its version inside the report translation layer, and emits a stable typed shape. Upstream owns the audit rules.
- **Not a hosted analytics SaaS.** Any future hosted scan API will consume the same public engine and command registry as self-hosted deployments.
- **Not a general SEO crawler suite.** Unlighthouse focuses on Lighthouse performance, accessibility, SEO, best practices, agentic browsing, and targeted audit packs. Dashboards and integrations sit on top of that engine.
- **Not a generic web scraper.** Link discovery, sitemap parsing, and route definitions exist to feed route audits.
- **Not a real-user monitoring (RUM) tool.** Lab audits are the default; CrUX provides optional field metrics. Unlighthouse collects no visitor telemetry.
- **Not backwards compatible with v0.** v1 removes global singletons and legacy config hooks in favor of explicit adapters and typed contracts.
- **Not locked to one infrastructure stack.** Unlighthouse ships adapters for Node.js, libSQL, S3-compatible object storage, and Cloudflare Workers, and documents how to wire your own.
- **Not a closed surface.** Every host reads the same command registry. Adding a transport exposes every command automatically.

## License

[MIT](./LICENSE.md), Harlan Wilton
