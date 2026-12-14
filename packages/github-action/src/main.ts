// Entry point invoked by `action.yml`'s composite shell step. Reads inputs
// from `UNLIGHTHOUSE_*` env vars (set by the composite step), runs
// `unlighthouse-ci` via `npx`, then — if the workflow was triggered by a
// pull request and `comment-on-pr` is enabled — POSTs the rendered
// `compare.markdown` to the PR via the GitHub REST API.

import type { ActionInputs } from './index.ts'
import { spawn } from 'node:child_process'
import { appendFileSync, existsSync } from 'node:fs'
import { mkdtemp, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import process from 'node:process'
import { buildChildEnv, buildCliArgs, buildNpxArgs, buildPrCommentRequest, comparisonHasRegressions, extractPrNumber, parseBooleanInput, validateUnlighthouseVersion } from './index.ts'

function readInputs(): ActionInputs {
  const site = (process.env.UNLIGHTHOUSE_SITE ?? '').trim()
  if (!site) {
    process.stderr.write('::error::Input `site` is required.\n')
    process.exit(1)
  }
  return {
    site,
    device: process.env.UNLIGHTHOUSE_DEVICE ?? 'mobile',
    unlighthouseVersion: validateUnlighthouseVersion(process.env.UNLIGHTHOUSE_VERSION),
    budget: process.env.UNLIGHTHOUSE_BUDGET,
    buildStatic: parseBooleanInput(process.env.UNLIGHTHOUSE_BUILD_STATIC, false),
    compareWith: process.env.UNLIGHTHOUSE_COMPARE_WITH ?? '',
    commentOnPr: parseBooleanInput(process.env.UNLIGHTHOUSE_COMMENT_ON_PR, true),
    workingDirectory: process.cwd(),
  }
}

function writeOutput(name: string, value: string): void {
  const file = process.env.GITHUB_OUTPUT
  if (!file)
    return
  // Use a heredoc-style delimiter so multi-line / path values survive verbatim.
  const delim = `EOF_${Math.random().toString(36).slice(2)}`
  const line = `${name}<<${delim}\n${value}\n${delim}\n`
  appendFileSync(file, line, 'utf8')
}

async function runUnlighthouseCi(args: string[], unlighthouseVersion: string): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    const child = spawn('npx', buildNpxArgs(unlighthouseVersion, args), {
      stdio: 'inherit',
      env: buildChildEnv(process.env),
      shell: false,
    })
    child.on('error', reject)
    child.on('exit', code => resolve(code ?? 1))
  })
}

async function postPrComment(markdown: string): Promise<void> {
  const token = process.env.GITHUB_TOKEN
  const repository = process.env.GITHUB_REPOSITORY
  const eventName = process.env.GITHUB_EVENT_NAME
  const eventPath = process.env.GITHUB_EVENT_PATH

  if (!token) {
    process.stdout.write('::notice::Skipping PR comment: GITHUB_TOKEN is not set.\n')
    return
  }
  if (!repository || !eventPath || !existsSync(eventPath)) {
    process.stdout.write('::notice::Skipping PR comment: GitHub Actions PR context is unavailable.\n')
    return
  }

  let payload: unknown
  try {
    payload = JSON.parse(await readFile(eventPath, 'utf8'))
  }
  catch (err) {
    process.stderr.write(`::warning::Could not read the pull request event. Skipping the comment. ${String(err)}\n`)
    return
  }

  const prNumber = extractPrNumber(eventName, payload)
  if (prNumber == null) {
    process.stdout.write(`::notice::Skipping PR comment: event ${eventName ?? 'unknown'} is not a pull request.\n`)
    return
  }

  const { url, init } = buildPrCommentRequest({
    repository,
    prNumber,
    body: markdown,
    token,
  })
  const res = await fetch(url, init)
  if (!res.ok) {
    let text = '<no body>'
    try {
      text = await res.text()
    }
    catch (err) {
      process.stderr.write(`::warning::Could not read the GitHub response. ${String(err)}\n`)
    }
    process.stderr.write(`::error::Failed to post PR comment (HTTP ${res.status}): ${text}\n`)
    process.exit(1)
  }
  process.stdout.write(`Posted Unlighthouse comparison to PR #${prNumber}.\n`)
}

async function main(): Promise<void> {
  const inputs = readInputs()

  let compareOutputPath: string | null = null
  if (inputs.compareWith.trim() !== '') {
    const dir = await mkdtemp(join(tmpdir(), 'unlighthouse-action-'))
    compareOutputPath = join(dir, 'compare.md')
  }

  const args = buildCliArgs(inputs, compareOutputPath)
  process.stdout.write(`Running: npx ${buildNpxArgs(inputs.unlighthouseVersion, args).join(' ')}\n`)

  const exitCode = await runUnlighthouseCi(args, inputs.unlighthouseVersion)

  if (compareOutputPath && existsSync(compareOutputPath)) {
    const markdown = await readFile(compareOutputPath, 'utf8')
    writeOutput('has-regressions', String(comparisonHasRegressions(markdown)))
    writeOutput('compare-markdown-path', compareOutputPath)

    if (inputs.commentOnPr)
      await postPrComment(markdown)
  }
  else {
    writeOutput('has-regressions', 'false')
    writeOutput('compare-markdown-path', '')
  }

  // Report generation and comments must preserve all CLI failures.
  process.exit(exitCode)
}

main().catch((err) => {
  const message = err instanceof Error
    ? err.stack ?? err.message
    : String(err)
  process.stderr.write(`::error::${message}\n`)
  process.exit(1)
})
