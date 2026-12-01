import { ExternalLinkIcon } from 'lucide-react'
import { useState } from 'react'
import type { TemplateCount } from '../../contracts.ts'
import type { Device } from '../../types.ts'
import { Button, buttonVariants } from '@/components/ui/button.tsx'
import { Card, CardContent } from '@/components/ui/card.tsx'
import { Progress } from '@/components/ui/progress.tsx'
import { Separator } from '@/components/ui/separator.tsx'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table.tsx'
import { cn } from '@/lib/utils.ts'
import { ErrorState, Skeleton } from '../components/controls.tsx'
import { coversAll, severityLabel, TemplateTag } from '../components/issues.tsx'
import { CopyButton, Pad, Panel, TopBar, type Crumb } from '../components/layout.tsx'
import { CATEGORY_LABELS, formatCount, hostOf, pathOf, plural } from '../format.ts'
import { useClient, useDocumentTitle, useQuery } from '../hooks.ts'
import { RouteLink } from '../links.tsx'
import { useScope } from '../scope.tsx'

const ITEM_PREVIEW = 8

function ItemOrigin({ templates, known }: { templates: string[], known: TemplateCount[] | undefined }) {
  if (coversAll(templates, known))
    return <TemplateTag>all templates</TemplateTag>
  return (
    <span className="inline-flex items-center gap-1.5">
      <TemplateTag>{templates[0] ?? ''}</TemplateTag>
      {templates.length > 1 && <span className="text-xs text-muted-foreground" title={templates.slice(1).join(', ')}>{`+${templates.length - 1}`}</span>}
    </span>
  )
}

