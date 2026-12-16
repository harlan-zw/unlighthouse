import { execFileSync } from 'node:child_process'
import { appendFile, lstat, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { auditPages } from './html-audit.ts'
import { confirmDispatch, resolveComparison, vercelProject } from './html-comparison.ts'
import { deploymentPreview, wranglerPreview } from './html-discovery.ts'
import { githubRequest } from './html-github.ts'
import { parsePreviewOrigin, readPreview } from './html-preview.ts'
import { profile } from './html-report.ts'
import { chooseRoutes } from './html-routes.ts'
import { compareHtml, completePage, readBaseline } from './html.ts'

const env = process.env

function inside(root: string, file: string) {
  const name = relative(root, file)
  return !isAbsolute(name) && name !== '..' && !name.startsWith(`..${sep}`)
}

async function pageFile(root: string, path: string) {
  const candidates = path.endsWith('/')
    ? [`${path}index.html`]
    : path.endsWith('.html')
      ? [path]
      : [`${path}.html`, `${path}/index.html`]
  for (const candidate of candidates) {
    const file = resolve(root, `.${candidate}`)
    const info = await stat(file, { throwIfNoEntry: false })
    if (!info)
      continue
    const target = await realpath(file)
    if (!inside(root, target) || !info.isFile())
      throw new Error(`Expected a file inside the build directory for ${path}.`)
    return target
  }
}

async function readPage(root: string, path: string) {
  const file = await pageFile(root, path)
  if (file)
    return readFile(file, 'utf8')
}

async function loadBaseline(filename: string, repository: string) {
  if (!filename)
    return undefined
  const root = env.GITHUB_WORKSPACE || process.cwd()
  const file = resolve(filename)
  if (!inside(root, file))
    throw new Error('Use a baseline inside the repository.')
  const base = env.UNLIGHTHOUSE_BASE_SHA
  if (base && !/^[a-f0-9]{40}$/.test(base))
    throw new Error('Invalid pull request base revision.')
  try {
    const text = base
      ? execFileSync('git', ['cat-file', 'blob', `${base}:${relative(root, file).split(sep).join('/')}`], { cwd: root, encoding: 'utf8', stdio: 'pipe' })
      : await readFile(file, 'utf8')
    return readBaseline(text, repository)
  }
  catch (err) {
    console.warn('Could not read the baseline.', err instanceof Error
      ? err.message
      : String(err))
    return null
  }
}

async function discover(request: ReturnType<typeof githubRequest> | undefined) {
  const event = env.GITHUB_EVENT_NAME
  if (event === 'deployment_status' || event === 'repository_dispatch') {
    const payload = JSON.parse(await readFile(env.GITHUB_EVENT_PATH!, 'utf8'))
    if (request && event === 'repository_dispatch' && !await confirmDispatch(payload, env.GITHUB_REF!, request))
      return
    return deploymentPreview(event, payload, env.GITHUB_SHA!, Boolean(request))
  }
  if (!env.RUNNER_TEMP || !env.GITHUB_RUN_ID || !env.GITHUB_RUN_ATTEMPT)
    return
  // This job's Wrangler process writes this file outside the checkout.
  const file = join(env.RUNNER_TEMP, `preview-${env.GITHUB_RUN_ID}-${env.GITHUB_RUN_ATTEMPT}.ndjson`)
  const info = await lstat(file).catch((error: NodeJS.ErrnoException) => {
    if (error.code === 'ENOENT')
      return undefined
    throw error
  })
  if (!info?.isFile() || info.size > 1024 * 1024)
    return
  const origin = wranglerPreview(await readFile(file, 'utf8'))
  if (origin)
    return { origin, revision: env.GITHUB_SHA }
}

async function skipPreview() {
  const message = 'No matching deployment preview. Use preview-url with a trusted origin or check the deployment event.'
  process.stdout.write(`::notice::${message}\n`)
  if (env.GITHUB_STEP_SUMMARY)
    await appendFile(env.GITHUB_STEP_SUMMARY, `### Unlighthouse · Preview skipped\n\n${message}\n`)
  if (env.GITHUB_OUTPUT)
    await appendFile(env.GITHUB_OUTPUT, 'status=skipped\n')
}

async function main() {
  if ((env.UNLIGHTHOUSE_BUILD_DIR && env.UNLIGHTHOUSE_PREVIEW_URL) || env.UNLIGHTHOUSE_SITE || env.UNLIGHTHOUSE_COMPARE_WITH || env.UNLIGHTHOUSE_BUDGET || env.UNLIGHTHOUSE_DEVICE !== 'mobile' || env.UNLIGHTHOUSE_BUILD_STATIC === 'true')
    throw new Error('Choose build-dir or preview-url for mobile HTML checks. Browser scan options require site.')
  const repository = env.GITHUB_REPOSITORY ?? ''
  const auto = env.UNLIGHTHOUSE_BASELINE === 'auto'
  const token = env.GITHUB_TOKEN
  delete env.GITHUB_TOKEN
  if (auto && !token)
    throw new Error('Automatic baselines require a GitHub token with read access to deployments and pull requests.')
  const request = auto && token
    ? githubRequest(repository, token, env.GITHUB_API_URL)
    : undefined
  const automatic = env.UNLIGHTHOUSE_PREVIEW_URL === 'auto'
  const detected = automatic
    ? await discover(request)
    : undefined
  if (automatic && !detected)
    return skipPreview()
  const preview = detected?.origin ?? (env.UNLIGHTHOUSE_PREVIEW_URL
    ? parsePreviewOrigin(env.UNLIGHTHOUSE_PREVIEW_URL)
    : undefined)
  const root = preview
    ? undefined
    : await realpath(env.UNLIGHTHOUSE_BUILD_DIR!)
  if (root && !(await stat(root)).isDirectory())
    throw new Error('Expected a build directory.')
  let comparison: Awaited<ReturnType<typeof resolveComparison>>
  if (request) {
    if (!detected?.revision || !['deployment_status', 'repository_dispatch'].includes(env.GITHUB_EVENT_NAME!))
      throw new Error('Automatic baselines require a GitHub deployment preview.')
    comparison = await resolveComparison(repository, { origin: detected.origin, revision: detected.revision }, request)
    if (!comparison)
      console.warn('::notice::No matching pull request and base deployment. Check the preview project and base commit.')
  }
  const saved = auto
    ? null
    : await loadBaseline(env.UNLIGHTHOUSE_BASELINE ?? '', repository)
  const input = env.UNLIGHTHOUSE_PATHS
  const automaticPaths = !input || input === 'auto'
  const readCurrent = async (path: string) => preview
    ? readPreview(preview, path)
    : { html: await readPage(root!, path) }
  // Discover on the base deployment so a PR cannot steer the baseline via its links.
  const home = automaticPaths && !saved
    ? await (comparison
        ? readPreview(comparison.origin, '/')
        : readCurrent('/'))
    : undefined
  const paths = automaticPaths && saved
    ? saved.pages.map(page => page.path)
    : await chooseRoutes({
        paths: input,
        built: root
          ? async path => Boolean(await pageFile(root, path))
          : undefined,
        origin: comparison?.origin ?? preview ?? 'https://unlighthouse.invalid',
        html: home && 'html' in home
          ? home.html ?? ''
          : '',
        pull: comparison?.number,
        project: comparison && vercelProject(comparison.origin)?.project,
        request,
      })
  const [current, original] = await Promise.all([
    auditPages(paths, path => !comparison && home && path === '/'
      ? Promise.resolve(home)
      : readCurrent(path)),
    comparison && auditPages(paths, path => home && path === '/'
      ? Promise.resolve(home)
      : readPreview(comparison.origin, path)),
  ])
  const baseline = original && comparison
    ? { revision: comparison.base, pages: original.pages }
    : saved
  const { pages, unavailable } = current

  const result = compareHtml(pages, baseline, preview ? 'preview' : 'build')
  const output = await mkdtemp(join(tmpdir(), 'unlighthouse-html-'))
  const report = join(output, 'summary.md')
  const markdown = result.markdown + (unavailable.length
    ? `\n${unavailable.join('\n')}\n`
    : '') + (baseline
    ? `\nBaseline · \`${baseline.revision}\`\n`
    : '')
  process.stdout.write(markdown)
  await writeFile(report, markdown)
  if (env.GITHUB_STEP_SUMMARY)
    await appendFile(env.GITHUB_STEP_SUMMARY, markdown)
  const outputs = [
    `status=${result.status}`,
    `html-report=${JSON.stringify({ ...result.report, scanAttempt: env.GITHUB_RUN_ATTEMPT, comparison: comparison && { number: comparison.number, base: comparison.base, revision: comparison.revision } })}`,
    `has-regressions=${result.regressions > 0}`,
    `regressions=${result.regressions}`,
    `fixes=${result.fixes}`,
    `compare-markdown-path=${report}`,
  ]
  if (pages.every(completePage)) {
    const snapshot = join(output, 'baseline.json')
    const data = {
      version: 1,
      profile,
      repository,
      revision: detected?.revision ?? env.GITHUB_SHA,
      pages,
    }
    await writeFile(snapshot, `${JSON.stringify(data, null, 2)}\n`)
    outputs.push(`snapshot-path=${snapshot}`)
  }
  if (result.status === 'partial' || result.status === 'unavailable')
    process.stdout.write('::warning::Unlighthouse could not compare every requested page. See the job summary.\n')
  if (env.GITHUB_OUTPUT)
    await appendFile(env.GITHUB_OUTPUT, `${outputs.join('\n')}\n`)
}

main().catch((error) => {
  console.error(error)
  process.exitCode = 1
})
