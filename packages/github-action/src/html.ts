import type { Check, Evidence, Observation, Report, Result } from './html-report.ts'
import { z } from 'zod'
import { checkResult, checks, isRoute, keys, mapChecks, profile } from './html-report.ts'

// Only static paths have a one-to-one mapping to files. Keep trailing slashes significant.
const route = z.string().refine(isRoute)
const paths = z.array(route).min(1).refine(values => new Set(values).size === values.length)

export function parsePaths(input: string) {
  const result = paths.safeParse(input.split(',').map(s => s.trim()))
  if (!result.success)
    throw new Error('Provide unique paths such as /,/docs,/pricing. Omit queries and fragments.')
  return result.data
}

export type Page = { path: string } & Record<Check, Observation>

export function completePage(page: Page) {
  return keys.every(key => page[key] !== null)
}

const baselineSchema = z.object({
  version: z.literal(1),
  profile: z.literal(profile),
  repository: z.string().min(1),
  revision: z.string().regex(/^[a-f0-9]{40}$/),
  pages: z.array(z.object({
    path: route,
    ...mapChecks(() => z.union([
      z.boolean(),
      z.literal('notApplicable'),
    ])),
  })).min(1),
})

export function readBaseline(text: string, repository: string) {
  let data: unknown
  try {
    data = JSON.parse(text)
  }
  catch {
    return null
  }
  const parsed = baselineSchema.safeParse(data)
  if (!parsed.success || parsed.data.repository !== repository)
    return null
  const rows = parsed.data.pages
  return new Set(rows.map(row => row.path)).size === rows.length
    ? parsed.data
    : null
}

export function compareHtml(pages: Page[], baseline: { pages: Page[], revision?: string } | null | undefined, source: Report['source'] = 'build') {
  const previous = new Map(baseline?.pages.map(page => [page.path, page]))
  const details: string[] = []
  const rows: Report['pages'] = []
  let regressions = 0
  let fixes = 0
  let complete = 0
  for (const page of pages) {
    const before = previous.get(page.path)
    previous.delete(page.path)
    const row: Report['pages'][number] = {
      path: page.path,
      ...mapChecks<Result>(() => 'unknown'),
    }
    if (baseline)
      row.evidence = mapChecks<Evidence[Check]>(key => [before?.[key] ?? null, page[key]])
    rows.push(row)
    if (baseline && !before)
      details.push(`- \`${page.path}\` · No matching baseline page`)
    if (completePage(page) && (!baseline || (before && completePage(before)))) {
      complete++
    }
    for (const key of keys) {
      const now = page[key]
      const was = before?.[key]
      row[key] = checkResult(was, now)
      const label = `- \`${page.path}\` · ${checks[key].label}`
      if (was === null)
        details.push(`${label} · Baseline unavailable`)
      if (now === null) {
        details.push(`${label} · Unavailable`)
      }
      else if (now === true && was === false) {
        fixes++
        details.push(`${label} restored`)
      }
      else if (now === false) {
        if (was === true)
          regressions++
        const state = was === true
          ? 'New'
          : was === false
            ? 'Existing'
            : 'Current'
        details.push(`- \`${page.path}\` · ${checks[key].issue} · ${state}`)
      }
    }
  }
  for (const path of previous.keys())
    details.push(`- \`${path}\` · Baseline page omitted from scan`)

  function outcome() {
    if (!pages.length || complete < pages.length || previous.size)
      return 'partial'
    if (baseline === null)
      return 'unavailable'
    if (!baseline)
      return 'standalone'
    if (regressions)
      return 'regressed'
    if (fixes)
      return 'recovered'
    return details.length ? 'unchanged' : 'clean'
  }
  const status = outcome()
  const heading = {
    partial: 'Partial coverage',
    unavailable: 'Comparison unavailable',
    standalone: 'Standalone scan',
    regressed: `${regressions} new ${regressions === 1
      ? 'issue'
      : 'issues'}`,
    recovered: 'Fixes detected',
    unchanged: 'No new issues',
    clean: 'Checks passed',
  }[status]
  const markdown = [
    `### Unlighthouse · ${heading}`,
    '',
    `${source === 'preview'
      ? 'Preview HTML'
      : 'HTML'} · ${complete} of ${pages.length + previous.size} pages ${baseline ? 'compared' : 'checked'} · ${keys.length} HTML checks`,
    '',
    ...details,
    '',
    `Pages ${baseline && complete === pages.length && pages.length
      ? 'compared'
      : 'selected'} · ${pages.map(page => `\`${page.path}\``).join(', ')}`,
    '',
  ].join('\n')
  const report: Report = {
    baseline: baseline?.revision,
    source,
    profile,
    complete: baseline ? complete : 0,
    total: pages.length + previous.size,
    pages: rows,
  }
  return {
    status,
    regressions,
    fixes,
    markdown,
    report,
  }
}
