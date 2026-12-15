#!/usr/bin/env bash
set -euo pipefail

# Model a PR with a baseline in its base tree, then change the checkout copy.
export GITHUB_ACTION_PATH="${GITHUB_ACTION_PATH:-$PWD/packages/github-action}"
export GITHUB_WORKSPACE="$RUNNER_TEMP/html-fixture"
export UNLIGHTHOUSE_BUILD_DIR=public UNLIGHTHOUSE_DEVICE=mobile
export UNLIGHTHOUSE_PATHS=/,/docs/,/pricing UNLIGHTHOUSE_BASELINE=baseline.json
mkdir -p "$GITHUB_WORKSPACE"
cp -R public "$GITHUB_WORKSPACE/"
cd "$GITHUB_WORKSPACE"
git init -q
cp "$SNAPSHOT" baseline.json
git add baseline.json
UNLIGHTHOUSE_BASE_SHA=$(git write-tree)
export UNLIGHTHOUSE_BASE_SHA
echo '{}' > baseline.json

check() {
  export GITHUB_OUTPUT="$PWD/$1.out"
  bash "$GITHUB_ACTION_PATH/src/run-html.sh"
  grep -Fx "status=$1" "$GITHUB_OUTPUT"
}

export GITHUB_RUN_ATTEMPT=3
check clean
sed -n 's/^html-report=//p' clean.out | jq -e '.scanAttempt == "3"'
echo '<html><head></head><body><h1>Home</h1><h3>Plans</h3><img src="/test.png"><button></button><a href="/docs"></a><input></body></html>' > public/pricing.html
check regressed
grep -Fx 'regressions=11' regressed.out
cp "$(sed -n 's/^snapshot-path=//p' regressed.out)" baseline.json
git add baseline.json
UNLIGHTHOUSE_BASE_SHA=$(git write-tree)
cp public/index.html public/pricing.html
check recovered
grep -Fx 'fixes=11' recovered.out
rm public/docs/index.html
check partial
if grep -q '^snapshot-path=' partial.out; then exit 1; fi
UNLIGHTHOUSE_BASELINE=absent.json
cp public/index.html public/docs/index.html
check unavailable

# An old job's record cannot substitute for this run. Skips have no snapshot.
unset UNLIGHTHOUSE_BUILD_DIR UNLIGHTHOUSE_BASELINE
export UNLIGHTHOUSE_PREVIEW_URL=auto
export RUNNER_TEMP="$GITHUB_WORKSPACE/temp"
mkdir -p "$RUNNER_TEMP"
echo '{"type":"preview","version":1,"worker_name":"docs","deployment_id":"a3ed50ba","deployment_urls":["https://a3ed50ba-docs.test.workers.dev"]}' > "$RUNNER_TEMP/preview-previous.ndjson"
check skipped
if grep -Eq '^(snapshot-path|html-report)=' skipped.out; then exit 1; fi
