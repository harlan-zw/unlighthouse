import { ChevronRightIcon } from 'lucide-react'
import { useState } from 'react'
import { CATEGORIES, type Page } from '../../types.ts'
import { Collapsible, CollapsibleContent, CollapsibleTrigger } from '@/components/ui/collapsible.tsx'
import { Table, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table.tsx'
import { cn } from '@/lib/utils.ts'
import { EmptyState, ErrorState, Skeleton } from '../components/controls.tsx'
import { LabTag } from '../components/issues.tsx'
import { Hero, Pad, TopBar } from '../components/layout.tsx'
import { RATING_TEXT } from '../components/score.tsx'
import { formatCount, formatScore, hostOf, pathOf, plural, scoreRating } from '../format.ts'
import { useDocumentTitle, useQuery } from '../hooks.ts'
import { RouteLink } from '../links.tsx'
import { samplePerTemplate, useScope } from '../scope.tsx'

const SAMPLE_LIMIT = 10
const HEADERS = ['Perf', 'A11y', 'Best pr.', 'SEO', 'Agentic'] as const

function SampleRow({ scanId, page }: { scanId: string, page: Page }) {
  const detail = useQuery('pages.get', { scanId, url: page.url, device: page.device })
  const count = detail.data ? detail.data.findings.length : null
  return (
    <RouteLink className="grid grid-cols-[minmax(0,1fr)_auto_5.5rem] items-center gap-x-4 rounded-md px-3 py-2 text-sm hover:bg-muted/60" route={{ name: 'page', scanId, url: page.url, device: page.device }}>
      <span className="truncate font-mono text-xs" title={page.url}>{pathOf(page.url)}</span>
      <span className="text-xs text-muted-foreground">{page.device === 'mobile' ? 'Mobile' : 'Desktop'}</span>
      <span className={cn('text-right text-xs tabular-nums', count === null ? 'text-muted-foreground' : count > 0 ? 'text-foreground' : 'text-muted-foreground')}>{count === null ? '…' : plural(count, 'issue')}</span>
    </RouteLink>
  )
}

function Samples({ scanId, template }: { scanId: string, template: string }) {
  const pages = useQuery('pages.list', { scanId, template, status: 'done', limit: SAMPLE_LIMIT, offset: 0 })
  if (pages.error)
    return <ErrorState error={pages.error} onRetry={pages.reload} compact />
  if (!pages.data)
    return <Skeleton lines={3} height={28} />
  if (pages.data.items.length === 0)
    return <EmptyState title="No audited pages" compact />
  return <div className="flex flex-col">{pages.data.items.map(page => <SampleRow key={`${page.url}|${page.device}`} scanId={scanId} page={page} />)}</div>
}

export function TemplatesPage() {
  const { scan, summary, templates, error } = useScope()
  const [open, setOpen] = useState<string | null>(null)
  const host = scan ? hostOf(scan.origin) : '…'
  useDocumentTitle(host === '…' ? 'Templates' : `Templates · ${host}`)
  const crumbs = scan
    ? [{ label: host, route: { name: 'site' as const, siteId: scan.siteId } }, { label: 'Templates' }]
    : [{ label: host }, { label: 'Templates' }]

  if (error && !scan)
    return <><TopBar crumbs={crumbs} /><ErrorState error={error} /></>
  if (!scan || !templates)
    return <><TopBar crumbs={crumbs} /><Pad><Skeleton lines={6} height={44} /></Pad></>

  const expanded = open ?? templates[0]?.template ?? ''
  const sample = samplePerTemplate(scan)
  const sub = [summary ? plural(summary.pages.discovered, 'page') : null, sample > 0 ? `${sample} audited per template` : 'all audited'].filter(Boolean).join(' · ')

  return (
    <>
      <TopBar crumbs={crumbs} />
      <Hero title={plural(templates.length, 'template')} sub={sub} />
      {templates.length === 0
        ? <EmptyState title="No templates" compact />
        : (
            <Table className="min-w-[860px]">
              <caption className="sr-only">Templates</caption>
              <TableHeader>
                <TableRow className="hover:bg-transparent">
                  <TableHead scope="col" className="pl-4 text-xs text-muted-foreground md:pl-6">Template</TableHead>
                  <TableHead scope="col" className="text-right text-xs text-muted-foreground">Pages</TableHead>
                  {HEADERS.map((label, i) => (
                    <TableHead key={label} scope="col" className="text-right text-xs text-muted-foreground">
                      <span className="inline-flex items-center gap-1.5">
                        {label}
                        {i === 0 && <LabTag summary={summary} />}
                      </span>
                    </TableHead>
                  ))}
                  <TableHead scope="col" className="pr-4 pl-6 text-xs text-muted-foreground md:pr-6">Top issue</TableHead>
                </TableRow>
              </TableHeader>
              {templates.map((t) => {
                const isOpen = expanded === t.template
                return (
                  <Collapsible key={t.template} open={isOpen} onOpenChange={next => setOpen(next ? t.template : '')} render={<tbody className="border-b" />}>
                    <TableRow className={cn('h-12 border-b-0', isOpen && 'bg-muted/40')}>
                      <TableHead scope="row" className="pl-2 font-normal md:pl-4">
                        <CollapsibleTrigger className="inline-flex max-w-80 items-center gap-1.5 rounded-sm px-2 py-1 font-mono text-xs outline-none hover:bg-muted focus-visible:ring-2 focus-visible:ring-ring">
                          <ChevronRightIcon className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', isOpen && 'rotate-90')} aria-hidden="true" />
                          <span className="truncate">{t.template}</span>
                        </CollapsibleTrigger>
                      </TableHead>
                      <TableCell className="text-right tabular-nums">{formatCount(t.pages)}</TableCell>
                      {CATEGORIES.map(category => <TableCell key={category} className={cn('text-right font-medium tabular-nums', RATING_TEXT[scoreRating(t.scores[category])])}>{formatScore(t.scores[category])}</TableCell>)}
                      <TableCell className="max-w-72 truncate pr-4 pl-6 md:pr-6">
                        {t.topIssue
                          ? <RouteLink className="truncate underline-offset-4 hover:underline" route={{ name: 'issue', scanId: scan.id, auditId: t.topIssue.auditId }}>{t.topIssue.title}</RouteLink>
                          : <span className="text-muted-foreground">—</span>}
                      </TableCell>
                    </TableRow>
                    <CollapsibleContent render={<tr className="bg-muted/20" />}>
                      <td colSpan={8} className="px-4 pt-1 pb-3 md:px-8">
                        <div className="sticky left-4 w-[calc(100vw-4rem)] md:left-8 md:w-[min(48rem,calc(100vw-23rem))]">
                          <Samples scanId={scan.id} template={t.template} />
                        </div>
                      </td>
                    </CollapsibleContent>
                  </Collapsible>
                )
              })}
            </Table>
          )}
    </>
  )
}