export function IssueDetailPage({ auditId }: { auditId: string }) {
  const client = useClient()
  const { scan, summary, templates: scanTemplates } = useScope()
  const detail = useQuery('issues.get', scan ? { scanId: scan.id, auditId } : null)
  const [all, setAll] = useState(false)
  const data = detail.data
  const issue = data?.issue
  const host = scan ? hostOf(scan.origin) : '…'
  useDocumentTitle(issue ? issue.title : 'Issue')

  const crumbs: Crumb[] = scan
    ? [{ label: host, route: { name: 'site', siteId: scan.siteId } }, { label: 'Issues', route: { name: 'scan', scanId: scan.id } }, { label: issue?.title ?? auditId }]
    : [{ label: host }, { label: 'Issues' }, { label: auditId }]

  if (detail.error)
    return <><TopBar crumbs={crumbs} /><ErrorState error={detail.error} onRetry={detail.reload} /></>
  if (!scan || !data || !issue)
    return <><TopBar crumbs={crumbs} /><Pad><Skeleton lines={5} height={28} /></Pad></>

  const call = `issues_get\n  scanId: ${scan.id}\n  auditId: ${issue.auditId}`
  const prompt = [
    `Unlighthouse scan ${scan.id} of ${scan.origin} found the issue "${issue.title}".`,
    'Use the unlighthouse MCP tools:',
    `1. issues_get with scanId "${scan.id}" and auditId "${issue.auditId}" for its pages and elements.`,
    'Fix this issue in this codebase.',
    `After deploying, run scans_start with site "${scan.origin}" and wait with scans_wait, then check that the issue is gone.`,
  ].join('\n')
  const byTemplate = new Map<string, { urls: Set<string>, example: string, device: Device }>()
  for (const page of data.pages) {
    const entry = byTemplate.get(page.template) ?? { urls: new Set<string>(), example: page.url, device: page.device }
    entry.urls.add(page.url)
    byTemplate.set(page.template, entry)
  }
  const templates = [...byTemplate].sort((a, b) => b[1].urls.size - a[1].urls.size || (a[0] < b[0] ? -1 : 1))
  const biggest = templates[0]?.[1].urls.size ?? 1
  const items = all ? data.items : data.items.slice(0, ITEM_PREVIEW)
  const first = data.pages[0]
  const report = first ? client.reportUrl(scan.id, first.device, first.url) : null
  const total = summary?.pages.audited
  const line = [
    total ? `${formatCount(issue.pages)} of ${plural(total, 'page')}` : plural(issue.pages, 'page'),
    issue.items > 0 ? plural(issue.items, 'element') : null,
    plural(issue.templates.length, 'template'),
  ].filter(Boolean).join(' · ')

  return (
    <>
      <TopBar
        crumbs={crumbs}
        actions={(
          <>
            <CopyButton text={prompt}>Copy for agent</CopyButton>
            {client.mode === 'live' && <a className={buttonVariants({ variant: 'outline', size: 'sm' })} href={`/export/${encodeURIComponent(scan.id)}/issues.csv`} download>Export CSV</a>}
          </>
        )}
      />
      <div className="flex flex-1 flex-wrap">
        <div className="flex min-w-0 flex-[999_1_480px] flex-col gap-7 px-4 py-6 md:px-6">
          <div className="flex max-w-3xl flex-col gap-2">
            <h1 className="text-2xl font-semibold tracking-tight">{issue.title}</h1>
            <p className="text-sm text-muted-foreground">{line}</p>
          </div>
          {data.items.length > 0 && (
            <Panel title="Elements" hint={formatCount(data.items.length)} flush>
              <Table className="min-w-[420px]">
                <TableHeader>
                  <TableRow className="hover:bg-transparent">
                    <TableHead className="pl-4 text-xs text-muted-foreground">Element</TableHead>
                    <TableHead className="text-xs text-muted-foreground">Comes from</TableHead>
                    <TableHead className="pr-4 text-right text-xs text-muted-foreground">Pages</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {items.map(item => (
                    <TableRow key={item.key}>
                      <TableCell className="max-w-[28rem] pl-4 font-mono text-xs break-all whitespace-normal" title={item.key}>{item.label ?? item.key}</TableCell>
                      <TableCell>{item.templates[0] && <ItemOrigin templates={item.templates} known={scanTemplates} />}</TableCell>
                      <TableCell className="pr-4 text-right tabular-nums">{formatCount(item.pages)}</TableCell>
                    </TableRow>
                  ))}
                </TableBody>
              </Table>
              {data.items.length > ITEM_PREVIEW && (
                <div className="border-t px-2 py-1.5">
                  <Button variant="ghost" size="sm" aria-expanded={all} onClick={() => setAll(v => !v)}>
                    {all ? 'Show fewer' : `Show all ${formatCount(data.items.length)} items`}
                  </Button>
                </div>
              )}
            </Panel>
          )}
          <section aria-labelledby="templates-h" className="flex flex-col gap-3">
            <h2 id="templates-h" className="text-sm font-semibold">Templates</h2>
            <div className="grid grid-cols-[repeat(auto-fill,minmax(220px,1fr))] gap-3">
              {templates.map(([pattern, entry]) => (
                <Card key={pattern} size="sm" className="gap-3">
                  <CardContent className="flex flex-col gap-3">
                    <span className="flex items-center justify-between gap-2">
                      <TemplateTag>{pattern}</TemplateTag>
                      <span className="text-xs text-muted-foreground tabular-nums">{plural(entry.urls.size, 'page')}</span>
                    </span>
                    <Progress value={Math.round((entry.urls.size / biggest) * 100)} aria-label={`${pattern} share`} className="[&_[data-slot=progress-indicator]]:bg-severity-high" />
                    <RouteLink className="truncate font-mono text-xs text-muted-foreground hover:text-foreground hover:underline" route={{ name: 'page', scanId: scan.id, url: entry.example, device: entry.device }} title={entry.example}>{pathOf(entry.example)}</RouteLink>
                  </CardContent>
                </Card>
              ))}
            </div>
          </section>
        </div>
        <aside className="flex min-w-0 flex-[1_1_280px] flex-col gap-5 border-t bg-sidebar/50 px-5 py-6 lg:max-w-85 lg:border-t-0 lg:border-l" aria-label="Issue properties">
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-3 text-sm">
            <dt className="text-muted-foreground">Category</dt>
            <dd>{issue.category ? CATEGORY_LABELS[issue.category] : '—'}</dd>
            <dt className="text-muted-foreground">Severity</dt>
            <dd className={cn(issue.severity === 'fail' ? 'text-severity-high' : 'text-severity-medium')}>{severityLabel(issue.severity)}</dd>
            <dt className="text-muted-foreground">Devices</dt>
            <dd>{issue.devices.map(d => d === 'mobile' ? 'Mobile' : 'Desktop').join(', ')}</dd>
            <dt className="text-muted-foreground">Audit</dt>
            <dd className="font-mono text-xs leading-5 break-all">{issue.auditId}</dd>
          </dl>
          <Separator />
          <div className="flex flex-col gap-2">
            <span className="text-sm font-medium">Agent</span>
            <pre className="rounded-md border bg-muted/50 px-3 py-2.5 font-mono text-xs leading-5 break-words whitespace-pre-wrap">{call}</pre>
          </div>
          {report && (
            <a className="inline-flex items-center gap-1.5 text-sm underline-offset-4 hover:underline" href={report} target="_blank" rel="noreferrer">
              Lighthouse report
              <ExternalLinkIcon className="size-3.5" aria-hidden="true" />
            </a>
          )}
        </aside>
      </div>
    </>
  )
}
