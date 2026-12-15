# @unlighthouse/github-action

Check prerendered HTML after your build or scan a running site with Unlighthouse.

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

Use exactly one of `site` and `build-dir`. Directory mode uses a pinned mobile HTML profile. Version, budget, device selection, history and PR comments apply to URL scans.

| Input                  | Default               | Description                                                                             |
| ---------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `site` | | Site URL to scan. |
| `build-dir` | | Build output relative to the working directory. |
| `paths` | `/` | Comma-separated page paths for directory mode. |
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

For directory mode, check `status` before consuming counts. Only `clean` means a complete comparison with all checks passing.
The other statuses are `standalone`, `regressed`, `recovered`, `unchanged` (existing findings), `partial`, `unavailable` and `failed`.

| Output                  | Description                                                                |
| ----------------------- | -------------------------------------------------------------------------- |
| `status` | Directory comparison status. |
| `regressions` | Newly failing HTML checks. |
| `fixes` | Checks restored since the baseline. |
| `snapshot-path` | Path to the current JSON snapshot when all pages produced both results. |
| `has-regressions`       | `true` when the comparison reports at least one regression.                |
| `compare-markdown-path` | Path of the HTML summary or URL comparison, if available.      |
