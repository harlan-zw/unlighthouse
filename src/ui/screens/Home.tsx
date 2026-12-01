import { useState, type FormEvent } from 'react'
import { DEVICES } from '../../types.ts'
import { ApiError } from '../api.ts'
import { Button } from '@/components/ui/button.tsx'
import { Input } from '@/components/ui/input.tsx'
import { Table, TableBody, TableCell, TableRow } from '@/components/ui/table.tsx'
import { Toggle } from '@/components/ui/toggle.tsx'
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip.tsx'
import { EmptyState, ErrorState, Skeleton } from '../components/controls.tsx'
import { Pad, TopBar } from '../components/layout.tsx'
import { FigureCells, useScanFigures } from '../components/rows.tsx'
import { SiteTile } from '../components/sidebar.tsx'
import { formatCount, hostOf } from '../format.ts'
import { useClient, useDocumentTitle, useQuery } from '../hooks.ts'
import { RouteLink, useGo, type Route } from '../links.tsx'
import type { SiteListItem } from '../shapes.ts'

type OptionKey = 'mobile' | 'desktop' | 'sample' | 'auth'

function parseSite(input: string): string | null {
  const text = input.trim()
  if (text === '' || /\s/.test(text))
    return null
  try {
    const url = new URL(/^[a-z][a-z\d+.-]*:\/\//i.test(text) ? text : `https://${text}`)
    const named = url.hostname.includes('.') || url.hostname === 'localhost' || url.hostname.includes(':')
    return (url.protocol === 'https:' || url.protocol === 'http:') && named ? url.href : null
  }
  catch {
    return null
  }
}

function startMessage(err: unknown): string {
  if (err instanceof ApiError && err.code === 'INVALID_INPUT')
    return 'Enter a valid site URL'
  if (err instanceof ApiError && err.code === 'UNAUTHORIZED')
    return 'Not authorised to start scans'
  return 'Could not start the scan. Try again.'
}

function ScanForm() {
  const client = useClient()
  const go = useGo()
  const defaults = useQuery('config.defaults', {}).data
  const [url, setUrl] = useState('')
  const [picked, setPicked] = useState<Partial<Record<OptionKey, boolean>>>({})
  const [error, setError] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const perTemplate = defaults?.sampling.perTemplate ?? 5
  const authConfigured = defaults?.authConfigured ?? false
  const on: Record<OptionKey, boolean> = {
    mobile: picked.mobile ?? (defaults ? defaults.devices.includes('mobile') : true),
    desktop: picked.desktop ?? (defaults ? defaults.devices.includes('desktop') : true),
    sample: picked.sample ?? true,
    auth: authConfigured && (picked.auth ?? true),
  }
  const options: Array<{ key: OptionKey, label: string }> = [
    { key: 'mobile', label: 'Mobile' },
    { key: 'desktop', label: 'Desktop' },
    { key: 'sample', label: `${perTemplate} pages per template` },
    { key: 'auth', label: 'Requires login' },
  ]
  const devices = DEVICES.filter(device => on[device])
  const site = parseSite(url)

  const submit = async (event: FormEvent) => {
    event.preventDefault()
    setError(null)
    if (!site)
      return
    setBusy(true)
    try {
      const scan = await client.call('scans.start', { site, devices, ...(on.sample ? {} : { sampling: { perTemplate: 0 } }), ...(authConfigured && !on.auth ? { auth: false } : {}) })
      go({ name: 'scan', scanId: scan.id })
    }
    catch (err) {
      setError(startMessage(err))
    }
    finally {
      setBusy(false)
    }
  }

  return (
    <section className="border-b px-4 pt-14 pb-10 md:px-6" aria-labelledby="new-h">
      <div className="mx-auto flex max-w-3xl flex-col gap-4">
        <h1 id="new-h" className="text-2xl font-semibold tracking-tight">Scan a whole site</h1>
        <form className="flex flex-wrap gap-2" onSubmit={event => void submit(event)} noValidate>
          <label htmlFor="url" className="sr-only">Site URL</label>
          <Input
            id="url"
            className="h-11 min-w-0 flex-[1_1_320px] font-mono text-[15px] md:text-[15px]"
            type="url"
            inputMode="url"
            placeholder="https://your-site.com"
            value={url}
            onChange={(event) => {
              setUrl(event.target.value)
              setError(null)
            }}
            aria-invalid={error || (url.trim() !== '' && !site) ? true : undefined}
            aria-describedby={error ? 'scan-error' : undefined}
            autoComplete="url"
            spellCheck={false}
          />
          <Button type="submit" size="lg" className="h-11 px-6" disabled={busy || !site || devices.length === 0}>Scan</Button>
        </form>
        <div className="flex flex-wrap gap-1.5">
          {options.map(({ key, label }) => {
            const disabled = key === 'auth' && !authConfigured
            const toggle = (
              <Toggle
                key={key}
                variant="outline"
                size="sm"
                pressed={on[key]}
                disabled={disabled}
                onPressedChange={() => setPicked(prev => ({ ...prev, [key]: !on[key] }))}
                className="border-dashed font-normal text-muted-foreground aria-pressed:border-solid aria-pressed:border-foreground/40 aria-pressed:text-foreground"
              >
                {label}
              </Toggle>
            )
            if (!disabled)
              return toggle
            return (
              <Tooltip key={key}>
                <TooltipTrigger render={<span tabIndex={0} className="inline-flex" />}>{toggle}</TooltipTrigger>
                <TooltipContent>Set auth in the config file</TooltipContent>
              </Tooltip>
            )
          })}
        </div>
        {error && <p id="scan-error" className="text-sm text-destructive" role="alert">{error}</p>}
      </div>
    </section>
  )
}

function SiteRow({ site }: { site: SiteListItem }) {
  const go = useGo()
  const host = hostOf(site.origin)
  const last = site.lastScan
  const figures = useScanFigures(last)
  const templates = useQuery('scans.templates', last ? { scanId: last.id } : null)
  const route: Route = last ? { name: 'scan', scanId: last.id } : { name: 'site', siteId: site.id }
  const meta = [
    figures.stats ? `${formatCount(figures.stats.discovered)} pages` : null,
    templates.data ? `${formatCount(templates.data.length)} templates` : null,
  ].filter(Boolean).join(' · ')
  return (
    <TableRow className="h-15 cursor-pointer" onClick={(event) => {
      if (!(event.target as HTMLElement).closest('a'))
        go(route)
    }}
    >
      <TableCell className="pl-4 md:pl-6">
        <span className="flex min-w-0 items-center gap-3">
          <SiteTile host={host} size={28} />
          <span className="flex min-w-0 flex-col gap-0.5">
            <RouteLink route={route} className="truncate font-medium outline-none focus-visible:underline">{host}</RouteLink>
            <span className="text-xs text-muted-foreground">{meta}</span>
          </span>
        </span>
      </TableCell>
      <FigureCells figures={figures} scan={last} />
    </TableRow>
  )
}

export function HomePage() {
  const client = useClient()
  const sites = useQuery('sites.list', {})
  useDocumentTitle('Home')
  return (
    <>
      <TopBar crumbs={[{ label: 'Home' }]} />
      {client.mode !== 'static' && <ScanForm />}
      <section aria-labelledby="sites-h">
        <div className="flex items-baseline gap-2 px-4 pt-6 pb-2 md:px-6">
          <h2 id="sites-h" className="text-sm font-semibold">Sites</h2>
          <span className="text-sm text-muted-foreground tabular-nums">{sites.data?.length ?? ''}</span>
        </div>
        {sites.error && <ErrorState error={sites.error} onRetry={sites.reload} />}
        {!sites.data && !sites.error && <Pad><Skeleton lines={4} height={44} /></Pad>}
        {sites.data && sites.data.length === 0 && <EmptyState title="No sites yet" compact />}
        {sites.data && sites.data.length > 0 && (
          <Table className="min-w-[680px]">
            <caption className="sr-only">Sites</caption>
            <TableBody className="[&_tr:last-child]:border-b">
              {sites.data.map(site => <SiteRow key={site.id} site={site} />)}
            </TableBody>
          </Table>
        )}
      </section>
    </>
  )
}
