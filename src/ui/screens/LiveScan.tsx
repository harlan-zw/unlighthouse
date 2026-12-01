import { useEffect, useRef, useState } from 'react'
import { CheckIcon } from 'lucide-react'
import { Button } from '@/components/ui/button.tsx'
import { Card, CardContent } from '@/components/ui/card.tsx'
import { Progress } from '@/components/ui/progress.tsx'
import { cn } from '@/lib/utils.ts'
import { ScanPill, isActive } from '../components/controls.tsx'
import { Panel, TopBar } from '../components/layout.tsx'
import { formatCount, hostOf, pathOf, plural } from '../format.ts'
import { useScanEvents } from '../hooks.ts'
import { RouteLink } from '../links.tsx'
import { useRestart } from '../restart.ts'
import { samplePerTemplate, useScope } from '../scope.tsx'

type FeedKind = 'found' | 'audit' | 'failed' | 'done'

interface FeedEntry {
  id: number
  kind: FeedKind
  text: string
}

interface TemplateState {
  pages: number
  audited: number
}

const FEED_SIZE = 9
const MAX_TEMPLATES = 8
const MAX_DOTS = 5

function clock(ms: number): string {
  const total = Math.max(0, Math.round(ms / 1000))
  return `${Math.floor(total / 60)}m ${String(total % 60).padStart(2, '0')}s`
}

function reducedMotion(): boolean {
  return typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
}

