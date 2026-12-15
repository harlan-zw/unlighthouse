import type { Request } from './html-github.ts'
import type { Check, Report } from './html-report.ts'
import { currentPull, findPull } from './html-github.ts'
import { checks, isRoute } from './html-report.ts'

interface Context {
  repository: string
  number: number
  sha: string
  run: string
  attempt?: string
  base?: string
  project?: string
  app?: string
}

interface Comment { id: number, body: string, user: { login: string, type: string } }

function marker(project?: string) {
  return project
    ? `<!-- unlighthouse:preview:${project}:`
    : '<!-- unlighthouse:html-mobile-v1:'
}
const keys = ['title', 'description'] as const
const states = new Set(['new', 'passed', 'unknown', 'existing'])

// The build job supplies data only. Never interpolate its Markdown or HTML.
function parseReport(input: string): Report {
  const data = JSON.parse(input)
  if (data?.profile !== 'html-mobile-v1' || !Array.isArray(data.pages)
    || (data.source !== 'build' && data.source !== 'preview')
    || !Number.isSafeInteger(data.total) || data.total < data.pages.length
    || !Number.isSafeInteger(data.complete) || data.complete < 0 || data.complete > data.pages.length) {
    throw new Error('Invalid Unlighthouse HTML report.')
  }
  const seen = new Set<string>()
  for (const page of data.pages) {
    if (typeof page?.path !== 'string' || !isRoute(page.path) || seen.has(page.path)
      || !keys.every(key => states.has(page[key]))) {
      throw new Error('Invalid page in Unlighthouse HTML report.')
    }
    seen.add(page.path)
  }
  return data
}

async function findComment(ctx: Context, request: Request) {
  const { number, project, app } = ctx
  for (let page = 1; ; page++) {
    const comments = await request(`/issues/${number}/comments?per_page=100&page=${page}`) as Comment[]
    const match = comments.find(c => c.user?.type === 'Bot' && c.user.login === (app ?? 'github-actions[bot]') && c.body?.startsWith(marker(project)))
    if (match || comments.length < 100)
      return match
  }
}

interface Finding { path: string, key: Check, status: 'New' | 'Fixed' | 'Unverified' | 'Existing' }

type Evidence = Pick<Context, 'run' | 'attempt'>

function runPath({ run, attempt }: Evidence) {
  if (typeof run !== 'string' || !/^\d+$/.test(run)
    || (attempt !== undefined && (typeof attempt !== 'string' || !/^[1-9]\d*$/.test(attempt)))) {
    throw new Error('Invalid Unlighthouse run.')
  }
  return attempt
    ? `${run}/attempts/${attempt}`
    : run
}

function findings(report: Report, ctx: Context, previous?: Comment) {
  let first: Evidence = { run: ctx.run, attempt: ctx.attempt }
  const tracked = new Map<string, Set<Check>>()
  function track(path: string, key: Check) {
    if (!tracked.has(path))
      tracked.set(path, new Set())
    tracked.get(path)!.add(key)
  }
  if (previous) {
    const encoded = previous.body.split(' -->')[0]!.slice(marker(ctx.project).length)
    const saved = JSON.parse(Buffer.from(encoded, 'base64').toString('utf8'))
    first = { run: saved.run, attempt: saved.attempt }
    for (const [path, key] of saved.rows) {
      if (typeof path !== 'string' || !isRoute(path) || !keys.includes(key))
        throw new Error('Invalid Unlighthouse comment history.')
      track(path, key)
    }
  }
  const pages = new Map(report.pages.map(page => [page.path, page]))
  for (const page of report.pages) {
    for (const key of keys) {
      if (page[key] === 'new')
        track(page.path, key)
    }
  }
  const rows: Finding[] = []
  for (const [path, trackedKeys] of tracked) {
    for (const key of trackedKeys) {
      const result = pages.get(path)?.[key] ?? 'unknown'
      const status = {
        new: 'New',
        passed: 'Fixed',
        unknown: 'Unverified',
        existing: 'Existing',
      } as const
      rows.push({ path, key, status: status[result] })
    }
  }
  return { rows, first }
}

