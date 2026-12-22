---
title: "Generate Lighthouse Reports"
description: "Generate static Lighthouse reports for your entire site. Export as HTML, CSV, or JSON. Deploy to Netlify, Cloudflare, or any static host."
keywords:
  - lighthouse report
  - lighthouse html report
  - lighthouse json report
  - lighthouse csv export
  - static lighthouse report
  - lighthouse report generation
  - bulk lighthouse report
navigation:
  title: "Static Reports"
relatedPages:
  - path: /integrations/ci
    title: CI Integration
  - path: /guide/guides/config
    title: Configuration
  - path: /guide/recipes/client
    title: UI Customization
---

Create static, shareable Lighthouse reports for your entire site. Export as interactive HTML dashboards, CSV for spreadsheet analysis, or JSON for CI/CD integration.

## Report Types

| Format | Use Case | Command |
|--------|----------|---------|
| HTML | Shareable dashboards | `--build-static` |
| JSON | CI/CD integration | `--reporter json` |
| CSV | Spreadsheet analysis | `--reporter csv` |
| LHCI | Server upload | `--reporter lighthouseServer` |

Unlike single-page Lighthouse reports, Unlighthouse aggregates results across your entire site.

::tip
Static reports are perfect for stakeholder reviews, automated deployments, and long-term performance tracking.
::

## Installation

Install the CLI globally to use `unlighthouse-ci`:

::code-group

```bash [npm]
npm install -g @unlighthouse/cli
```

```bash [yarn]
yarn global add @unlighthouse/cli
```

```bash [pnpm]
pnpm install -g @unlighthouse/cli
```

::

For complete CI features, see the [CI Integration Guide](/integrations/ci).

## HTML Reports

You can create static, self-hosted reports for your sites using the CI. This allows you to generate an always up-to-date version
of how your site is performing overall.

You can see an example of this here: <https://inspect.unlighthouse.dev/>.

You can generate a report like this by providing the `--build-static` flag.

```bash
unlighthouse-ci --site <your-site> --build-static
```

This will generate files in your `outputPath` (`.unlighthouse` by default). Upload that whole folder to a static host; `index.html` sits at its root.

If you want to preview the static report you can run `npx sirv-cli .unlighthouse`

Note: You will need to host your site using a web server.

### Cloudflare Pages Example

