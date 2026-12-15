# @unlighthouse/github-action

Check build files, deployment previews or live sites with Unlighthouse.

## Check the build

Append this step after the build. Replace `COMMIT_SHA` with the full revision containing the Action.
Use `actions/checkout` with `fetch-depth: 2` for a standard pull request merge checkout.

```yaml
- name: Unlighthouse
  id: unlighthouse
  uses: harlan-zw/unlighthouse/packages/github-action@COMMIT_SHA
  with:
    build-dir: .output/public
    paths: /,/docs,/pricing
    baseline: .github/unlighthouse.json
```

The job summary shows title and meta description checks on the initial HTML.
The Action reads only selected pages and installs its locked runtime in a temporary directory.
It needs no preview server, Chrome, account or write access. JavaScript changes and live response headers are outside this check.

- For the **first run**, omit `baseline` to see current findings. Copy the file at `steps.unlighthouse.outputs.snapshot-path` from a complete trusted build.
  Review the JSON and commit it as `.github/unlighthouse.json`. Keep the snapshot until you intentionally accept a new baseline.
- For a **comparison**, pull requests read the baseline from the base commit. Make that commit available in the checkout.
  Other events read the local file. New findings are advisory. A missing or incompatible baseline produces a warning.
- The **home page** at `/` reads `index.html`. For `/docs`, the Action tries `docs.html` then `docs/index.html`.
  Use `/docs/` for the latter explicitly. Use simple site paths without queries or fragments.
  Missing pages give partial coverage. No snapshot is written for incomplete page data.

## Compare Vercel previews automatically

Use `baseline: auto` to compare a preview with the deployed PR base.
No checkout, provider token or baseline file is needed. Both URLs must serve public HTML.

For summaries only, add `with: { baseline: auto }` to the deployment status example below.
Give the job read access to deployments, pull requests and contents. Keep this workflow read-only.

