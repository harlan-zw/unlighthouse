#!/usr/bin/env bash
set -euo pipefail

# Install the pinned auditor away from the consumer's dependencies and scripts.
runtime=$(mktemp -d)
trap 'rm -rf "$runtime"' EXIT
trap 'echo "status=failed" >> "$GITHUB_OUTPUT"; echo "### Unlighthouse · HTML scan failed" >> "$GITHUB_STEP_SUMMARY"' ERR
cp "$GITHUB_ACTION_PATH"/runtime/package*.json "$GITHUB_ACTION_PATH"/src/html*.ts "$runtime/"
(cd "$runtime" && env -u GITHUB_TOKEN npm ci --ignore-scripts --no-audit --no-fund)
node "$runtime/html-main.ts"
