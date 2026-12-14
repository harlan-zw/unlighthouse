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

You can generate a CSV report by providing the `--reporter csv` or `--reporter csvExpanded` flag.

```bash
unlighthouse-ci --site <your-site> --reporter csv
```

Note: This report format is experimental and may change in the future.

This will generate a report like the following (`csvExpanded` sample):

```csv
URL,Score,Performance,Accessibility,Best Practices,SEO,FCP,LCP,CLS,FID,TBT,SI,Color Contrast,Headings,Labels,Image Alts,Link Names,Errors,Inspector Issues,Images Responsive,Image Aspect Ratio,Indexable
"/",93,72,100,100,100,1410.52,3211.44,0,290.36,562.29,2180.4,1,1,1,1,1,1,1,1,1,1
"/blog",94,77,100,100,100,1320.18,3911.7,0,205.57,260.03,2045.8,1,1,1,1,1,1,1,1,1,1
"/blog/2023-april",88,51,100,100,100,1685.4,4925.84,0,311.24,797.95,2890.15,1,1,1,1,1,1,1,1,1,1
"/blog/2023-february",96,82,100,100,100,1190.25,3207.98,0,209.96,302.01,1820.6,1,1,1,1,1,1,1,1,1,1
"/blog/nuxt-3-migration-cheatsheet",85,43,97,100,100,1920.64,4373.88,0,1581.52,2820.75,3410.22,0,1,1,1,1,1,1,1,1,1
"/blog/vue-automatic-component-imports",93,74,97,100,100,1245.1,1696.51,0,793.36,1314.27,2195.3,0,1,1,1,1,1,1,1,1,1
"/blog/vue-use-head-v1",82,30,97,100,100,2410.8,8053.8,0,379.59,1127.99,4120.5,0,1,1,1,1,1,1,1,1,1
"/projects",92,66,100,100,100,1510.33,3666.86,0,322.48,625.51,2415.9,1,1,1,1,1,1,1,1,1,1
"/sponsors",92,69,100,100,100,1480.75,4438.15,0,362.62,408.63,2380.1,1,1,1,1,1,1,1,1,1,1
"/talks",98,90,100,100,100,640.12,864.86,0,390.93,427.94,1120.45,1,1,1,1,1,1,1,1,1,1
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
