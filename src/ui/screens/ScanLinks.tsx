import type { BrokenLink } from '../../contracts.ts'
import type { Scan } from '../../types.ts'
import { useDocumentTitle, useQuery } from '../hooks.ts'
import { hostOf, pathOf, plural } from '../format.ts'
import { EmptyState, ErrorState, ScanPill, Skeleton, StatusPill } from '../components/controls.tsx'
import { DataTable, type Column } from '../components/DataTable.tsx'
import { Hero, Pad, TopBar } from '../components/layout.tsx'
import { useScope } from '../scope.tsx'

function statusText(status: number): string {
  if (status === 404)
    return 'Not found'
  if (status === 410)
    return 'Gone'
  if (status >= 500)
    return 'Server error'
  if (status === 0)
    return 'Unreachable'
  return 'Error'
}

function LinksTable({ scan, refresh }: { scan: Scan, refresh: number }) {
  const links = useQuery('scans.brokenLinks', { scanId: scan.id }, refresh)
  const columns: Column<BrokenLink>[] = [
    {
      key: 'status',
      header: 'Status',
      sortValue: link => link.status,
      render: link => <StatusPill tone={link.status >= 500 || link.status === 0 ? 'poor' : 'average'} title={statusText(link.status)}>{link.status === 0 ? 'ERR' : String(link.status)}</StatusPill>,
    },
    {
      key: 'url',
      header: 'Broken URL',
      className: 'max-w-96',
      sortValue: link => link.url,
      render: link => <a className="block truncate font-mono text-xs underline-offset-4 hover:underline" href={link.url} target="_blank" rel="noreferrer" title={link.url}>{pathOf(link.url)}</a>,
    },
    {
      key: 'from',
      header: 'Linked from',
      className: 'max-w-96',
      sortValue: link => link.from,
      render: link => <a className="block truncate font-mono text-xs text-muted-foreground underline-offset-4 hover:text-foreground hover:underline" href={link.from} target="_blank" rel="noreferrer" title={link.from}>{pathOf(link.from)}</a>,
    },
    { key: 'reason', header: 'Reason', hideBelow: 'sm', render: link => <span className="text-muted-foreground">{statusText(link.status)}</span> },
  ]
  if (links.error)
    return <ErrorState error={links.error} onRetry={links.reload} />
  return (
    <DataTable
      caption="Broken links"
      columns={columns}
      rows={links.data}
      rowKey={link => `${link.url}|${link.from}`}
      loading={links.loading}
      defaultSort={{ key: 'status', order: 'asc' }}
      empty={<EmptyState title="No broken links" compact />}
    />
  )
}

export function LinksPage() {
  const { scan, summary, refresh, error } = useScope()
  const host = scan ? hostOf(scan.origin) : '…'
  useDocumentTitle(host === '…' ? 'Links' : `Links · ${host}`)
  if (error && !scan)
    return <><TopBar crumbs={[{ label: 'Links' }]} /><ErrorState error={error} /></>
  if (!scan)
    return <><TopBar crumbs={[{ label: host }, { label: 'Links' }]} /><Pad><Skeleton lines={6} height={36} /></Pad></>
  return (
    <>
      <TopBar crumbs={[{ label: host, route: { name: 'site', siteId: scan.siteId } }, { label: 'Links' }]} status={<ScanPill status={scan.status} />} />
      <Hero title={summary ? plural(summary.brokenLinks, 'broken link') : 'Links'} />
      <LinksTable scan={scan} refresh={refresh} />
    </>
  )
}
