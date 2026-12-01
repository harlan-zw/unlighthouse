import { ArrowRightIcon } from 'lucide-react'
import { useEffect, useState } from 'react'
import type { BudgetResult } from '../../analysis/budgets.ts'
import type { IssueDiff } from '../../analysis/compare.ts'
import { SITE_CHECK_IDS } from '../../analysis/summary.ts'
import { CATEGORIES, type Category, type Metric, type Scan } from '../../types.ts'
import { Badge } from '@/components/ui/badge.tsx'
import { Card, CardContent } from '@/components/ui/card.tsx'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select.tsx'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table.tsx'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs.tsx'
import { cn } from '@/lib/utils.ts'
import { EmptyState, ErrorState, Skeleton } from '../components/controls.tsx'
import { CategoryPill, LabTag } from '../components/issues.tsx'
import { Hero, Pad, TopBar } from '../components/layout.tsx'
import { RATING_TEXT } from '../components/score.tsx'
import { CATEGORY_LABELS, formatCount, formatMetric, formatScore, formatWhen, hostOf, METRIC_SHORT, plural, scoreRating, shortCommit } from '../format.ts'
import { useDocumentTitle, useQuery } from '../hooks.ts'
import { RouteLink, useGo, type Route } from '../links.tsx'
import { average, categoryMedian } from '../scores.ts'
import { useSiteScans } from '../scope.tsx'

type Tab = 'new' | 'regressed' | 'fixed'

function scanOption(scan: Scan, number: number | null): string {
  const label = number ? `#${number}` : scan.id
  if (!scan.branch)
    return `${label} · ${formatWhen(scan.createdAt)}`
  return [label, scan.branch, shortCommit(scan.commit)].filter(Boolean).join(' · ')
}

function budgetText(result: BudgetResult): string {
  const [kind = '', name = ''] = result.rule.split(':')
  const limit = result.limit
  let text: string
  if (kind === 'score')
    text = `${CATEGORY_LABELS[name as Category]?.toLowerCase() ?? name} below ${Math.round(limit * 100)}`
  else if (kind === 'metric')
    text = `${METRIC_SHORT[name as Metric] ?? name} over ${formatMetric(name as Metric, limit)}`
  else if (kind === 'regression')
    text = `${CATEGORY_LABELS[name as Category]?.toLowerCase() ?? name} dropped over ${Math.round(limit * 100)}`
  else if (result.rule === 'new-issues')
    text = `new issues over ${limit}`
  else
    text = `${result.rule.replace(/[:_-]+/g, ' ')} limit ${limit}`
  const plain = result.scope === 'site' || result.scope === 'mobile' || result.scope === 'desktop'
  return plain ? text : `${text} (${result.scope})`
}

function Picker({ label, value, options, onChange, disabled }: { label: string, value: string, options: Array<{ value: string, label: string, disabled?: boolean }>, onChange: (value: string) => void, disabled?: boolean }) {
  const items = [{ value: '', label }, ...options]
  return (
    <Select items={items} value={value} onValueChange={next => onChange(next ?? '')} disabled={disabled ?? false}>
      <SelectTrigger size="sm" aria-label={label} className="max-w-60">
        <SelectValue />
      </SelectTrigger>
      <SelectContent alignItemWithTrigger={false} align="start">
        {options.map(option => <SelectItem key={option.value} value={option.value} disabled={option.disabled ?? false}>{option.label}</SelectItem>)}
      </SelectContent>
    </Select>
  )
}

const TABS: Tab[] = ['new', 'regressed', 'fixed']