For comments, use the following workflow instead. Put it on the protected default branch.
Enable [Vercel repository dispatch](https://vercel.com/docs/git/vercel-for-github) and keep GitHub deployment status events enabled.
The read-only job checks the deployment. A separate job verifies the deployment again before publishing.
Replace both `COMMIT_SHA` values with the same reviewed commit.

```yaml
name: Unlighthouse
on:
  repository_dispatch:
    types: [vercel.deployment.success]
permissions: {}
jobs:
  preview:
    if: github.event.client_payload.environment == 'preview'
    runs-on: ubuntu-latest
    timeout-minutes: 5
    permissions:
      deployments: read
      pull-requests: read
      contents: read
    outputs:
      report: ${{ steps.check.outputs.html-report }}
    steps:
      - uses: harlan-zw/unlighthouse/packages/github-action@COMMIT_SHA
        id: check
        with:
          baseline: auto
  comment:
    needs: preview
    if: needs.preview.outputs.report != ''
    runs-on: ubuntu-latest
    timeout-minutes: 2
    concurrency:
      group: unlighthouse-${{ github.event.client_payload.url }}
    permissions:
      deployments: read
      pull-requests: write
      contents: read
    steps:
      - uses: harlan-zw/unlighthouse/packages/github-action/comment@COMMIT_SHA
        with:
          report: ${{ needs.preview.outputs.report }}
```

- The preview URL must match the latest successful Vercel deployment record for that commit and project.
- The commit must be the head of one open PR from this repository.
- The base commit needs a successful production deployment for the same Vercel project and team.
- The Action reads the unique deployment URLs. It never uses a moving production alias.
- If a deployment or PR cannot be matched, the comparison is unavailable. No new comment appears.
- The first new regression opens a comment. Existing findings stay quiet. Recovery updates the same comment.
- The comment job checks the head and base again before writing. Use one reporting workflow per project.

For other providers, use a reviewed baseline file. On a shared repository, restrict write permissions to trusted workflows.

## Detect a preview

If your provider creates GitHub deployments, run the Action after deployment.
This example checks the home page without a checkout, a provider token or a URL input.

```yaml
name: Unlighthouse
on: deployment_status
permissions: {}
jobs:
  preview:
    if: >-
      github.event.deployment_status.state == 'success' &&
      github.event.deployment.production_environment == false &&
      (github.event.deployment.environment == 'Preview' ||
       startsWith(github.event.deployment.environment, 'Preview – '))
    runs-on: ubuntu-latest
    steps:
      - uses: harlan-zw/unlighthouse/packages/github-action@COMMIT_SHA
```

The runner must reach the preview without credentials. Check that it receives your page instead of a login screen.

If Vercel deploys several projects, each successful deployment can start a scan.
To check only one project, replace the parenthesised condition with `github.event.deployment.environment == 'Preview – my-project'`.
Use the exact environment name from GitHub. The Action checks the Vercel bot, project name and deployment hostname.

For Vercel, you can instead use `on: { repository_dispatch: { types: [vercel.deployment.success] } }`.
Replace the job condition with `github.event.client_payload.environment == 'preview'`.
Pick one trigger to avoid duplicate scans. The snapshot records the deployed commit from the Vercel payload.

GitHub deployment events must match the workflow commit and name a successful, non-production Preview.
Automatic detection accepts supported deployment URLs on Vercel, Cloudflare Pages and Workers.
It ignores dashboard links and custom domains. For a custom domain, pass an explicit trusted origin.
If detection fails, the Action returns `skipped` without a snapshot or a comparison.
For automatic PR comments on Vercel, use the default branch workflow above.

### Wrangler in the same job

Have Wrangler write one deployment record to the runner's temporary directory.
The Action uses the unique deployment URL, never the branch alias.

```yaml
- name: Deploy preview
  run: |
    export WRANGLER_OUTPUT_FILE_PATH="$RUNNER_TEMP/preview-$GITHUB_RUN_ID-$GITHUB_RUN_ATTEMPT.ndjson"
    npx wrangler preview
- uses: harlan-zw/unlighthouse/packages/github-action@COMMIT_SHA
  with:
    preview-url: auto
```

Use your existing deployment credentials only in the deploy step.
The Action reads the current run's file. It does not wait for another workflow, create a preview or poll GitHub.

## Check a preview

Use the deployment URL for this commit, or start a local server in a preceding step.
For a local server, use an origin such as `http://127.0.0.1:3000`.
Keep the same paths, baseline and optional comment job.

```yaml
- name: Unlighthouse
  id: unlighthouse
  uses: harlan-zw/unlighthouse/packages/github-action@COMMIT_SHA
  with:
    preview-url: ${{ steps.deploy.outputs.url }}
    paths: /,/docs,/pricing
    baseline: .github/unlighthouse.json
```

Use a trusted HTTPS origin from your deployment provider. Avoid shared branch aliases and URLs from PR text.
Pass only the origin. The Action fetches each exact path and never follows redirects.
It retries connection failures and HTTP 502, 503 and 504 during startup.
Each page must return HTTP 200 and nonempty HTML within 4 MiB. Unavailable pages give partial coverage.

This checks the initial response, including server-rendered pages. It runs no browser JavaScript.
Use a public preview without a login screen. A sign-in page returning HTTP 200 looks like ordinary HTML.
The Action sends no credentials to the preview. The PR comment omits the preview URL.

## Show changes on a pull request

For HTML checks, add a separate job. Keep the build read-only.
The comment job needs no checkout. Pin both steps to the same Unlighthouse commit.

```yaml
on: pull_request
permissions: { contents: read }
concurrency:
  group: html-${{ github.event.pull_request.number }}
  cancel-in-progress: true

jobs:
  build:
    runs-on: ubuntu-latest
    outputs:
      report: ${{ steps.unlighthouse.outputs.html-report }}
    steps:
      - uses: actions/checkout@v7
        with:
          fetch-depth: 2
      # Install dependencies and build your site here.
      - id: unlighthouse
        uses: harlan-zw/unlighthouse/packages/github-action@COMMIT_SHA
        with:
          build-dir: .output/public
          paths: /,/docs,/pricing
          baseline: .github/unlighthouse.json

  comment:
    needs: build
    if: github.event.pull_request.head.repo.full_name == github.repository && needs.build.outputs.report != ''
    runs-on: ubuntu-latest
    permissions: { pull-requests: write }
    steps:
      - uses: harlan-zw/unlighthouse/packages/github-action/comment@COMMIT_SHA
        continue-on-error: true
        with:
          report: ${{ needs.build.outputs.report }}
```

The first new issue opens one comment with the page, check and suggested fix.
Later builds update that comment. A fix requires a passing result for the same page and check.
If the page disappears or the report lacks a matching result, the comment marks that check as unverified.
The comment links to the first regression and the latest run. The job summary stays available on forks.
Use one report per pull request. The comment job expects the standard GitHub Actions bot on GitHub.com.

## Scan a URL

Comparisons require the v1 CLI. Set `unlighthouse-version` to `beta` or a specific v1 release.

```yaml
# .github/workflows/perf.yml
name: Unlighthouse
on: pull_request
permissions: { contents: read, pull-requests: write }
jobs:
  scan:
    runs-on: ubuntu-latest
    steps:
      - uses: actions/checkout@v5
      - uses: harlan-zw/unlighthouse/packages/github-action@663211708cbc9ad84575ccad0210240b6c0d3913
        with:
          site: https://example.com
          device: mobile,desktop
          unlighthouse-version: 1.0.0-beta.7
          compare-with: latest
```

## Inputs

Use one of `site`, `build-dir` or `preview-url`. Both HTML modes share a pinned mobile profile. The CLI version, budget, device selection, history and `comment-on-pr` apply only to `site`.

| Input                  | Default               | Description                                                                             |
| ---------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `site` | | Site URL to scan. |
| `build-dir` | | Build output relative to the working directory. |
| `preview-url` | | `auto`, deployment origin or local HTTP server for HTML checks. |
| `paths` | `/` | Comma-separated page paths for both HTML modes. |
| `baseline` | | Reviewed JSON file relative to the working directory. |
| `device`               | `mobile`              | Devices to scan: `mobile`, `desktop`, or `mobile,desktop`.                              |
| `unlighthouse-version` | `latest`              | npm version or dist-tag of `unlighthouse` to run.                                       |
| `budget`               | (none)                | Minimum score (1-100) required for each page to pass. Passed to `--budget`.             |
| `build-static`         | `false`               | Build a static offline report alongside the scan (`--build-static`).                    |
| `compare-with`         | `''`                  | Compare against `latest`, a `<scanId>`, or a `<branch>` name. Leave empty to skip.      |
| `comment-on-pr`        | `true`                | Post the comparison Markdown as a PR comment on `pull_request` events.                  |
| `working-directory`    | `.`                   | Directory to run the scan from. Defaults to the workspace root.                         |
| `github-token`         | `${{ github.token }}` | Token used to post the PR comment. Requires `pull-requests: write`.                     |

## Outputs

For HTML checks, check `status` before consuming counts. Only `clean` means a complete comparison with all checks passing.
The other statuses are `standalone`, `regressed`, `recovered`, `unchanged` (existing findings), `partial`, `unavailable`, `skipped` and `failed`.

| Output                  | Description                                                                |
| ----------------------- | -------------------------------------------------------------------------- |
| `html-report` | Structured results for the optional HTML comment job. |
| `status` | HTML comparison status. |
| `regressions` | Newly failing HTML checks. |
| `fixes` | Checks restored since the baseline. |
| `snapshot-path` | Path to the current JSON snapshot when all pages produced both results. |
| `has-regressions`       | `true` when the comparison reports at least one regression.                |
| `compare-markdown-path` | Path of the HTML summary or URL comparison, if available.      |
