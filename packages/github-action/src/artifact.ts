import type { Finding } from './comment.ts'
import type { Report } from './html-report.ts'
import { readFileSync } from 'node:fs'
import { categories, checks, isRoute, keys } from './html-report.ts'

interface Context { repository: string, base?: string, sha: string, number: number, project?: string }
const palette = {
  'seo': 'coral',
  'accessibility': 'cyan',
  'performance': 'emerald',
  'best-practices': 'amber',
}
const icon = {
  pass: 'm5 12 4 4L19 6',
  fail: 'M6 6l12 12M6 18 18 6',
  other: 'M6 12h12',
  expand: 'm6 9 6 6 6-6',
  mobile: 'M7 2h10q2 0 2 2v16q0 2-2 2H7q-2 0-2-2V4q0-2 2-2ZM11 18h2',
  commit: 'M2 12h5m10 0h5M7 12a5 5 0 1 0 10 0 5 5 0 1 0-10 0',
}
function glyph(id: keyof typeof icon) {
  return `<svg viewBox="0 0 24 24" width="16" height="16" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="${icon[id]}"/></svg>`
}

// The dashboard's UnlighthouseMark and CategorySpark geometry, inlined for GitHub.
function spark(color: string, x = 128, rx = 76, ry = 108) {
  const dx = Math.round(rx * 0.14)
  const dy = Math.round(ry * 0.15)
  return `<path class="${color}" d="M${x} ${128 - ry} Q${x + dx} ${128 - dy} ${x + rx} 128 Q${x + dx} ${128 + dy} ${x} ${128 + ry} Q${x - dx} ${128 + dy} ${x - rx} 128 Q${x - dx} ${128 - dy} ${x} ${128 - ry}Z"/>`
}
function mark(category?: keyof typeof categories) {
  const paths = category
    ? spark(palette[category])
    : [
        'anchor',
        'cyan',
        'emerald',
        'amber',
        'coral',
      ].map((color, i) => spark(color, 76 + i * 26, 54, 98)).join('')
  return `<svg aria-hidden="true" class="${category ? 'star' : 'mark'}" viewBox="0 0 256 256">${paths}</svg>`
}
function result(label: 'Base' | 'Build' | 'Preview', value: boolean | 'notApplicable' | null) {
  const [name, state] = value === true
    ? ['Passed', 'pass'] as const
    : value === false
      ? ['Failed', 'fail'] as const
      : [
          value === null
            ? 'Unavailable'
            : 'Not applicable',
          'other',
        ] as const
  return `<span class="outcome ${state}" data-label="${label}">${glyph(state)}${name}</span>`
}
function fix(text: string) {
  return text.replaceAll('<', '&lt;').replaceAll('>', '&gt;').replace(/\x60([^\x60]+)\x60/g, '<code>$1</code>')
}
const labels = {
  new: 'New',
  fixed: 'Fixed',
  existing: 'Existing',
  passed: 'Passed',
  other: 'Uncompared',
}
export function renderArtifact(ctx: Context, report: Report, findings?: Finding[]) {
  const baseline = report.baseline ?? ctx.base
  if (!baseline || ![baseline, ctx.sha].every(sha => /^[0-9a-f]{40}$/.test(sha))
    || !Number.isSafeInteger(ctx.number) || ctx.number < 1 || !/^[\w.-]+\/[\w.-]+$/.test(ctx.repository)) {
    throw new Error('Invalid revision or pull request.')
  }
  const rows = report.pages.flatMap(page => keys.map((key) => {
    if (!isRoute(page.path) || !page.evidence)
      throw new Error('Invalid report evidence.')
    const [was, now] = page.evidence[key]
    const state = page[key]
    const fixed = findings
      ? findings.some(row => row.path === page.path && row.key === key && row.status === 'Fixed')
      : was === false && now === true
    const group = fixed
      ? 'fixed'
      : state === 'unknown'
        ? 'other'
        : state
    return {
      path: page.path,
      was,
      now,
      group,
      ...checks[key],
    }
  }))
  const order = Object.keys(labels)
  rows.sort((a, b) => order.indexOf(a.group) - order.indexOf(b.group))
  const regressions = rows.filter(row => row.group === 'new').length
  const fixes = rows.filter(row => row.group === 'fixed').length
  const title = regressions
    ? `${regressions} new issue${regressions === 1
      ? ''
      : 's'}`
    : report.complete < report.total || findings?.some(row => row.status === 'Unverified')
      ? 'Incomplete comparison'
      : fixes
        ? `${fixes} fixed`
        : 'No new issues'
  const initial = regressions
    ? 'new'
    : fixes ? 'fixed' : 'all'
  const groups = [
    ...Object.entries(labels),
    ['all', 'All checks'],
  ].map(([id, name]) => {
    const count = rows.filter(r => id === 'all' || r.group === id).length
    return count
      ? `<label><input type="radio" name="status" value="${id}" ${id === initial
        ? 'checked'
        : ''}>${name}<b>${count}</b></label>`
      : ''
  }).join('')
  const byCategory = Object.entries(categories).map(([id, name]) => {
    const items = rows.filter(r => r.category === id)
    const changes = items.filter(r => r.group === 'new').length
    const fixed = items.filter(r => r.group === 'fixed').length
    const count = items.filter(r => r.was === null || r.now === null).length
    const summary = changes
      ? `${changes} new`
      : count
        ? 'Incomplete'
        : fixed
          ? `${fixed} fixed`
          : 'No change'
    return `<label><input type="checkbox" value="${id}">${mark(id as keyof typeof categories)}<span>${name}<small class="${changes ? 'danger' : ''}">${summary}</small></span></label>`
  }).join('')
  const current = report.source === 'build'
    ? 'Build'
    : 'Preview'
  const list = rows.map((r, index) => `<details class="row ${r.category} ${r.group}" ${!index && regressions
    ? 'open'
    : ''}>
    <summary><span class="label">${mark(r.category)}<span>${r.now === false
      ? r.issue
      : r.label}<small>${categories[r.category]} · <code>${r.path}</code></small></span></span>
    ${result('Base', r.was)}${result(current, r.now)}${glyph('expand')}</summary>
    <div class="info"><span>${r.now === false
      ? fix(r.fix)
      : r.now === true
        ? r.group === 'fixed' && r.was === true
          ? 'Failed earlier in this PR. This check now passes.'
          : 'This check passed on this revision.'
        : r.now === null
          ? 'The scan could not verify this check.'
          : 'This check does not apply to this revision.'}
    </span><code>${r.audit}</code></div></details>`).join('')
  const css = readFileSync(new URL('../assets/report.css', import.meta.url), 'utf8')
  const rules = [
    ...new Set(rows.map((r) => {
      const status = `:has(.tabs :is([value=all],[value=${r.group}]):checked)`
      const category = `:is(:not(:has(.categories :checked)),:has([value="${r.category}"]:checked))`
      const match = `main${status}${category}`
      return `${match} .row.${r.group}.${r.category}{display:block}${match} .empty{display:none}`
    })),
  ].join('')
  const html = `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">
<title>Unlighthouse · ${title} · #${ctx.number}</title><style>${css}.row{display:none}${rules}</style></head>
<body><main><header><strong>${mark()}Unlighthouse</strong><span>${ctx.repository} <b>#${ctx.number}</b></span></header>
<section class="headline"><div><h1>${title}</h1><div class="context">${glyph('mobile')}Mobile HTML <i>·</i> ${report.complete} of ${report.total} routes compared</div></div>
<div class="revisions">${glyph('commit')}<code>${baseline.slice(0, 7)}</code> → <code>${ctx.sha.slice(0, 7)}</code></div></section>
<div class="categories" role="group" aria-label="Filter by category">${byCategory}</div>
<div class="toolbar"><div class="tabs" role="radiogroup" aria-label="Filter checks">${groups}</div></div>
<section class="results" aria-label="Check changes"><div class="columns"><span>Check</span><span>Base</span><span>${current}</span></div>${list}
<p class="empty">No matching checks. Change the status or deselect a category.</p></section>
<footer><span>${keys.length} checks per route · Initial HTML</span><details><summary>Measurement details</summary>
<p>Unlighthouse compares the initial HTML before JavaScript runs. It does not measure page speed.</p>
<p>New issues passed on the base and failed on this revision. Existing issues failed on both. Fixed checks failed earlier in this PR and now pass. Uncompared means a result was unavailable or the check did not apply.</p>
<p>Base <code>${baseline}</code><br>Head <code>${ctx.sha}</code></p></details></footer></main></body></html>`
  return html
}

