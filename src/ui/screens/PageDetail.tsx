import { CATEGORIES, METRICS, type Category, type Device, type Finding } from '../../types.ts'
import { useClient, useDocumentTitle, useQuery } from '../hooks.ts'
import { CATEGORY_LABELS, formatBytes, formatCount, formatDuration, formatMs, hostOf, METRIC_LABELS } from '../format.ts'
import { ExternalLinkIcon } from 'lucide-react'
import { buttonVariants } from '@/components/ui/button.tsx'
import { useGo } from '../links.tsx'
import { DeviceToggle, EmptyState, ErrorState, SeverityBadge, Skeleton, StatusBadge } from '../components/controls.tsx'
import { Callout, Hero, Pad, Panel, TopBar, type Crumb } from '../components/layout.tsx'
import { useScope } from '../scope.tsx'
import { LabTag } from '../components/issues.tsx'
import { MetricValue, ScoreRing } from '../components/score.tsx'
import type { PageDetail } from '../shapes.ts'

const SPREAD_LIMIT = 0.1
const BENCHMARK_MIN = 1000

function reliability(page: PageDetail): string[] {
  const p = page.provenance
  if (!p)
    return []
  const notes: string[] = []
  if (p.spread !== null && p.spread > SPREAD_LIMIT)
    notes.push(`Performance spread ${Math.round(p.spread * 100)} points over ${p.samples} samples`)
  if (p.samples === 1)
    notes.push('Measured once')
  if (p.benchmarkIndex !== null && p.benchmarkIndex < BENCHMARK_MIN)
    notes.push(`Benchmark index ${p.benchmarkIndex}`)
  if (p.throttling === 'simulate' && p.concurrency > 2)
    notes.push(`${p.concurrency} audits in parallel`)
  for (const warning of p.warnings) {
    if (!notes.some(n => n.startsWith(warning.slice(0, 24))))
      notes.push(warning)
  }
  return [...new Set(notes)]
}

function Findings({ findings }: { findings: Finding[] }) {
  if (findings.length === 0)
    return <EmptyState title="No failing audits" compact />
  const groups = new Map<Category | 'other', Finding[]>()
  for (const finding of findings) {
    const key = finding.category ?? 'other'
    groups.set(key, [...(groups.get(key) ?? []), finding])
  }
  const order: Array<Category | 'other'> = [...CATEGORIES, 'other']
  return (
    <div className="divide-y">
      {order.filter(key => groups.has(key)).map((key) => {
        const list = [...(groups.get(key) ?? [])].sort((a, b) => (a.severity === b.severity ? (b.savingsMs ?? 0) - (a.savingsMs ?? 0) : a.severity === 'fail' ? -1 : 1))
        return (
          <section key={key} aria-labelledby={`fg-${key}`}>
            <div className="flex items-baseline justify-between gap-3 bg-muted/40 px-4 py-2">
              <h3 id={`fg-${key}`} className="text-sm font-semibold">{key === 'other' ? 'Other' : CATEGORY_LABELS[key]}</h3>
              <span className="text-xs text-muted-foreground tabular-nums">{`${list.length} ${list.length === 1 ? 'finding' : 'findings'}`}</span>
            </div>
            <ul className="divide-y">
              {list.map(finding => (
                <li key={`${finding.auditId}|${finding.itemKey}`} className="grid grid-cols-[auto_minmax(0,1fr)] items-start gap-3 px-4 py-2.5 sm:grid-cols-[auto_minmax(0,1fr)_auto]">
                  <SeverityBadge severity={finding.severity} />
                  <div className="min-w-0">
                    <div className="text-sm">{finding.title}</div>
                    {(finding.itemLabel || finding.itemKey) && <div className="truncate font-mono text-xs text-muted-foreground" title={finding.itemKey}>{finding.itemLabel ?? finding.itemKey}</div>}
                  </div>
                  <div className="col-start-2 text-xs text-muted-foreground tabular-nums sm:col-start-3 sm:text-right">
                    {finding.savingsMs || finding.savingsBytes
                      ? [finding.savingsMs ? formatMs(finding.savingsMs) : null, finding.savingsBytes ? formatBytes(finding.savingsBytes) : null].filter(Boolean).join(' · ')
                      : finding.displayValue ?? ''}
                  </div>
                </li>
              ))}
            </ul>
          </section>
        )
      })}
    </div>
  )
}

