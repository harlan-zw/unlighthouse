---
title: "API Glossary"
description: "Definitions for core Unlighthouse runtime, scan, auditor, check, and storage concepts."
navigation:
  title: "API Glossary"
relatedPages:
  - path: /api-doc
    title: API Reference
  - path: /api-doc/config
    title: Config Reference
  - path: /guide/guides/route-definitions
    title: Route Definitions Guide
---

## Host

The host loads config and connects the Node.js runtime, storage, core, and dashboard.
`createUnlighthouseHost` returns the host.

## Core

The core coordinates seed URLs, crawling, audits, and stored reports.
Custom runtimes can construct it with explicit adapters.

## Scan

A scan is one run over selected URLs and devices, identified by a `scanId` with stored route metrics and reports.

## CrawlSession

`CrawlSession` is the runtime handle returned by `host.start()` and `core.run()` for an in-flight scan.
It exposes `scanId`, `done`, `events`, `subscribe`, `stats()`, `state()`, and controls such as `cancel()`.

## Route Definition

A route definition maps a framework page file to a URL pattern.
Configure `routeDefinitions` to provide page files and route names.
Dynamic page files require concrete URLs from a sitemap, crawler, or explicit URL list.

## Route Family

A route family is the set of routes that match the same route definition.
The Routes page can group its list by route family.
The `overview` report lists the same groups in `templateGroups`.

## Auditor

An auditor produces measurements and reports for one URL and device.
`riplh` is the default auditor; it runs native static analysis and opens a shared headless Chrome browser lazily when runtime signals are needed.
The `local` auditor runs full Google Lighthouse through Chrome for every route.
Other supported backends include `cdp-connect`, `remote-lighthouse`, PageSpeed Insights (`psi`), CrUX (`crux`), and DataForSEO (`dataforseo`).

## Check

A check pairs declared auditor requirements with a reconciler that outputs a typed report across a scan.
Internal command, config, and storage identifiers (`pack.*`, `packs`, `packRuns`) retain the `pack` naming.

## Seed Source

A seed source supplies initial URLs for a scan.
The host combines configured URLs, sitemap URLs, and route definitions.

## Storage

Storage holds site records, scan records, route records, `packRuns`, and report blobs.
A route result belongs to a scan, URL, and device.

## Reconciled Report

The reconciled report exposes a stable subset of Lighthouse metrics and audit findings.
Read the raw Lighthouse blob when you need fields outside that subset.

## Hook

A hook subscribes to a typed runtime event through `host.hooks`.
Adapter-specific events remain on their adapter.