export function ComparePage({ siteId, base, head }: { siteId: number | null, base: string | null, head: string | null }) {
  const go = useGo()
  const sites = useQuery('sites.list', {})
  const site = siteId === null ? undefined : sites.data?.find(s => s.id === siteId)
  const siteScans = useSiteScans(site?.origin ?? null)
  const done = siteScans.items?.filter(s => s.status === 'done')
  const ready = Boolean(base && head && base !== head)
  const comparison = useQuery('compare', ready && base && head ? { base, head } : null)
  const budgets = useQuery('budgets.check', head ? { scanId: head } : null)
  const headSummary = useQuery('scans.summary', head ? { scanId: head } : null)
  const [tab, setTab] = useState<Tab>('new')
  const host = site ? hostOf(site.origin) : null
  useDocumentTitle(host ? `Compare · ${host}` : 'Compare')

  useEffect(() => {
    if (!done || siteId === null || (base && head))
      return
    const nextHead = head ?? done[0]?.id ?? null
    const nextBase = base ?? done.find(s => s.id !== nextHead)?.id ?? null
    if (nextHead && nextBase)
      go({ name: 'compare', siteId, base: nextBase, head: nextHead }, { replace: true })
  }, [done, siteId, base, head, go])

  useEffect(() => {
    if (siteId === null && sites.data?.length === 1 && sites.data[0])
      go({ name: 'compare', siteId: sites.data[0].id, base: null, head: null }, { replace: true })
  }, [siteId, sites.data, go])

  const set = (next: { siteId?: number | null, base?: string | null, head?: string | null }) =>
    go({ name: 'compare', siteId: next.siteId !== undefined ? next.siteId : siteId, base: next.base !== undefined ? next.base : base, head: next.head !== undefined ? next.head : head }, { replace: true })

  const crumbs: Array<{ label: string, route?: Route }> = host && siteId !== null ? [{ label: host, route: { name: 'site', siteId } }, { label: 'Compare' }] : [{ label: 'Home', route: { name: 'home' } }, { label: 'Compare' }]
  const scanOptions = (other: string | null) => done?.map(s => ({ value: s.id, label: scanOption(s, siteScans.numberOf(s.id)), disabled: s.id === other })) ?? []

  const pickers = (
    <div className="flex flex-wrap items-center gap-2">
      {!site && (
        <Picker label="Choose a site" value="" options={sites.data?.map(s => ({ value: String(s.id), label: hostOf(s.origin) })) ?? []} onChange={value => set({ siteId: value ? Number(value) : null, base: null, head: null })} />
      )}
      {site && (
        <>
          <Picker label="Base" value={base ?? ''} options={scanOptions(head)} onChange={value => set({ base: value || null })} disabled={!done} />
          <ArrowRightIcon className="size-3.5 text-muted-foreground" aria-hidden="true" />
          <Picker label="Head" value={head ?? ''} options={scanOptions(base)} onChange={value => set({ head: value || null })} disabled={!done} />
        </>
      )}
    </div>
  )

  const data = comparison.data
  let body
  if (sites.error)
    body = <ErrorState error={sites.error} onRetry={sites.reload} />
  else if (comparison.error)
    body = <ErrorState error={comparison.error} onRetry={comparison.reload} />
  else if (!site)
    body = sites.data ? <EmptyState title="Choose a site" compact /> : <Pad><Skeleton lines={4} height={44} /></Pad>
  else if (!ready)
    body = done && done.length < 2 ? <EmptyState title="Two scans needed" compact /> : <EmptyState title="Choose two scans" compact />
  else if (!data)
    body = <Pad><Skeleton lines={6} height={44} /></Pad>
  else {
    const real = (list: IssueDiff[]) => list.filter(issue => !SITE_CHECK_IDS.has(issue.auditId))
    const created = real(data.issues.new)
    const fixed = real(data.issues.fixed)
    const persisting = real(data.issues.persisting)
    const regressed = persisting.filter(issue => issue.pagesDelta > 0)
    const unchanged = persisting.length - regressed.length
    const baseIssues = fixed.length + persisting.length + real(data.issues.unknown).length
    const headIssues = created.length + persisting.length
    const groups: Record<Tab, IssueDiff[]> = { new: created, regressed, fixed }
    const failed = budgets.data?.results.find(result => !result.passed && !result.skipped)
    const checked = budgets.data?.results.some(result => !result.skipped) ?? false
    body = (
      <>
        <Hero
          title={`${formatCount(baseIssues)} → ${plural(headIssues, 'issue')}`}
          sub={`${formatCount(created.length)} new · ${formatCount(regressed.length)} regressed · ${formatCount(fixed.length)} fixed · ${formatCount(unchanged)} unchanged`}
          aside={checked && budgets.data && (
            <Badge variant="outline" className={cn('h-7 gap-2 px-3 font-normal', failed ? 'border-score-poor/40 text-score-poor' : 'border-score-good/40 text-score-good')}>
              <span className="size-1.5 rounded-full bg-current" aria-hidden="true" />
              {failed ? `Budget failed: ${budgetText(failed)}` : 'Budgets passed'}
            </Badge>
          )}
        />
        <section className="grid grid-cols-2 gap-3 border-b px-4 py-4 sm:grid-cols-3 md:px-6 lg:grid-cols-5" aria-label="Category change">
          {CATEGORIES.map((category) => {
            const deltas = data.devices.map(device => device.scores[category]?.delta).filter((value): value is number => value !== undefined)
            const delta = average(deltas)
            const noise = data.noise.scores[category]
            const points = delta === null ? 0 : Math.round(Math.abs(delta) * 100)
            const flat = delta === null || Math.abs(delta) < noise || points === 0
            const text = delta === null ? '' : flat ? `±${points} noise` : `${delta > 0 ? '+' : '−'}${points}`
            const median = categoryMedian(headSummary.data, category, null)
            return (
              <Card key={category} size="sm">
                <CardContent className="flex flex-col gap-1.5">
                  <span className="flex items-center justify-between gap-2 text-sm text-muted-foreground">
                    <span className="truncate">{CATEGORY_LABELS[category]}</span>
                    {category === 'performance' && <LabTag summary={headSummary.data} />}
                  </span>
                  <span className="flex flex-wrap items-baseline gap-2">
                    <span className={cn('text-xl font-semibold tabular-nums', RATING_TEXT[scoreRating(median)])}>{formatScore(median)}</span>
                    <span className={cn('text-xs tabular-nums', flat ? 'text-muted-foreground' : delta !== null && delta > 0 ? 'text-fixed' : 'text-new')}>{text}</span>
                  </span>
                </CardContent>
              </Card>
            )
          })}
        </section>
        <Tabs value={tab} onValueChange={value => setTab(TABS.find(t => t === value) ?? 'new')} className="gap-0">
          <div className="border-b px-4 py-3 md:px-6">
            <TabsList aria-label="Change type">
              {TABS.map(id => (
                <TabsTrigger key={id} value={id} className="px-3">
                  {`${id.charAt(0).toUpperCase()}${id.slice(1)}`}
                  <span className="text-muted-foreground tabular-nums">{formatCount(groups[id].length)}</span>
                </TabsTrigger>
              ))}
            </TabsList>
          </div>
          {TABS.map(id => (
            <TabsContent key={id} value={id}>
              {groups[id].length === 0
                ? <EmptyState title="None" compact />
                : (
                    <Table className="min-w-[560px]">
                      <caption className="sr-only">{`${id} issues`}</caption>
                      <TableBody>
                        {groups[id].map(issue => (
                          <TableRow key={issue.auditId} className="h-12 cursor-pointer" onClick={(event) => {
                            if (!(event.target as HTMLElement).closest('a'))
                              go({ name: 'issue', scanId: id === 'fixed' ? data.base.id : data.head.id, auditId: issue.auditId })
                          }}
                          >
                            <TableCell className="pl-4 whitespace-normal md:pl-6">
                              <span className="flex flex-wrap items-center gap-x-2.5 gap-y-1">
                                <RouteLink className={cn('font-medium underline-offset-4 hover:underline', id === 'fixed' && 'text-muted-foreground')} route={{ name: 'issue', scanId: id === 'fixed' ? data.base.id : data.head.id, auditId: issue.auditId }}>{issue.title}</RouteLink>
                                <CategoryPill category={issue.category} />
                              </span>
                            </TableCell>
                            <TableCell className="w-0 pr-4 text-right tabular-nums md:pr-6">
                              <span className="inline-flex items-center gap-2">
                                <span className="text-muted-foreground">{id === 'new' ? '—' : plural(issue.basePages, 'page')}</span>
                                <ArrowRightIcon className="size-3 text-muted-foreground" aria-hidden="true" />
                                <span className={cn('min-w-20', id === 'fixed' ? 'text-fixed' : 'text-new')}>{id === 'fixed' ? '0' : plural(issue.headPages, 'page')}</span>
                              </span>
                            </TableCell>
                          </TableRow>
                        ))}
                      </TableBody>
                    </Table>
                  )}
            </TabsContent>
          ))}
        </Tabs>
      </>
    )
  }

  return (
    <>
      <TopBar crumbs={crumbs} actions={pickers} />
      {body}
    </>
  )
}
