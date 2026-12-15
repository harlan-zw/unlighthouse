import { execFileSync } from 'node:child_process'
import { appendFile, mkdtemp, readFile, realpath, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { isAbsolute, join, relative, resolve, sep } from 'node:path'
import { createRiplhAuditor } from '@unlighthouse/core/auditors/riplh'
import { parsePreviewOrigin, readPreview } from './html-preview.ts'
import { compareHtml, parsePaths, profile, readBaseline } from './html.ts'

const env = process.env

function inside(root: string, file: string) {
  const name = relative(root, file)
  return !isAbsolute(name) && name !== '..' && !name.startsWith(`..${sep}`)
}

async function readPage(root: string, path: string) {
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
    return readFile(target, 'utf8')
  }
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

async function main() {
  if ((env.UNLIGHTHOUSE_BUILD_DIR && env.UNLIGHTHOUSE_PREVIEW_URL) || env.UNLIGHTHOUSE_SITE || env.UNLIGHTHOUSE_COMPARE_WITH || env.UNLIGHTHOUSE_BUDGET || env.UNLIGHTHOUSE_DEVICE !== 'mobile' || env.UNLIGHTHOUSE_BUILD_STATIC === 'true')
    throw new Error('Choose build-dir or preview-url for mobile HTML checks. Browser scan options require site.')
  const paths = parsePaths(env.UNLIGHTHOUSE_PATHS ?? '')
  const preview = env.UNLIGHTHOUSE_PREVIEW_URL
    ? parsePreviewOrigin(env.UNLIGHTHOUSE_PREVIEW_URL)
    : undefined
  const root = preview
    ? undefined
    : await realpath(env.UNLIGHTHOUSE_BUILD_DIR!)
  if (root && !(await stat(root)).isDirectory())
    throw new Error('Expected a build directory.')
  const repository = env.GITHUB_REPOSITORY ?? ''
  const baseline = await loadBaseline(env.UNLIGHTHOUSE_BASELINE ?? '', repository)

  // Never fetch live assets when checking prerendered HTML. Each audit receives
  // just its own page, even when the document refers to another selected route.
  const pages = []
  const unavailable: string[] = []
  for (const path of paths) {
    const result = preview
      ? await readPreview(preview, path)
      : { html: await readPage(root!, path) }
    const html = 'html' in result
      ? result.html
      : undefined
    if ('reason' in result)
      unavailable.push(`- \`${path}\` · ${result.reason}`)
    if (html === undefined) {
      pages.push({ path, title: null, description: null })
      continue
    }
    const url = `https://unlighthouse.invalid${path}`
    const auditor = createRiplhAuditor({
      layer: 'static',
      fetch: async input => String(input) === url
        ? new Response(html, {
            headers: { 'content-type': 'text/html; charset=utf-8' },
          })
        : new Response(null, { status: 404 }),
    })
    try {
      const { audits } = await auditor.audit(url, undefined, {
        device: 'mobile',
        lighthouseFlags: {
          onlyCategories: ['accessibility', 'seo'],
        },
      })
      const passed = (id: string) => {
        const score = audits[id]?.score
        return score === 1 || score === 0
          ? score === 1
          : null
      }
      pages.push({
        path,
        title: passed('document-title'),
        description: passed('meta-description'),
      })
    }
    finally {
      await auditor.close?.()
    }
  }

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
    `html-report=${JSON.stringify(result.report)}`,
    `has-regressions=${result.regressions > 0}`,
    `regressions=${result.regressions}`,
    `fixes=${result.fixes}`,
    `compare-markdown-path=${report}`,
  ]
  if (pages.every(p => p.title !== null && p.description !== null)) {
    const snapshot = join(output, 'baseline.json')
    const data = {
      version: 1,
      profile,
      repository,
      revision: env.GITHUB_SHA,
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
