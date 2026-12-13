# @unlighthouse/github-action

Composite GitHub Action wrapper around [`unlighthouse-ci`](https://unlighthouse.dev/integrations/ci).

- Runs single-device or multi-device scans using `--device`.
- Posts a Markdown comparison summary on `pull_request` events against a prior scan or branch.
- Exits non-zero when regressions or budget assertions fail, matching local CI.

## Usage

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
          unlighthouse-version: latest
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

| Output                  | Description                                                                             |
| ----------------------- | --------------------------------------------------------------------------------------- |
| `has-regressions`       | Set to `true` when comparison detects regressions (CLI exited non-zero).                |
| `compare-markdown-path` | Path to the generated comparison Markdown file, or empty if comparison did not run.     |
