import { CheckIcon, CircleAlertIcon, InfoIcon, MonitorIcon, MoonIcon, SunIcon } from 'lucide-react'
import { Fragment, useEffect, useRef, useState, type ComponentProps, type ReactNode } from 'react'
import { Breadcrumb, BreadcrumbItem, BreadcrumbLink, BreadcrumbList, BreadcrumbPage, BreadcrumbSeparator } from '@/components/ui/breadcrumb.tsx'
import { Button } from '@/components/ui/button.tsx'
import { Card, CardAction, CardContent, CardHeader, CardTitle } from '@/components/ui/card.tsx'
import { Separator } from '@/components/ui/separator.tsx'
import { SidebarTrigger } from '@/components/ui/sidebar.tsx'
import { cn } from '@/lib/utils.ts'
import { useClient } from '../hooks.ts'
import { RouteLink, type Route } from '../links.tsx'
import { useTheme, type ThemePreference } from '../theme.ts'
import type { Tone } from './controls.tsx'

export interface Crumb {
  label: string
  route?: Route
}

const THEME_ORDER: ThemePreference[] = ['dark', 'light', 'system']

function ThemeToggle() {
  const [theme, setTheme] = useTheme()
  const next = THEME_ORDER[(THEME_ORDER.indexOf(theme) + 1) % THEME_ORDER.length] ?? 'dark'
  const label = `Theme: ${theme}. Switch to ${next}.`
  return (
    <Button variant="ghost" size="icon-sm" onClick={() => setTheme(next)} aria-label={label} title={label}>
      {theme === 'light' && <SunIcon />}
      {theme === 'dark' && <MoonIcon />}
      {theme === 'system' && <MonitorIcon />}
    </Button>
  )
}

export function TopBar({ crumbs, status, actions }: { crumbs: Crumb[], status?: ReactNode, actions?: ReactNode }) {
  const client = useClient()
  return (
    <header className="sticky top-0 z-20 flex min-h-14 flex-wrap items-center gap-x-3 gap-y-2 border-b bg-background/95 px-4 py-2 backdrop-blur supports-backdrop-filter:bg-background/80 md:px-6">
      <div className="flex min-w-0 flex-1 items-center gap-2">
        <SidebarTrigger className="-ml-1.5" />
        <Separator orientation="vertical" className="mr-1 data-vertical:h-4 data-vertical:self-center" />
        <Breadcrumb className="min-w-0">
          <BreadcrumbList className="flex-nowrap">
            {crumbs.map((crumb, i) => {
              const last = i === crumbs.length - 1
              return (
                <Fragment key={`${crumb.label}-${i}`}>
                  {i > 0 && <BreadcrumbSeparator />}
                  <BreadcrumbItem className={cn('min-w-0', !last && i > 0 && 'max-sm:hidden')}>
                    {crumb.route && !last
                      ? <BreadcrumbLink className="truncate" render={<RouteLink route={crumb.route} />}>{crumb.label}</BreadcrumbLink>
                      : <BreadcrumbPage className={cn('truncate', last && 'font-medium')}>{crumb.label}</BreadcrumbPage>}
                  </BreadcrumbItem>
                </Fragment>
              )
            })}
          </BreadcrumbList>
        </Breadcrumb>
        {status && <span className="shrink-0">{status}</span>}
      </div>
      <div className="flex flex-wrap items-center gap-2 max-sm:w-full">
        {actions}
        <span className="flex items-center gap-1 sm:ml-1 max-sm:ml-auto">
          {client.mode !== 'live' && (
            <span className="rounded-full border border-dashed px-2 py-px text-[11px] tracking-wider text-muted-foreground uppercase" title={client.mode === 'mock' ? 'Generated demo data' : 'Static snapshot'}>{client.mode}</span>
          )}
          <ThemeToggle />
        </span>
      </div>
    </header>
  )
}

export function Hero({ title, sub, aside }: { title: ReactNode, sub?: ReactNode, aside?: ReactNode }) {
  return (
    <section className="flex flex-wrap items-end justify-between gap-4 border-b px-4 pt-7 pb-6 md:px-6">
      <div className="flex min-w-0 flex-col gap-1.5">
        <h1 className="text-2xl font-semibold tracking-tight break-words">{title}</h1>
        {sub && <span className="text-sm text-muted-foreground">{sub}</span>}
      </div>
      {aside}
    </section>
  )
}

export function CopyButton({ text, children, variant = 'outline', size = 'sm', className }: { text: string, children: ReactNode, variant?: ComponentProps<typeof Button>['variant'], size?: ComponentProps<typeof Button>['size'], className?: string }) {
  const [copied, setCopied] = useState(false)
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null)
  useEffect(() => () => {
    if (timer.current)
      clearTimeout(timer.current)
  }, [])
  const copy = async () => {
    try {
      await navigator.clipboard.writeText(text)
    }
    catch {
      return
    }
    setCopied(true)
    if (timer.current)
      clearTimeout(timer.current)
    timer.current = setTimeout(() => setCopied(false), 1500)
  }
  return (
    <Button variant={variant} size={size} className={className} onClick={() => void copy()} aria-live="polite">
      {copied ? <><CheckIcon data-icon="inline-start" />Copied</> : children}
    </Button>
  )
}

export function Panel({ title, hint, actions, children, flush, className }: { title?: ReactNode, hint?: ReactNode, actions?: ReactNode, children: ReactNode, flush?: boolean, className?: string }) {
  return (
    <Card size="sm" className={cn('gap-0 py-0', className)}>
      {(title || actions) && (
        <CardHeader className="min-h-11 items-center border-b py-2.5 [.border-b]:pb-2.5">
          <CardTitle className="flex items-baseline gap-2 text-sm font-semibold">
            {title}
            {hint && <span className="text-xs font-normal text-muted-foreground">{hint}</span>}
          </CardTitle>
          {actions && <CardAction className="self-center">{actions}</CardAction>}
        </CardHeader>
      )}
      <CardContent className={cn(flush ? 'px-0' : 'py-4')}>{children}</CardContent>
    </Card>
  )
}

export function Callout({ tone = 'info', title, children }: { tone?: Tone, title?: ReactNode, children: ReactNode }) {
  const color = tone === 'poor' ? 'border-score-poor/40 text-score-poor' : tone === 'average' ? 'border-score-average/40 text-score-average' : 'border-border text-foreground'
  return (
    <div className={cn('flex gap-3 rounded-lg border px-4 py-3 text-sm', color)} role={tone === 'poor' ? 'alert' : 'note'}>
      {tone === 'info' ? <InfoIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" /> : <CircleAlertIcon className="mt-0.5 size-4 shrink-0" aria-hidden="true" />}
      <div className="min-w-0 text-foreground [&_ul]:list-disc [&_ul]:pl-4">
        {title && <div className="mb-1 font-medium">{title}</div>}
        {children}
      </div>
    </div>
  )
}

export function Pad({ children, className }: { children: ReactNode, className?: string }) {
  return <div className={cn('px-4 py-6 md:px-6', className)}>{children}</div>
}