export function artifactPublisher(repository: string, token: string, api = 'https://api.github.com') {
  return async (ctx: Context, report: Report, findings?: Finding[]) => {
    const name = ctx.project
      ? `Unlighthouse-${ctx.project}`
      : 'Unlighthouse'
    const body = renderArtifact(ctx, report, findings)
    const response = await fetch(`${api}/repos/${repository}/pulls/${ctx.number}/artifacts/${encodeURIComponent(name)}`, {
      method: 'PUT',
      redirect: 'error',
      signal: AbortSignal.timeout(10000),
      headers: {
        'authorization': `Bearer ${token}`,
        'accept': 'application/vnd.github+json',
        'content-type': 'application/json',
        'x-github-api-version': '2026-03-10',
        'user-agent': 'Unlighthouse',
      },
      body: JSON.stringify({ type: 'embedded_html', commit_oid: ctx.sha, body }),
    })
    if (!response.ok)
      throw new Error(`GitHub returned HTTP ${response.status} for the PR artifact.`)
    const data = await response.json() as { number: number, commit_oid: string, type: string }
    if (data.commit_oid !== ctx.sha || data.type !== 'embedded_html' || !Number.isSafeInteger(data.number) || data.number < 1)
      throw new Error('GitHub did not confirm this report revision.')
    return data.number
  }
}
