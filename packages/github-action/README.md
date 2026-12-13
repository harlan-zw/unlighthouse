# @unlighthouse/github-action

Composite GitHub Action wrapper around [`unlighthouse-ci`](https://unlighthouse.dev/integrations/ci).

- Runs single-device or multi-device scans using `--device`.
- Posts a Markdown comparison summary on `pull_request` events against a prior scan or branch.
- Preserves the CLI exit code. Failed scans, budgets, assertions, and comparison regressions can fail CI.

## Usage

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
      - uses: harlan-zw/unlighthouse/packages/github-action@v1
        with:
          site: https://example.com
          device: mobile,desktop
          unlighthouse-version: beta
          compare-with: latest
```

## Inputs

| Input                  | Default               | Description                                                                             |
| ---------------------- | --------------------- | --------------------------------------------------------------------------------------- |
| `site`                 | (required)            | Site URL to scan.                                                                       |
| `device`               | `mobile`              | Devices to scan: `mobile`, `desktop`, or `mobile,desktop`.                              |
| `unlighthouse-version` | `latest`              | npm version or dist-tag of `unlighthouse` to run.                                       |
| `budget`               | (none)                | Minimum score (1-100) required for each page to pass. Passed to `--budget`.             |
| `build-static`         | `false`               | Build a static offline report alongside the scan (`--build-static`).                    |
| `compare-with`         | `''`                  | Compare against `latest`, a `<scanId>`, or a `<branch>` name. Leave empty to skip.      |
| `comment-on-pr`        | `true`                | Post the comparison Markdown as a PR comment on `pull_request` events.                  |
| `working-directory`    | `.`                   | Directory to run the scan from. Defaults to the workspace root.                         |
| `github-token`         | `${{ github.token }}` | Token used to post the PR comment. Requires `pull-requests: write`.                     |

## Outputs

| Output                  | Description                                                                |
| ----------------------- | -------------------------------------------------------------------------- |
| `has-regressions`       | `true` when the comparison reports at least one regression.                |
| `compare-markdown-path` | Path of the rendered Markdown summary (empty when no comparison ran).      |