function render(ctx: Context, report: Report, rows: Finding[], first: Evidence) {
  const currentRun = runPath(ctx)
  const firstRun = runPath(first)
  const url = `https://github.com/${ctx.repository}`
  const issues = rows.filter(row => row.status === 'New')
  const unknown = rows.some(row => row.status === 'Unverified') || report.complete !== report.total
  const fixed = rows.filter(row => row.status === 'Fixed').length
  const title = issues.length
    ? `${issues.length} new ${issues.length === 1
      ? 'issue'
      : 'issues'}`
    : unknown
      ? 'Incomplete comparison'
      : fixed === rows.length
        ? `${fixed} ${fixed === 1
          ? 'issue'
          : 'issues'} fixed`
        : 'No new issues'
  const labels = {
    New: '🔴 New',
    Fixed: '🟢 Fixed',
    Unverified: '⚪ Unverified',
    Existing: '🟠 Existing',
  }
  const history = Buffer.from(JSON.stringify({
    ...first,
    rows: rows.map(r => [r.path, r.key]),
  })).toString('base64')
  const lines = [
    `${marker(ctx.project)}${history} -->`,
    `### <img src="https://unlighthouse.dev/favicon-32x32.png" width="24" height="24" alt=""> &nbsp;Unlighthouse · ${title}`,
    '',
    `**${report.complete} of ${report.total} pages compared** · ${report.source === 'preview'
      ? 'Preview HTML'
      : 'Prerendered HTML'} · [\`${ctx.sha.slice(0, 7)}\`](${url}/commit/${ctx.sha})`,
    '',
    '| Page | Check | Result |',
    '| :--- | :--- | :--- |',
    ...rows.map(row => `| \`${row.path}\` | ${checks[row.key]} | **${labels[row.status]}** |`),
    '',
  ]
  if (issues.some(row => row.key === 'title'))
    lines.push('Add a descriptive `<title>` inside the page’s `<head>`.', '')
  if (issues.some(row => row.key === 'description'))
    lines.push('Add a `<meta name="description">` tag with nonempty `content` inside the page’s `<head>`.', '')
  if (unknown)
    lines.push('Check the build output and baseline. Only verified changes count as fixes.', '')
  const links = ctx.app
    ? [`[View changes](${url}/pull/${ctx.number}/files)`]
    : [`[View run](${url}/actions/runs/${currentRun})`]
  if (!ctx.app && firstRun !== currentRun)
    links.push(`[First regression](${url}/actions/runs/${firstRun})`)
  const setup = 'https://github.com/harlan-zw/unlighthouse/tree/main/packages/github-action'
  links.push(`[Set up Unlighthouse](${setup}${report.source === 'preview'
    ? '#compare-vercel-previews-automatically'
    : '#check-the-build'})`)
  lines.push(`<sub>${links.join(' &nbsp;·&nbsp; ')}</sub>`)
  return lines.join('\n')
}

export async function updateComment(ctx: Context, input: string, request: Request) {
  const report = parseReport(input)
  const previous = await findComment(ctx, request)
  const { rows, first } = findings(report, ctx, previous)
  if (!rows.length)
    return
  const body = render(ctx, report, rows, first)
  if (body === previous?.body)
    return
  const pr = await request(`/pulls/${ctx.number}`) as Parameters<typeof currentPull>[0]
  if (pr.state !== 'open' || pr.head.sha !== ctx.sha)
    return
  if (ctx.base && (!currentPull(pr, ctx.repository, ctx.sha) || pr.number !== ctx.number || pr.base.sha !== ctx.base))
    return
  if (previous)
    await request(`/issues/comments/${previous.id}`, 'PATCH', body)
  else
    await request(`/issues/${ctx.number}/comments`, 'POST', body)
}

export async function updatePreviewComment(ctx: Omit<Context, 'number' | 'base'>, input: string, request: Request) {
  const report = JSON.parse(input)
  const comparison = report?.comparison
  if (report?.source !== 'preview' || comparison?.revision !== ctx.sha || !ctx.project || !/^[a-z0-9-]+$/.test(ctx.project))
    return
  const pull = await findPull(ctx.repository, ctx.sha, request)
  if (!pull || pull.number !== comparison.number || pull.base !== comparison.base)
    return
  await updateComment({ ...ctx, number: pull.number, base: pull.base }, input, request)
}
