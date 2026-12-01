import { useState } from 'react'
import type { Scan } from '../../types.ts'
import { Button, buttonVariants } from '@/components/ui/button.tsx'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table.tsx'
import { EmptyState, ErrorState, ScanPill, Skeleton } from '../components/controls.tsx'
import { PaginationBar } from '../components/DataTable.tsx'
import { Hero, Pad, TopBar } from '../components/layout.tsx'
import { FigureCells, useScanFigures } from '../components/rows.tsx'
import { formatCount, hostOf, plural, shortCommit } from '../format.ts'
import { useClient, useDocumentTitle, useQuery } from '../hooks.ts'
import { RouteLink, useGo } from '../links.tsx'
import { useRestart } from '../restart.ts'

const LIMIT = 25

function ScanRow({ scan, number }: { scan: Scan, number: number }) {
  const go = useGo()
  const figures = useScanFigures(scan)
  const git = scan.branch ? [scan.branch, shortCommit(scan.commit)].filter(Boolean).join(' · ') : null
  return (
    <TableRow className="h-15 cursor-pointer" onClick={(event) => {
      if (!(event.target as HTMLElement).closest('a'))
        go({ name: 'scan', scanId: scan.id })
    }}
    >
      <TableCell className="max-w-80 pl-4 md:pl-6">
        <span className="flex min-w-0 flex-col gap-0.5">
          <span className="truncate">
            <RouteLink route={{ name: 'scan', scanId: scan.id }} className="font-medium outline-none focus-visible:underline">{`#${number}`}</RouteLink>
            {scan.label && <span className="text-muted-foreground">{` · ${scan.label}`}</span>}
          </span>
          <span className="truncate text-xs text-muted-foreground">{[git, scan.devices.join(' + '), `${formatCount(figures.stats?.discovered ?? scan.stats.discovered)} pages`].filter(Boolean).join(' · ')}</span>
        </span>
      </TableCell>
      <TableCell>{figures.status && <ScanPill status={figures.status} />}</TableCell>
      <FigureCells figures={figures} scan={scan} />
    </TableRow>
  )
}

export function SitePage({ siteId }: { siteId: number }) {
  const client = useClient()
  const sites = useQuery('sites.list', {})
  const site = sites.data?.find(s => s.id === siteId)
  const [offset, setOffset] = useState(0)
  const scans = useQuery('scans.list', site ? { origin: site.origin, limit: LIMIT, offset } : null)
  const latest = scans.data?.items[0]
  const { restart, busy, error } = useRestart(offset === 0 ? latest : undefined)
  const host = site ? hostOf(site.origin) : `Site ${siteId}`
  useDocumentTitle(`Scans · ${host}`)
  const crumbs = [{ label: host }, { label: 'Scans' }]

  if (sites.error)
    return <><TopBar crumbs={crumbs} /><ErrorState error={sites.error} onRetry={sites.reload} /></>
  if (!sites.data)
    return <><TopBar crumbs={crumbs} /><Pad><Skeleton lines={5} height={44} /></Pad></>
  if (!site)
    return <><TopBar crumbs={[{ label: 'Home', route: { name: 'home' } }, { label: `Site ${siteId}` }]} /><EmptyState title="Site not found" /></>

  const total = scans.data?.total ?? 0
  return (
    <>
      <TopBar
        crumbs={crumbs}
        actions={(
          <>
            <RouteLink className={buttonVariants({ variant: 'outline', size: 'sm' })} route={{ name: 'compare', siteId, base: null, head: null }}>Compare</RouteLink>
            {client.mode !== 'static' && latest && <Button size="sm" onClick={() => void restart()} disabled={busy}>Rescan</Button>}
          </>
        )}
      />
      {error && <p className="px-4 pt-3 text-sm text-destructive md:px-6" role="alert">{error}</p>}
      <Hero title={plural(total, 'scan')} sub={<a className="underline-offset-4 hover:text-foreground hover:underline" href={site.origin} target="_blank" rel="noreferrer">{site.origin}</a>} />
      {scans.error && <ErrorState error={scans.error} onRetry={scans.reload} />}
      {!scans.data && !scans.error && <Pad><Skeleton lines={5} height={44} /></Pad>}
      {scans.data && scans.data.items.length === 0 && <EmptyState title="No scans" compact />}
      {scans.data && scans.data.items.length > 0 && (
        <>
          <Table className="min-w-[760px]">
            <caption className="sr-only">Scans</caption>
            <TableBody>
              {scans.data.items.map((scan, index) => <ScanRow key={scan.id} scan={scan} number={total - offset - index} />)}
            </TableBody>
          </Table>
          <PaginationBar offset={offset} limit={LIMIT} total={total} onChange={setOffset} />
        </>
      )}
    </>
  )
}
