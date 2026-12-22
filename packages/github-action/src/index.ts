// Public entry — re-exports the pure helpers that the composite-action
// entrypoint (`src/main.ts`) wires together. Keeping them exported lets us
// unit-test the shell-command builder and PR-comment payload shape without
// spawning `unlighthouse-ci`.

export interface ActionInputs {
  site: string
  device: string
  unlighthouseVersion: string
  budget?: string
  buildStatic: boolean
  compareWith: string
  commentOnPr: boolean
  workingDirectory: string
}

export interface ActionOutputs {
  hasRegressions: boolean
  compareMarkdownPath: string
}

export function comparisonHasRegressions(markdown: string): boolean {
  // Only read the opening summary. Route data can contain Markdown too.
  const [heading, blank, status, summaryBlank, improved, regressed] = markdown.split(/\r?\n/, 6)
  return heading === '## Unlighthouse comparison'
    && blank === ''
    && status === '**Regressions detected**'
    && summaryBlank === ''
    && /^- \*\*Improved\*\*: \d+$/.test(improved ?? '')
    && /^- \*\*Regressed\*\*: [1-9]\d*$/.test(regressed ?? '')
}

/**
 * Parse the boolean-ish strings GitHub Actions sends via `env:` (always
 * strings, even when `default: false`). Treats the empty string and the
 * literal `'false'` / `'0'` / `'no'` as `false`; everything else truthy.
 */
export function parseBooleanInput(raw: string | undefined, fallback: boolean): boolean {
  if (raw == null)
    return fallback
  const v = raw.trim().toLowerCase()
  if (v === '')
    return fallback
  return !(v === 'false' || v === '0' || v === 'no')
}

/**
 * Build the argv that should be passed to `unlighthouse-ci`. Returned as a
 * tuple so the caller can spawn without going through a shell — preserves
 * arg boundaries even when `site` contains spaces or shell metacharacters.
 *
 * `--compare` defaults to `latest` when `compareWith` is non-empty (matches
 * the CLI's own default). When `compareWith` is set, a `--compare-output`
 * path is appended so the comparison markdown is written to disk where the
 * PR-comment poster can pick it up.
 */
export function buildCliArgs(inputs: ActionInputs, compareOutputPath: string | null): string[] {
  const args: string[] = ['--site', inputs.site, '--no-open']

  const device = inputs.device?.trim()
  if (device) {
    args.push('--device', device)
    // v0 releases, including the current `latest`, ignore `--device` and scan mobile.
    if (device === 'desktop')
      args.push('--desktop')
  }

  if (inputs.budget && inputs.budget.trim() !== '')
    args.push('--budget', inputs.budget.trim())

  if (inputs.buildStatic)
    args.push('--build-static')

  if (inputs.compareWith && inputs.compareWith.trim() !== '') {
    args.push('--compare', inputs.compareWith.trim())
    if (compareOutputPath)
      args.push('--compare-output', compareOutputPath)
  }

  return args
}

const STRICT_SEMVER_RE = /^(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)\.(?:0|[1-9]\d*)(?:-[0-9a-z-]+(?:\.[0-9a-z-]+)*)?(?:\+[0-9a-z-]+(?:\.[0-9a-z-]+)*)?$/i
const STRICT_DIST_TAG_RE = /^[a-z][a-z0-9-]{0,63}$/
const REDACTED_CHILD_ENV_KEYS = new Set([
  'GITHUB_TOKEN',
  'INPUT_GITHUB-TOKEN',
  'INPUT_GITHUB_TOKEN',
])

/**
 * Validate `unlighthouse-version` against strict semver or npm dist-tag syntax.
 * Rejects URLs, file paths, npm aliases, flags, and package-spec or shell injection.
 */
export function validateUnlighthouseVersion(raw: string | undefined): string {
  const version = raw?.trim() || 'latest'
  if (STRICT_SEMVER_RE.test(version) || STRICT_DIST_TAG_RE.test(version))
    return version
  throw new Error(`Invalid unlighthouse-version: "${version}". Expected a semver version or npm dist-tag.`)
}

/**
 * Strip GitHub credentials from the child process environment before spawning
 * `unlighthouse-ci` so untrusted workspace code cannot exfiltrate them.
 */
export function buildChildEnv(env: NodeJS.ProcessEnv): NodeJS.ProcessEnv {
  const clean: NodeJS.ProcessEnv = {}
  for (const [key, value] of Object.entries(env)) {
    if (value === undefined)
      continue
    if (REDACTED_CHILD_ENV_KEYS.has(key.toUpperCase()))
      continue
    clean[key] = value
  }
  return clean
}

export function buildNpxArgs(unlighthouseVersion: string | undefined, cliArgs: string[]): string[] {
  const version = validateUnlighthouseVersion(unlighthouseVersion)
  return [
    '--yes',
    '--package',
    `unlighthouse@${version}`,
    'unlighthouse-ci',
    ...cliArgs,
  ]
}

/**
 * Build the request the action makes to `POST /repos/{owner}/{repo}/issues/{n}/comments`.
 * Kept as a pure function so tests can lock the wire shape without hitting
 * the live GitHub API.
 */
export function buildPrCommentRequest(opts: {
  repository: string // "owner/repo"
  prNumber: number
  body: string
  token: string
}): { url: string, init: { method: string, headers: Record<string, string>, body: string } } {
  const url = `https://api.github.com/repos/${opts.repository}/issues/${opts.prNumber}/comments`
  return {
    url,
    init: {
      method: 'POST',
      headers: {
        'accept': 'application/vnd.github+json',
        'authorization': `Bearer ${opts.token}`,
        'content-type': 'application/json',
        'user-agent': 'unlighthouse-github-action',
        'x-github-api-version': '2022-11-28',
      },
      body: JSON.stringify({ body: opts.body }),
    },
  }
}

/**
 * Extract the PR number from a GitHub Actions event payload. Supports
 * `pull_request` and `pull_request_target` shapes. Returns `null` for
 * unsupported events (the caller logs and skips PR commenting in that case).
 */
export function extractPrNumber(eventName: string | undefined, payload: unknown): number | null {
  if (eventName !== 'pull_request' && eventName !== 'pull_request_target')
    return null
  if (!payload || typeof payload !== 'object')
    return null
  const pullRequest = 'pull_request' in payload && payload.pull_request && typeof payload.pull_request === 'object'
    ? payload.pull_request
    : null
  const n = pullRequest && 'number' in pullRequest
    ? pullRequest.number
    : 'number' in payload
      ? payload.number
      : undefined
  return typeof n === 'number'
    ? n
    : null
}
