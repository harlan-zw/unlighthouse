import { useNavigate, useSearch } from '@tanstack/react-router'
import { ArrowDownUpIcon, ChevronRightIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import { SITE_CHECK_IDS } from '../../analysis/summary.ts'
import type { IssueQuery } from '../../contracts.ts'
import { CATEGORIES, type Category, type Issue } from '../../types.ts'
import { Badge } from '@/components/ui/badge.tsx'
import { Button, buttonVariants } from '@/components/ui/button.tsx'
import { Card } from '@/components/ui/card.tsx'
import { cn } from '@/lib/utils.ts'
import { EmptyState, ErrorState, FilterSelect, ScanPill, Skeleton } from '../components/controls.tsx'
import { CategoryPill, firstTemplate, itemSummary, LabTag, SeverityIcon, TemplateTag } from '../components/issues.tsx'
import { CopyButton, Hero, Pad, TopBar } from '../components/layout.tsx'
import { RATING_TEXT } from '../components/score.tsx'
import { CATEGORY_LABELS, formatCount, formatScore, hostOf, plural, scoreRating } from '../format.ts'
import { useClient, useDocumentTitle, useQuery } from '../hooks.ts'
import { RouteLink } from '../links.tsx'
import { useRestart } from '../restart.ts'
import type { IssueSearch } from '../router.tsx'
import { categoryMedian } from '../scores.ts'
import { useScope } from '../scope.tsx'

type Sort = 'impact' | 'pages' | 'title'

const SORTS: Array<{ id: Sort, label: string }> = [
  { id: 'impact', label: 'Impact ↓' },
  { id: 'pages', label: 'Pages ↓' },
  { id: 'title', label: 'Title A–Z' },
]

function sortIssues(list: Issue[], sort: Sort): Issue[] {
  if (sort === 'impact')
    return list
  if (sort === 'pages')
    return list.toSorted((a, b) => b.pages - a.pages || b.impact - a.impact)
  return list.toSorted((a, b) => a.title.localeCompare(b.title, 'en'))
}

const PAGE = 500

function useAllIssues(input: IssueQuery | null, refresh: number): { data: Issue[] | undefined, error: Error | null, loading: boolean, reload: () => void } {
  const client = useClient()
  const key = input ? JSON.stringify(input) : null
  const [state, setState] = useState<{ key: string | null, data: Issue[] | undefined, error: Error | null, loading: boolean }>({ key: null, data: undefined, error: null, loading: false })
  const [nonce, setNonce] = useState(0)
  useEffect(() => {
    if (!key || !input)
      return
    let cancelled = false
    setState(prev => ({ ...prev, loading: true, error: null }))
    void (async () => {
      const items: Issue[] = []
      let total = 0
      do {
        const page = await client.call('issues.list', { ...input, limit: PAGE, offset: items.length })
        items.push(...page.items)
        total = page.total
        if (page.items.length === 0)
          break
      } while (items.length < total)
      return items
    })().then(
      (data) => {
        if (!cancelled)
          setState({ key, data, error: null, loading: false })
      },
      (error: unknown) => {
        if (!cancelled)
          setState(prev => ({ ...prev, error: error instanceof Error ? error : new Error(String(error)), loading: false }))
      },
    )
    return () => {
      cancelled = true
    }
  }, [client, key, refresh, nonce])
  return { data: state.data, error: state.error, loading: state.loading, reload: () => setNonce(n => n + 1) }
}

function merge(prev: IssueSearch, next: { [K in keyof IssueSearch]?: IssueSearch[K] | null }): IssueSearch {
  const out: Record<string, unknown> = { ...prev }
  for (const [key, value] of Object.entries(next)) {
    if (value === null || value === undefined || value === '')
      delete out[key]
    else
      out[key] = value
  }
  return out as IssueSearch
}

export function IssuesPage() {
  const client = useClient()
  const { scan, summary, templates, siteScans, refresh, error } = useScope()
  const search = useSearch({ from: '/scans/$scanId/' })
  const navigate = useNavigate({ from: '/scans/$scanId/' })
  const setSearch = (next: { [K in keyof IssueSearch]?: IssueSearch[K] | null }) => void navigate({ search: prev => merge(prev, next), replace: true })
  const [sort, setSort] = useState<Sort>('impact')
  const category = search.category ?? null
  const device = search.device ?? null
  const template = search.template ?? ''
  const { restart, busy, error: restartError } = useRestart(scan)

  const input: IssueQuery = { scanId: scan?.id ?? '', limit: PAGE, offset: 0 }
  if (device)
    input.device = device
  if (template)
    input.template = template
  const issues = useAllIssues(scan ? input : null, refresh)
  const baselineId = summary?.baseline?.scanId
  const comparison = useQuery('compare', scan && baselineId ? { base: baselineId, head: scan.id } : null, refresh)
  const fresh = new Set(comparison.data?.issues.new.map(issue => issue.auditId))

  const host = scan ? hostOf(scan.origin) : '…'
  useDocumentTitle(host === '…' ? 'Issues' : `Issues · ${host}`)

  if (error && !scan)
    return <><TopBar crumbs={[{ label: 'Issues' }]} /><ErrorState error={error} /></>
  if (!scan)
    return <><TopBar crumbs={[{ label: '…' }]} /><Pad><Skeleton lines={6} height={44} /></Pad></>

  const all = issues.data?.filter(issue => !SITE_CHECK_IDS.has(issue.auditId)) ?? []
  const counts = new Map<Category, number>()
  for (const issue of all) {
    if (issue.category)
      counts.set(issue.category, (counts.get(issue.category) ?? 0) + 1)
  }
  const rows = sortIssues(category ? all.filter(issue => issue.category === category) : all, sort)
  const stopped = scan.status === 'failed' || scan.status === 'cancelled'
  const bare = stopped && all.length === 0
  const baseline = summary?.baseline
  const prev = baseline ? siteScans.numberOf(baseline.scanId) : null
  const prevLabel = prev ? `#${prev}` : 'previous'
  const sortLabel = SORTS.find(entry => entry.id === sort)?.label ?? ''

  const agentPrompt = [
    `Unlighthouse scan ${scan.id} of ${scan.origin} found ${summary ? plural(summary.issueCount, 'issue') : 'issues'}.`,
    'Use the unlighthouse MCP tools:',
    `1. scans_summary with scanId "${scan.id}".`,
    `2. issues_list with scanId "${scan.id}" for the issues, highest impact first.`,
    `3. issues_get with scanId "${scan.id}" and each issue's auditId for its pages and elements.`,
    'Fix the issues in this codebase, starting with the highest impact.',
    `After deploying, run scans_start with site "${scan.origin}", wait with scans_wait, then compare the new scan with this one.`,
  ].join('\n')

  return (
    <>
      <TopBar
        crumbs={[{ label: host, route: { name: 'site', siteId: scan.siteId } }, { label: 'Issues' }]}
        status={<ScanPill status={scan.status} />}
        actions={(
          <>
            {summary && !bare && <CopyButton text={agentPrompt}>Copy for agent</CopyButton>}
            {baseline && <RouteLink className={buttonVariants({ variant: 'outline', size: 'sm' })} route={{ name: 'compare', siteId: scan.siteId, base: baseline.scanId, head: scan.id }}>{`Compare with ${prevLabel}`}</RouteLink>}
            {client.mode !== 'static' && <Button size="sm" onClick={() => void restart()} disabled={busy}>Rescan</Button>}
          </>
        )}
      />
      {restartError && <p className="px-4 pt-3 text-sm text-destructive md:px-6" role="alert">{restartError}</p>}
      <Hero
        title={stopped ? `Scan ${scan.status}` : summary ? plural(summary.issueCount, 'issue') : '—'}
        sub={stopped ? [scan.error, all.length > 0 ? `${plural(all.length, 'issue')} found before it stopped` : null].filter(Boolean).join(' · ') || undefined : summary ? [`${plural(summary.findingCount, 'finding')}`, plural(summary.pages.discovered, 'page'), templates ? plural(templates.length, 'template') : null].filter(Boolean).join(' · ') : undefined}
        aside={baseline && (
          <RouteLink className="flex flex-wrap gap-3.5 text-sm text-muted-foreground tabular-nums hover:text-foreground" route={{ name: 'compare', siteId: scan.siteId, base: baseline.scanId, head: scan.id }}>
            {baseline.issues.new > 0 && <span className="text-new">{`+${formatCount(baseline.issues.new)} new`}</span>}
            {baseline.issues.fixed > 0 && <span className="text-fixed">{`${formatCount(baseline.issues.fixed)} fixed`}</span>}
            <span>{`since ${prevLabel}`}</span>
          </RouteLink>
        )}
      />
      {!bare && <section className="grid grid-cols-2 gap-3 border-b px-4 py-4 sm:grid-cols-3 md:px-6 lg:grid-cols-5" aria-label="Categories">
        {CATEGORIES.map((c) => {
          const median = categoryMedian(summary, c, device)
          const on = category === c
          return (
            <Card key={c} size="sm" className={cn('relative gap-0 p-0 transition-colors hover:bg-muted/40', on && 'bg-muted/60 ring-foreground/40')}>
              <button type="button" className="flex h-full w-full flex-col gap-2.5 rounded-xl p-4 text-left outline-none focus-visible:ring-2 focus-visible:ring-ring" aria-pressed={on} onClick={() => setSearch({ category: on ? null : c })}>
                <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                  <span className="truncate">{CATEGORY_LABELS[c]}</span>
                  {c === 'performance' && <LabTag summary={summary} />}
                </span>
                <span className="flex flex-wrap items-baseline gap-2">
                  <span className={cn('text-2xl font-semibold tabular-nums', RATING_TEXT[scoreRating(median)])}>{formatScore(median)}</span>
                  <span className="text-xs text-muted-foreground">{plural(counts.get(c) ?? 0, 'issue')}</span>
                </span>
              </button>
            </Card>
          )
        })}
      </section>}
      {!bare && <section aria-label="Issues">
        <div className="flex flex-wrap items-center justify-between gap-2.5 border-b px-4 py-3 md:px-6">
          <div className="flex flex-wrap gap-1.5">
            <FilterSelect label="Category" value={category ?? ''} placeholder="All categories" options={CATEGORIES.map(c => ({ value: c, label: CATEGORY_LABELS[c] }))} onChange={value => setSearch({ category: (CATEGORIES.find(c => c === value) ?? null) })} />
            <FilterSelect label="Template" value={template} placeholder="Any template" mono options={templates?.map(t => ({ value: t.template, label: t.template })) ?? []} onChange={value => setSearch({ template: value || null })} />
            <FilterSelect label="Device" value={device ?? ''} placeholder="Any device" disabled={scan.devices.length < 2} options={scan.devices.map(d => ({ value: d, label: d === 'mobile' ? 'Mobile' : 'Desktop' }))} onChange={value => setSearch({ device: scan.devices.find(d => d === value) ?? null })} />
          </div>
          <Button variant="ghost" size="sm" onClick={() => setSort(SORTS[(SORTS.findIndex(entry => entry.id === sort) + 1) % SORTS.length]?.id ?? 'impact')} aria-label={`Sort: ${sortLabel}`}>
            <ArrowDownUpIcon data-icon="inline-start" />
            {sortLabel}
          </Button>
        </div>
        {issues.error && <ErrorState error={issues.error} onRetry={issues.reload} compact />}
        {!issues.data && !issues.error && <Pad><Skeleton lines={6} height={36} /></Pad>}
        {issues.data && rows.length === 0 && <EmptyState title="No issues" compact />}
        {rows.length > 0 && (
          <ul className="divide-y border-b">
            {rows.map(issue => (
              <li key={issue.auditId}>
                <RouteLink className="group grid min-h-12 grid-cols-[16px_minmax(0,1fr)] items-center gap-x-3 gap-y-1 px-4 py-2.5 outline-none hover:bg-muted/40 focus-visible:bg-muted/60 sm:grid-cols-[16px_minmax(0,1fr)_auto] md:px-6" route={{ name: 'issue', scanId: scan.id, auditId: issue.auditId }}>
                  <SeverityIcon severity={issue.severity} />
                  <span className="flex min-w-0 flex-wrap items-center gap-x-2.5 gap-y-1">
                    <span className="font-medium">{issue.title}</span>
                    <span className="max-w-90 truncate text-sm text-muted-foreground">{itemSummary(issue)}</span>
                    {fresh.has(issue.auditId) && <Badge variant="outline" className="border-new/40 font-normal text-new">new</Badge>}
                  </span>
                  <span className="col-start-2 flex flex-wrap items-center gap-2 sm:col-start-3 sm:justify-end">
                    <TemplateTag>{firstTemplate(issue, templates)}</TemplateTag>
                    <CategoryPill category={issue.category} />
                    <span className="min-w-20 text-right text-sm tabular-nums">{plural(issue.pages, 'page')}</span>
                    <ChevronRightIcon className="size-4 text-muted-foreground opacity-0 transition-opacity group-hover:opacity-100 max-sm:hidden" aria-hidden="true" />
                  </span>
                </RouteLink>
              </li>
            ))}
          </ul>
        )}
      </section>}
    </>
  )
}