You should create a Cloudflare Pages site using [Direct Upload](https://developers.cloudflare.com/pages/platform/direct-upload/).

You will use the [Wrangler CLI](https://developers.cloudflare.com/pages/get-started/direct-upload/#wrangler-cli) to upload the static report.

Create a Pages project with Wrangler. Replace `my-static-report` with your project name in both commands.

```bash
wrangler pages project create my-static-report
```

You can then run the following command to generate the static report and upload it to Cloudflare Pages.

```bash
unlighthouse-ci --site www.example.com --build-static && wrangler pages deploy .unlighthouse --project-name my-static-report
```

### GitHub Actions & Netlify Example

This example is for GitHub Actions and deploys a static client build to Netlify.

```yml unlighthouse.yml
name: Assertions and static report

on:
  workflow_dispatch:

jobs:
  demo:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v4
        with:
          fetch-depth: 0

      - uses: actions/setup-node@v4
        with:
          node-version: '22' # Requires Node.js >= 22.18.0

      - name: Install Dependencies
        run: npm install -g @unlighthouse/cli

      - name: Unlighthouse assertions and client
        run: unlighthouse-ci --site <your-site> --build-static

      - name: Deploy report to Netlify
        uses: nwtgck/actions-netlify@v3.0
        with:
          publish-dir: ./.unlighthouse
          production-branch: main
          production-deploy: true
          github-token: ${{ secrets.GITHUB_TOKEN }}
          deploy-message: New Release Deploy from GitHub Actions
          enable-pull-request-comment: false
          enable-commit-comment: true
          overwrites-pull-request-comment: true
        env:
          NETLIFY_AUTH_TOKEN: ${{ secrets.NETLIFY_AUTH_TOKEN }}
          NETLIFY_SITE_ID: ${{ secrets.NETLIFY_DEMO_SITE_ID }}
        timeout-minutes: 1
```

## CSV Reports

Use `unlighthouse-ci` to export a CSV with one row per scanned URL. Use `--reporter csv` for overall and category scores, or `--reporter csvExpanded` to include individual Lighthouse audits.

```bash
unlighthouse-ci --site https://example.com --reporter csvExpanded
```

Open `.unlighthouse/ci-result.csv` after the scan finishes. If you pass `--output-path reports`, open `reports/ci-result.csv` instead. You don't need `--build-static` to export a CSV.

Note: This report format is experimental and may change in the future.

In an expanded report, numeric audit columns such as LCP show the measured value. Binary audit columns such as Color Contrast use `1` for pass and `0` for fail, not a count of findings. A blank audit cell means there was no value to export for that page, for example when the audit did not apply. The available columns depend on the audits Lighthouse ran.

Here's an example of `csvExpanded` output:

```csv
URL,Score,Performance,Accessibility,Best Practices,SEO,FCP,LCP,CLS,FID,TBT,SI,Color Contrast,Headings,Image Alts,Link Names,Errors,Inspector Issues,Images Responsive,Image Aspect Ratio,Indexable
"/",98,100,100,100,92,140.98,279.17,0,68.82,0,152.36,1,1,1,1,1,1,1,1,1
"/blog",97,100,97,100,92,149.49,271.21,0,51.46,0,163.02,0,1,1,1,1,1,1,1,1
```

## JSON Reports

You can generate a JSON report by providing the `--reporter json` or `--reporter jsonExpanded` flag.

```bash
unlighthouse-ci --site <your-site> --reporter json
```

Note: This report format is experimental and may change in the future.

This will generate a report like the following (`json` sample):

```json
[
  {
    "path": "/",
    "score": 0.97,
    "performance": 0.87,
    "accessibility": 1,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/blog",
    "score": 0.98,
    "performance": 0.91,
    "accessibility": 1,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/blog/2023-february",
    "score": 0.91,
    "performance": 0.65,
    "accessibility": 1,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/blog/modern-package-development",
    "score": 0.9,
    "performance": 0.61,
    "accessibility": 0.97,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/blog/scale-your-vue-components",
    "score": 0.87,
    "performance": 0.51,
    "accessibility": 0.97,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/blog/vue-automatic-component-imports",
    "score": 0.88,
    "performance": 0.53,
    "accessibility": 0.97,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/blog/vue-use-head-v1",
    "score": 0.97,
    "performance": 0.9,
    "accessibility": 0.97,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/projects",
    "score": 0.94,
    "performance": 0.77,
    "accessibility": 1,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/sponsors",
    "score": 0.97,
    "performance": 0.88,
    "accessibility": 1,
    "best-practices": 1,
    "seo": 1
  },
  {
    "path": "/talks",
    "score": 0.94,
    "performance": 0.74,
    "accessibility": 1,
    "best-practices": 1,
    "seo": 1
  }
]
```

## LHCI Reports

You can upload your reports to a Lighthouse CI server using the `lighthouseServer` reporter.

You will need to provide the `--lhci-host` and `--lhci-build-token` flags.

```bash
unlighthouse-ci --site <your-site> --reporter lighthouseServer --lhci-host <lhci host> --lhci-build-token <lhci buildToken>
```

This will upload your reports to the Lighthouse CI server.

### Basic Auth

You can provide basic auth credentials using the `--lhci-auth` flag.

```bash
unlighthouse-ci --site <your-site> --reporter lighthouseServer --lhci-host <lhci host> --lhci-build-token <lhci buildToken> --lhci-auth <username>:<password>
```