export function PageDetailPage({ scanId, url, device }: { scanId: string, url: string, device: Device }) {
  const client = useClient()
  const go = useGo()
  const { scan, summary } = useScope()
  const page = useQuery('pages.get', { scanId, url, device })
  const data = page.data
  const host = scan ? hostOf(scan.origin) : '…'
  useDocumentTitle(data ? `${data.path} · ${device}` : 'Page')
  const crumbs: Crumb[] = scan
    ? [{ label: host, route: { name: 'site', siteId: scan.siteId } }, { label: 'Pages', route: { name: 'pages', scanId } }, { label: data?.path ?? 'Page' }]
    : [{ label: host }, { label: 'Pages' }, { label: data?.path ?? 'Page' }]

  if (page.error)
    return <><TopBar crumbs={crumbs} /><ErrorState error={page.error} onRetry={page.reload} /></>
  if (!data)
    return <><TopBar crumbs={crumbs} /><Pad><Skeleton lines={6} height={28} /></Pad></>

  const notes = reliability(data)
  const report = data.status === 'done' ? client.reportUrl(scanId, device, url) : null
  const p = data.provenance
  const devices = scan?.devices ?? [device]

  return (
    <>
      <TopBar
        crumbs={crumbs}
        status={<StatusBadge status={data.status} />}
        actions={(
          <>
            {devices.length > 1 && <DeviceToggle value={device} devices={devices} onChange={next => go({ name: 'page', scanId, url, device: next }, { replace: true })} />}
            {report && (
              <a className={buttonVariants({ size: 'sm' })} href={report} target="_blank" rel="noreferrer">
                Lighthouse report
                <ExternalLinkIcon data-icon="inline-end" />
              </a>
            )}
          </>
        )}
      />
      <Hero
        title={<span className="font-mono text-xl break-all">{data.path}</span>}
        sub={<a className="break-all underline-offset-4 hover:text-foreground hover:underline" href={data.url} target="_blank" rel="noreferrer">{data.url}</a>}
      />
      <div className="flex flex-col gap-5 px-4 py-6 md:px-6">
        {data.status === 'failed' && <Callout tone="poor" title="Audit failed">{data.error ?? 'Failed'}</Callout>}
        {data.status === 'skipped' && <EmptyState title="Not audited" />}
        {(data.status === 'queued' || data.status === 'running') && <EmptyState title="Waiting for audit" />}
        {data.status === 'done' && (
          <>
            {notes.length > 0 && (
              <Callout tone="average" title="Reliability">
                <ul>{notes.map(n => <li key={n}>{n}</li>)}</ul>
              </Callout>
            )}
            <Panel title="Scores">
              <div className="flex flex-wrap justify-around gap-6">
                {CATEGORIES.map(category => <ScoreRing key={category} score={data.scores[category]} label={CATEGORY_LABELS[category]} size={72} tag={category === 'performance' ? <LabTag summary={summary} /> : undefined} />)}
              </div>
            </Panel>
            <div className="flex flex-wrap gap-5">
              <Panel className="min-w-0 flex-[2_1_420px]" title="Lab metrics" hint={`${device === 'mobile' ? 'Mobile' : 'Desktop'}${p ? ` · ${p.throttling}` : ''}`}>
                <div className="grid grid-cols-[repeat(auto-fill,minmax(150px,1fr))] gap-3">
                  {METRICS.map(metric => (
                    <div key={metric} className="flex flex-col gap-1 rounded-lg border px-3 py-2.5">
                      <span className="text-xs text-muted-foreground">{METRIC_LABELS[metric]}</span>
                      <span className="text-lg font-semibold"><MetricValue metric={metric} value={data.metrics[metric]} device={device} /></span>
                    </div>
                  ))}
                </div>
              </Panel>
              <Panel className="min-w-0 flex-[1_1_280px]" title="Provenance">
                {p
                  ? (
                      <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-5 gap-y-2 text-sm [&_dt]:text-muted-foreground">
                        <dt>Lighthouse</dt>
                        <dd className="tabular-nums">{p.lighthouseVersion}</dd>
                        <dt>Benchmark index</dt>
                        <dd className="tabular-nums">
                          {p.benchmarkIndex === null ? '—' : formatCount(p.benchmarkIndex)}
                          {p.benchmarkIndex !== null && p.benchmarkIndex < BENCHMARK_MIN && <span className="text-score-average">{' · slow host'}</span>}
                        </dd>
                        <dt>Throttling</dt>
                        <dd>{p.throttling}</dd>
                        <dt>Concurrency</dt>
                        <dd className="tabular-nums">{p.concurrency}</dd>
                        <dt>Samples</dt>
                        <dd className="tabular-nums">
                          {p.samples}
                          {p.spread !== null && <span className={p.spread > SPREAD_LIMIT ? 'text-score-average' : 'text-muted-foreground'}>{` · spread ${Math.round(p.spread * 100)} pts`}</span>}
                        </dd>
                        <dt>Duration</dt>
                        <dd className="tabular-nums">{formatDuration(data.durationMs)}</dd>
                        <dt>HTTP status</dt>
                        <dd className="tabular-nums">{data.statusCode ?? '—'}</dd>
                        {data.finalUrl && data.finalUrl !== data.url && (
                          <>
                            <dt>Final URL</dt>
                            <dd className="font-mono text-xs break-all">{data.finalUrl}</dd>
                          </>
                        )}
                      </dl>
                    )
                  : <span className="text-muted-foreground">—</span>}
              </Panel>
            </div>
            <Panel title="Findings" hint={formatCount(data.findings.length)} flush>
              <Findings findings={data.findings} />
            </Panel>
          </>
        )}
      </div>
    </>
  )
}