export function LiveScanPage({ onLeave }: { onLeave: () => void }) {
  const { scan, summary, templates, siteScans } = useScope()
  const { restart, busy, error } = useRestart(scan)
  const [tpl, setTpl] = useState<Map<string, TemplateState>>(new Map())
  const [feed, setFeed] = useState<FeedEntry[]>([])
  const [findings, setFindings] = useState(0)
  const [shown, setShown] = useState(0)
  const [merge, setMerge] = useState(0)
  const [now, setNow] = useState(Date.now())
  const urlTemplate = useRef(new Map<string, string>())
  const auditedUrls = useRef(new Set<string>())
  const sequence = useRef(0)
  const findingsRef = useRef(0)
  findingsRef.current = findings

  const done = scan?.status === 'done'
  const target = done && summary?.scan.status === 'done' ? summary.issueCount : null

  const push = (kind: FeedKind, text: string) => setFeed(prev => [{ id: ++sequence.current, kind, text }, ...prev].slice(0, FEED_SIZE))

  useEffect(() => {
    if (templates)
      setTpl(new Map(templates.map(t => [t.template, { pages: t.pages, audited: t.audited }])))
  }, [templates])

  useEffect(() => {
    if (summary)
      setFindings(summary.findingCount)
  }, [summary])

  useScanEvents(scan?.id ?? null, (event) => {
    if (event.type === 'page:discovered') {
      if (urlTemplate.current.has(event.url))
        return
      urlTemplate.current.set(event.url, event.template)
      setTpl((prev) => {
        const next = new Map(prev)
        const current = next.get(event.template) ?? { pages: 0, audited: 0 }
        next.set(event.template, { ...current, pages: current.pages + 1 })
        return next
      })
      push('found', pathOf(event.url))
    }
    else if (event.type === 'page:status' && event.status === 'done') {
      setFindings(n => n + (event.findings ?? 0))
      const template = urlTemplate.current.get(event.url)
      if (template && !auditedUrls.current.has(event.url)) {
        auditedUrls.current.add(event.url)
        setTpl((prev) => {
          const current = prev.get(template)
          return current ? new Map(prev).set(template, { ...current, audited: current.audited + 1 }) : prev
        })
      }
      push('audit', `${pathOf(event.url)} · ${event.device}`)
    }
    else if (event.type === 'page:status' && event.status === 'failed') {
      push('failed', `${pathOf(event.url)} · ${event.device}`)
    }
  })

  useEffect(() => {
    if (target === null)
      setShown(findings)
  }, [target, findings])

  useEffect(() => {
    if (target === null)
      return
    const from = findingsRef.current
    if (reducedMotion()) {
      setShown(target)
      setMerge(1)
      push('done', `${plural(target, 'issue')} from ${plural(from, 'finding')}`)
      return
    }
    const start = performance.now()
    let frame = 0
    const tick = (time: number) => {
      const p = Math.min(1, (time - start) / 1200)
      const eased = 1 - (1 - p) ** 3
      setShown(Math.round(from + (target - from) * eased))
      setMerge(eased)
      if (p < 1)
        frame = requestAnimationFrame(tick)
    }
    frame = requestAnimationFrame(tick)
    push('done', `${plural(target, 'issue')} from ${plural(from, 'finding')}`)
    return () => cancelAnimationFrame(frame)
  }, [target])

  useEffect(() => {
    if (!done || merge < 1)
      return
    const timer = setTimeout(onLeave, 1500)
    return () => clearTimeout(timer)
  }, [done, merge, onLeave])

  const active = scan ? isActive(scan.status) : false
  useEffect(() => {
    if (!active)
      return
    const timer = setInterval(() => setNow(Date.now()), 1000)
    return () => clearInterval(timer)
  }, [active])

  if (!scan)
    return null

  const host = hostOf(scan.origin)
  const number = siteScans.numberOf(scan.id)
  const { stats } = scan
  const finished = stats.done + stats.failed
  const total = finished + stats.queued
  const auditing = scan.status === 'auditing'
  const discovered = scan.status !== 'queued' && scan.status !== 'discovering'
  const options = scan.options as { concurrency?: unknown } | null
  const workers = typeof options?.concurrency === 'number' ? options.concurrency : null
  const sample = samplePerTemplate(scan)
  const rows = [...tpl].sort((a, b) => b[1].pages - a[1].pages || (a[0] < b[0] ? -1 : 1))
  const visible = rows.slice(0, MAX_TEMPLATES)
  const rest = rows.slice(MAX_TEMPLATES)
  const biggest = rows[0]?.[1].pages ?? 1
  const steps = [
    { name: 'Discover', progress: discovered || done ? 1 : 0, running: scan.status === 'discovering', complete: discovered },
    { name: 'Audit', progress: auditing ? (total > 0 ? finished / total : 0) : discovered && scan.status !== 'failed' && scan.status !== 'cancelled' ? 1 : 0, running: auditing, complete: done },
    { name: 'Merge', progress: done ? merge : 0, running: done && merge < 1, complete: done && merge >= 1 },
  ]
  const elapsed = scan.startedAt ? (scan.finishedAt ?? now) - scan.startedAt : 0

  const counters = [
    { label: 'pages', value: stats.discovered },
    { label: 'templates', value: tpl.size },
    { label: `audits of ${formatCount(stats.done + stats.queued)}`, value: stats.done },
    { label: target !== null ? 'issues' : 'findings', value: shown, final: target !== null },
  ]
  const feedTone: Record<FeedKind, string> = { found: 'text-muted-foreground', audit: 'text-foreground', failed: 'text-score-poor', done: 'text-fixed' }

  return (
    <>
      <TopBar
        crumbs={[{ label: host, route: { name: 'site', siteId: scan.siteId } }, { label: 'Scans', route: { name: 'site', siteId: scan.siteId } }, { label: number ? `#${number}` : scan.id }]}
        status={<ScanPill status={scan.status} />}
        actions={(
          <>
            <span className="font-mono text-xs text-muted-foreground">{[scan.devices.join(' + '), workers ? `${workers} workers` : null].filter(Boolean).join(' · ')}</span>
            <Button size="sm" onClick={() => void restart()} disabled={busy}>{active ? 'Restart' : 'Scan again'}</Button>
          </>
        )}
      />
      {error && <p className="px-4 pt-3 text-sm text-destructive md:px-6" role="alert">{error}</p>}
      <div className="grid grid-cols-1 gap-4 border-b px-4 py-5 sm:grid-cols-3 md:px-6">
        {steps.map(step => (
          <div key={step.name} className={cn('flex flex-col gap-2.5', step.progress > 0 || step.running ? 'text-foreground' : 'text-muted-foreground')}>
            <span className="flex items-center gap-2 text-sm font-medium">
              <span className={cn('inline-flex size-4.5 shrink-0 items-center justify-center rounded-full border', step.complete ? 'border-primary bg-primary text-primary-foreground' : step.running ? 'border-foreground' : 'border-muted-foreground/40')} aria-hidden="true">
                {step.complete && <CheckIcon className="size-3" />}
              </span>
              {step.name}
            </span>
            <Progress
              value={step.running && step.name === 'Discover' ? null : Math.round(step.progress * 100)}
              aria-label={step.name}
              className={cn('[&_[data-slot=progress-track]]:h-1', step.running && step.name === 'Discover' && '[&_[data-slot=progress-indicator]]:w-1/3 [&_[data-slot=progress-indicator]]:animate-pulse')}
            />
          </div>
        ))}
      </div>
      <section className="grid grid-cols-2 gap-3 border-b px-4 py-4 md:px-6 lg:grid-cols-4" aria-label="Counters" aria-live="polite">
        {counters.map(counter => (
          <Card key={counter.label} size="sm" className={cn(counter.final && 'bg-muted ring-foreground/30')}>
            <CardContent className="flex flex-col gap-1">
              <span className="text-3xl font-semibold tracking-tight tabular-nums">{formatCount(counter.value)}</span>
              <span className="text-sm text-muted-foreground">{counter.label}</span>
            </CardContent>
          </Card>
        ))}
      </section>
      <div className="flex flex-wrap items-start gap-5 px-4 py-6 md:px-6">
        <Panel className="min-w-0 flex-[3_1_420px]" title="Templates" actions={<span className="text-xs text-muted-foreground">{sample > 0 ? `${sample} sampled each` : 'all audited'}</span>} flush>
          <div className="divide-y" aria-label="Templates">
            {visible.map(([pattern, state]) => {
              const dots = Math.max(1, Math.min(MAX_DOTS, state.pages))
              const filled = Math.min(dots, state.audited)
              return (
                <div key={pattern} className="grid min-h-11 grid-cols-[minmax(0,1fr)_56px_auto] items-center gap-3.5 px-4 text-xs sm:grid-cols-[minmax(0,1fr)_90px_56px_90px]">
                  <span className="truncate font-mono" title={pattern}>{pattern}</span>
                  <Progress value={Math.round((state.pages / biggest) * 100)} aria-label={`${pattern} pages`} className="max-sm:hidden [&_[data-slot=progress-track]]:h-1 [&_[data-slot=progress-indicator]]:bg-muted-foreground" />
                  <span className="text-right text-muted-foreground tabular-nums">{formatCount(state.pages)}</span>
                  <span className="flex justify-end gap-1.5" role="img" aria-label={`${filled} of ${dots} sampled pages audited`}>
                    {Array.from({ length: dots }, (_, i) => <span key={i} className={cn('size-2.5 rounded-[3px]', i < filled ? 'bg-foreground' : 'bg-muted-foreground/25')} />)}
                  </span>
                </div>
              )
            })}
            {rest.length > 0 && (
              <div className="grid min-h-11 grid-cols-[minmax(0,1fr)_56px_auto] items-center gap-3.5 px-4 text-xs sm:grid-cols-[minmax(0,1fr)_90px_56px_90px]">
                <span className="text-muted-foreground">{`${formatCount(rest.length)} more templates`}</span>
                <span className="max-sm:hidden" />
                <span className="text-right text-muted-foreground tabular-nums">{formatCount(rest.reduce((sum, [, state]) => sum + state.pages, 0))}</span>
                <span />
              </div>
            )}
          </div>
        </Panel>
        <Panel className="min-w-0 flex-[2_1_300px]" title="Activity" actions={<span className="text-xs text-muted-foreground tabular-nums">{clock(elapsed)}</span>} flush>
          <ol className="flex min-h-57 flex-col gap-0.5 px-4 py-2.5 font-mono text-xs leading-7">
            {feed.map((entry, i) => (
              <li key={entry.id} className="flex gap-2.5 overflow-hidden whitespace-nowrap" style={{ opacity: Math.max(0.35, 1 - i * 0.08) }}>
                <span className={cn('w-14 shrink-0', feedTone[entry.kind])}>{entry.kind}</span>
                <span className="truncate text-muted-foreground">{entry.text}</span>
              </li>
            ))}
          </ol>
        </Panel>
        {(scan.status === 'failed' || scan.status === 'cancelled') && scan.error && <p className="basis-full font-mono text-sm break-words text-score-poor" role="alert">{scan.error}</p>}
        {target !== null && summary && merge >= 1 && (
          <Panel
            className="basis-full ring-foreground/30"
            title="Top issues"
            actions={<RouteLink className="text-sm underline-offset-4 hover:underline" route={{ name: 'scan', scanId: scan.id }} onClick={onLeave}>{`All ${formatCount(summary.issueCount)} issues`}</RouteLink>}
            flush
          >
            <div className="divide-y">
              {summary.topIssues.slice(0, 4).map(issue => (
                <RouteLink key={issue.auditId} className="grid min-h-11 grid-cols-[minmax(0,1fr)_auto] items-center gap-4 px-4 text-sm hover:bg-muted/40" route={{ name: 'issue', scanId: scan.id, auditId: issue.auditId }}>
                  <span className="font-medium">{issue.title}</span>
                  <span className="text-muted-foreground tabular-nums">{plural(issue.pages, 'page')}</span>
                </RouteLink>
              ))}
            </div>
          </Panel>
        )}
      </div>
    </>
  )
}
