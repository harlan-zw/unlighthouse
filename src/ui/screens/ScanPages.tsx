import { useNavigate, useSearch } from '@tanstack/react-router'
import { SearchIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { ScanSummary } from '../../analysis/summary.ts'
import type { PageQuery, TemplateCount } from '../../contracts.ts'
import { CATEGORIES, METRICS, type Page, type PageStatus, type Scan } from '../../types.ts'
import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'
import { useDebounced, useDocumentTitle, useQuery } from '../hooks.ts'
import { CATEGORY_LABELS, CATEGORY_SHORT, formatCount, hostOf, METRIC_LABELS, METRIC_SHORT, plural } from '../format.ts'
import { RouteLink, useGo } from '../links.tsx'
import type { PageListSearch } from '../router.tsx'
import { DeviceToggle, EmptyState, ErrorState, FilterSelect, ScanPill, Skeleton, StatusBadge } from '../components/controls.tsx'
import { LabTag } from '../components/issues.tsx'
import { DataTable, type Column, type SortState } from '../components/DataTable.tsx'
import { Hero, Pad, TopBar } from '../components/layout.tsx'
import { MetricValue, Score } from '../components/score.tsx'
import { useScope } from '../scope.tsx'

const LIMIT = 50
const STATUSES: PageStatus[] = ['done', 'failed', 'skipped', 'queued', 'running']
type SortKey = NonNullable<PageQuery['sort']>
const SORT_KEYS: readonly string[] = [...CATEGORIES, ...METRICS, 'url', 'template']

type SearchPatch = { [K in keyof PageListSearch]?: PageListSearch[K] | null }

function merge(prev: PageListSearch, next: SearchPatch): PageListSearch {
  const out: Record<string, unknown> = { ...prev }
  for (const [key, value] of Object.entries(next)) {
    if (value === null || value === undefined || value === '')
      delete out[key]
    else
      out[key] = value
  }
  return out as PageListSearch
}

function PagesTable({ scan, summary, refresh, templates }: { scan: Scan, summary: ScanSummary | undefined, refresh: number, templates: TemplateCount[] | undefined }) {
  const go = useGo()
  const params = useSearch({ from: '/scans/$scanId/pages' })
  const navigate = useNavigate({ from: '/scans/$scanId/pages' })
  const setParams = (next: SearchPatch) => void navigate({ search: prev => merge(prev, next), replace: true })
  const device = params.device ?? 'all'
  const template = params.template ?? ''
  const status = params.status ?? ''
  const sortParam = params.sort
  const sort: SortKey = sortParam && SORT_KEYS.includes(sortParam) ? sortParam as SortKey : 'performance'
  const order = params.order ?? 'asc'
  const offset = params.offset ?? 0
  const [search, setSearch] = useState(params.q ?? '')
  const debounced = useDebounced(search, 250)

  useEffect(() => {
    if ((params.q ?? '') !== debounced)
      setParams({ q: debounced, offset: null })
  }, [debounced])

  const input: PageQuery = { scanId: scan.id, sort, order, limit: LIMIT, offset }
  if (device !== 'all')
    input.device = device
  if (template)
    input.template = template
  if (status)
    input.status = status
  if (debounced)
    input.search = debounced
  const pages = useQuery('pages.list', input, refresh)

  const columns: Column<Page>[] = [
    {
      key: 'url',
      header: 'Page',
      sortable: true,
      className: 'max-w-96',
      render: page => (
        <span className="flex min-w-0 flex-col gap-0.5">
          <RouteLink route={{ name: 'page', scanId: scan.id, url: page.url, device: page.device }} className="truncate font-medium underline-offset-4 hover:underline" title={page.url}>{page.path}</RouteLink>
          <span className="truncate font-mono text-[11px] text-muted-foreground">{page.template}</span>
        </span>
      ),
    },
    {
      key: 'device',
      header: <span className="sr-only">Device</span>,
      render: page => (
        <span className="text-muted-foreground" title={page.device}>
          {page.device === 'mobile' ? 'M' : 'D'}
          <span className="sr-only">{page.device}</span>
        </span>
      ),
    },
    ...CATEGORIES.map(category => ({
      key: category,
      header: category === 'performance' ? <span className="inline-flex items-center gap-1.5">{CATEGORY_SHORT[category]}<LabTag summary={summary} /></span> : CATEGORY_SHORT[category],
      title: CATEGORY_LABELS[category],
      sortable: true,
      defaultOrder: 'asc' as const,
      align: 'right' as const,
      ...(category === 'performance' ? {} : { hideBelow: 'sm' as const }),
      render: (page: Page) => page.status === 'done' ? <Score score={page.scores[category]} label={CATEGORY_LABELS[category]} /> : category === 'performance' ? <StatusBadge status={page.status} /> : <span className="text-muted-foreground">—</span>,
    })),
    ...METRICS.map(metric => ({
      key: metric,
      header: METRIC_SHORT[metric],
      title: METRIC_LABELS[metric],
      sortable: true,
      defaultOrder: 'desc' as const,
      align: 'right' as const,
      hideBelow: (metric === 'lcp' ? 'sm' : 'md') as 'sm' | 'md',
      render: (page: Page) => <MetricValue metric={metric} value={page.metrics[metric]} device={page.device} icon={false} />,
    })),
  ]

  const onSort = (next: SortState) => setParams({ sort: next.key, order: next.order, offset: null })

  return (
    <div>
      <div className="flex flex-wrap items-center gap-2 border-b px-4 py-3 md:px-6" role="search">
        <label className="relative min-w-0 flex-[1_1_220px]">
          <span className="sr-only">Search</span>
          <SearchIcon className="pointer-events-none absolute top-1/2 left-2.5 size-4 -translate-y-1/2 text-muted-foreground" aria-hidden="true" />
          <Input className="h-8 pl-8" type="search" placeholder="Filter by URL" value={search} onChange={event => setSearch(event.target.value)} />
        </label>
        <DeviceToggle value={device} devices={scan.devices} includeAll onChange={value => setParams({ device: value === 'all' ? null : value, offset: null })} />
        <FilterSelect label="Template" value={template} placeholder={templates ? `All templates (${formatCount(templates.length)})` : 'All templates'} mono options={templates?.map(option => ({ value: option.template, label: `${option.template} · ${formatCount(option.pages)}` })) ?? []} onChange={next => setParams({ template: next || null, offset: null })} />
        <FilterSelect label="Status" value={status} placeholder="Any status" options={STATUSES.map(s => ({ value: s, label: s }))} onChange={next => setParams({ status: STATUSES.find(s => s === next) ?? null, offset: null })} />
      </div>
      {pages.error
        ? <ErrorState error={pages.error} onRetry={pages.reload} compact />
        : (
            <DataTable
              caption="Pages"
              columns={columns}
              rows={pages.data?.items}
              rowKey={page => `${page.url}|${page.device}`}
              loading={pages.loading}
              sort={{ key: sort, order }}
              onSortChange={onSort}
              onRowActivate={page => go({ name: 'page', scanId: scan.id, url: page.url, device: page.device })}
              empty={(
                <EmptyState title="No pages match" compact action={<Button variant="outline" size="sm" onClick={() => { setSearch(''); setParams({ q: null, device: null, template: null, status: null, offset: null }) }}>Clear filters</Button>} />
              )}
              pagination={{ offset, limit: LIMIT, total: pages.data?.total ?? 0, onChange: next => setParams({ offset: next || null }) }}
            />
          )}
    </div>
  )
}

export function PagesPage() {
  const { scan, summary, templates, refresh, error } = useScope()
  const host = scan ? hostOf(scan.origin) : '…'
  useDocumentTitle(host === '…' ? 'Pages' : `Pages · ${host}`)
  if (error && !scan)
    return <><TopBar crumbs={[{ label: 'Pages' }]} /><ErrorState error={error} /></>
  if (!scan)
    return <><TopBar crumbs={[{ label: host }, { label: 'Pages' }]} /><Pad><Skeleton lines={6} height={36} /></Pad></>
  return (
    <>
      <TopBar crumbs={[{ label: host, route: { name: 'site', siteId: scan.siteId } }, { label: 'Pages' }]} status={<ScanPill status={scan.status} />} />
      <Hero title={summary ? plural(summary.pages.discovered, 'page') : 'Pages'} />
      <PagesTable scan={scan} summary={summary} refresh={refresh} templates={templates} />
    </>
  )
}
