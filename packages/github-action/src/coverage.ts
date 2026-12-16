import type { Finding } from './comment.ts'
import type { GitHubApi } from './html-github.ts'
import type { Report } from './html-report.ts'
import { checks, keys } from './html-report.ts'

interface Context {
  repository: string
  project?: string
  number: number
  run: string
  sha: string
  base?: string
}

interface CheckRun {
  id: number
  external_id: string | null
  app: { slug: string }
}

function coverage(ctx: Context, report: Report, findings: Finding[]) {
  const issues = findings.filter(row => row.status === 'New')
  const fixed = findings.filter(row => row.status === 'Fixed').length
  const baseline = report.baseline ?? ctx.base
  const missing = !report.pages.length || report.pages.some(page => !page.evidence)
  const unverified = findings.filter(row => row.status === 'Unverified')
  const incomplete = unverified.length > 0 || report.complete !== report.total
  const pages = `${report.complete} of ${report.total} pages compared`
  const state = issues.length
    ? `${issues.length} new issue${issues.length === 1
      ? ''
      : 's'}`
    : incomplete
      ? 'Incomplete'
      : fixed
        ? `${fixed} fixed`
        : 'No new issues'
  const title = missing
    ? 'Comparison unavailable'
    : `${state} · ${pages}`
  const link = `https://github.com/${ctx.repository}/actions/runs/${ctx.run}${report.scanAttempt
    ? `/attempts/${report.scanAttempt}`
    : ''}`
  const lines = report.pages.slice(0, 20).map((page) => {
    const problems: string[] = keys.filter(key => page[key] === 'new').map(key => checks[key].issue)
    const unavailable = keys.some(key => page.evidence?.[key].includes(null))
    if (unavailable)
      problems.push('Incomplete')
    const recovered = findings.filter(row => row.path === page.path && row.status === 'Fixed').length
    if (recovered)
      problems.push(`${recovered} fixed`)
    const result = problems.join(' · ') || 'No new issues'
    return `| \`${page.path}\` | ${result} |`
  })
  const summary = [
    missing
      ? ctx.project
        ? 'Check that Vercel deployed the PR base to production for this project.'
        : 'Check that the base branch contains a matching Unlighthouse snapshot.'
      : [
          '| Page | Initial HTML |',
          '| --- | --- |',
          ...lines,
          '',
          ...unverified.slice(0, 10).map(row => `Could not verify ${checks[row.key].label} on \`${row.path}\`.`),
          '',
          `Base \`${baseline?.slice(0, 7)}\` · Head \`${ctx.sha.slice(0, 7)}\``,
        ].join('\n'),
    `[View run](${link})`,
  ].join('\n\n')
  return {
    output: { title, summary },
    conclusion: missing || incomplete || issues.length
      ? 'neutral'
      : 'success',
  }
}

// The starter serializes publishers for each branch and project.
export function checkPublisher(api: GitHubApi) {
  return async (ctx: Context, report: Report, findings: Finding[]) => {
    const name = ctx.project
      ? `Unlighthouse · ${ctx.project}`
      : 'Unlighthouse'
    const external_id = `unlighthouse:${ctx.number}:${name}`
    const path = `/commits/${ctx.sha}/check-runs?check_name=${encodeURIComponent(name)}&filter=all&per_page=100`
    const result = await api(path) as { check_runs: CheckRun[] }
    const previous = result.check_runs.find(run => run.app?.slug === 'github-actions' && run.external_id === external_id)
    const data = {
      name,
      external_id,
      status: 'completed',
      ...coverage(ctx, report, findings),
    }
    if (previous)
      await api(`/check-runs/${previous.id}`, 'PATCH', data)
    else
      await api('/check-runs', 'POST', { ...data, head_sha: ctx.sha })
  }
}
