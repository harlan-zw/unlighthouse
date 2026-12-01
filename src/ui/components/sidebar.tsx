import { useRouterState } from '@tanstack/react-router'
import { ChevronsUpDownIcon, CircleAlertIcon, FileTextIcon, GitCompareArrowsIcon, HistoryIcon, HouseIcon, LayoutTemplateIcon, LinkIcon, type LucideIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import type { Site } from '../../types.ts'
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from '@/components/ui/dropdown-menu.tsx'
import {
  Sidebar,
  SidebarContent,
  SidebarFooter,
  SidebarGroup,
  SidebarGroupContent,
  SidebarGroupLabel,
  SidebarHeader,
  SidebarInset,
  SidebarMenu,
  SidebarMenuBadge,
  SidebarMenuButton,
  SidebarMenuItem,
  SidebarRail,
} from '@/components/ui/sidebar.tsx'
import { cn } from '@/lib/utils.ts'
import { formatCount, formatWhen, hostOf, shortCommit, siteTint } from '../format.ts'
import { useClient, useQuery } from '../hooks.ts'
import { RouteLink, type Route } from '../links.tsx'
import type { ScanScopeValue } from '../scope.tsx'
import { isActive } from './controls.tsx'
import { CopyButton } from './layout.tsx'

export type NavKey = 'home' | 'issues' | 'pages' | 'templates' | 'links' | 'scans' | 'compare'

const ROUTE_NAV: Record<string, NavKey> = {
  '/': 'home',
  '/sites/$siteId': 'scans',
  '/compare': 'compare',
  '/scans/$scanId/templates': 'templates',
  '/scans/$scanId/pages': 'pages',
  '/scans/$scanId/page': 'pages',
  '/scans/$scanId/links': 'links',
}

function useActiveNav(): NavKey {
  const routeId = useRouterState({ select: state => state.matches[state.matches.length - 1]?.routeId })
  return (routeId && ROUTE_NAV[routeId]) || 'issues'
}

export function SiteTile({ host, size = 18 }: { host: string, size?: number }) {
  return (
    <span
      className="inline-flex shrink-0 items-center justify-center rounded-[5px] font-semibold text-[#0e0f12]"
      style={{ background: siteTint(host), width: size, height: size, fontSize: size > 20 ? 13 : 11 }}
      aria-hidden="true"
    >
      {host.charAt(0).toUpperCase()}
    </span>
  )
}

function Brand() {
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <SidebarMenuButton size="lg" render={<RouteLink route={{ name: 'home' }} aria-label="Unlighthouse home" />}>
          <svg className="size-5 shrink-0" viewBox="0 0 20 20" aria-hidden="true">
            <rect width="20" height="20" rx="5" fill="var(--foreground)" />
            <path d="M10 4.5c1.9 2.2 3 3.9 3 5.6a3 3 0 0 1-6 0c0-1.7 1.1-3.4 3-5.6Z" fill="var(--background)" />
            <path d="M7.5 15.5h5" stroke="var(--background)" strokeWidth="1.4" strokeLinecap="round" />
          </svg>
          <span className="truncate text-sm font-semibold tracking-tight">Unlighthouse</span>
        </SidebarMenuButton>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

const LOOPBACK = new Set(['127.0.0.1', 'localhost', '::1', '[::1]'])

function AgentBox() {
  const client = useClient()
  const remote = client.mode !== 'static' && !LOOPBACK.has(location.hostname)
  const command = remote
    ? `claude mcp add --transport http unlighthouse ${location.origin}/mcp --header "Authorization: Bearer <token>"`
    : 'unlighthouse mcp'
  return (
    <div className="flex flex-col gap-2 rounded-lg border bg-background/40 p-2.5 group-data-[collapsible=icon]:hidden">
      <span className="text-xs font-medium text-sidebar-foreground/70">Agent access</span>
      <CopyButton text={command} variant="ghost" size="sm" className="h-auto w-full min-w-0 justify-start rounded-md bg-muted/60 px-2 py-1.5 font-mono text-xs font-normal">
        <code className="truncate" title={command}>{command}</code>
      </CopyButton>
    </div>
  )
}

function NavItem({ route, active, count, dot, icon: Icon, children }: { route: Route, active: boolean, count?: number | null | undefined, dot?: boolean, icon: LucideIcon, children: string }) {
  return (
    <SidebarMenuItem>
      <SidebarMenuButton isActive={active} tooltip={children} render={<RouteLink route={route} aria-current={active ? 'page' : undefined} />}>
        <Icon />
        <span>{children}</span>
        {dot && <span className={cn('ml-auto size-1.5 shrink-0 animate-pulse rounded-full bg-score-good', count !== undefined && count !== null && 'mr-7')} role="img" aria-label="Scan running" />}
      </SidebarMenuButton>
      {count !== undefined && count !== null && <SidebarMenuBadge className="tabular-nums">{formatCount(count)}</SidebarMenuBadge>}
    </SidebarMenuItem>
  )
}

function Shell({ header, children }: { header?: ReactNode, children: ReactNode }) {
  return (
    <Sidebar collapsible="icon" aria-label="Main">
      <SidebarHeader>
        <Brand />
        {header}
      </SidebarHeader>
      <SidebarContent>{children}</SidebarContent>
      <SidebarFooter>
        <AgentBox />
      </SidebarFooter>
      <SidebarRail />
    </Sidebar>
  )
}

export function HomeSidebar() {
  const active = useActiveNav()
  const sites = useQuery('sites.list', {})
  const list = sites.data ?? []
  const running = list.find(site => site.lastScan && isActive(site.lastScan.status))
  const first = running ?? list[0]
  const scans: Route | null = running?.lastScan ? { name: 'scan', scanId: running.lastScan.id } : first ? { name: 'site', siteId: first.id } : null
  return (
    <Shell>
      <SidebarGroup>
        <SidebarGroupContent>
          <SidebarMenu>
            <NavItem route={{ name: 'home' }} active={active === 'home'} icon={HouseIcon}>Home</NavItem>
            {scans && <NavItem route={scans} active={active === 'scans'} dot={Boolean(running)} icon={HistoryIcon}>Scans</NavItem>}
          </SidebarMenu>
        </SidebarGroupContent>
      </SidebarGroup>
      {list.length > 0 && (
        <SidebarGroup>
          <SidebarGroupLabel>Sites</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              {list.map((site) => {
                const host = hostOf(site.origin)
                return (
                  <SidebarMenuItem key={site.id}>
                    <SidebarMenuButton tooltip={host} render={<RouteLink route={site.lastScan ? { name: 'scan', scanId: site.lastScan.id } : { name: 'site', siteId: site.id }} />}>
                      <SiteTile host={host} size={16} />
                      <span className="truncate">{host}</span>
                    </SidebarMenuButton>
                  </SidebarMenuItem>
                )
              })}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
    </Shell>
  )
}

function Switcher({ scope, origin }: { scope: ScanScopeValue, origin: string | null }) {
  const { siteScans } = scope
  const scan = scope.scan ?? siteScans.items?.find(item => item.id === scope.scanId) ?? siteScans.items?.[0]
  const number = scan ? siteScans.numberOf(scan.id) : null
  const state = scan ? (isActive(scan.status) ? 'running' : formatWhen(scan.createdAt)) : '…'
  const host = origin ? hostOf(origin) : '…'
  return (
    <SidebarMenu>
      <SidebarMenuItem>
        <DropdownMenu>
          <DropdownMenuTrigger render={<SidebarMenuButton size="lg" tooltip={host} className="border bg-background/40 data-popup-open:bg-sidebar-accent" />}>
            <SiteTile host={host} size={22} />
            <span className="grid min-w-0 flex-1 text-left leading-tight">
              <span className="truncate text-sm font-medium">{host}</span>
              <span className="truncate text-xs text-muted-foreground">{scan ? `Scan ${number ? `#${number}` : scan.id} · ${state}` : state}</span>
            </span>
            <ChevronsUpDownIcon className="ml-auto size-4 text-muted-foreground" />
          </DropdownMenuTrigger>
          <DropdownMenuContent className="w-(--anchor-width) min-w-60" align="start">
            <DropdownMenuGroup>
              <DropdownMenuLabel>{`Scans of ${host}`}</DropdownMenuLabel>
              {siteScans.items?.map((item) => {
                const n = siteScans.numberOf(item.id)
                const git = item.branch ? ` · ${item.branch}${item.commit ? ` · ${shortCommit(item.commit)}` : ''}` : ''
                const current = item.id === scan?.id
                return (
                  <DropdownMenuItem key={item.id} className={cn('justify-between gap-3', current && 'bg-accent/60 font-medium')} render={<RouteLink route={{ name: 'scan', scanId: item.id }} aria-current={current ? 'true' : undefined} />}>
                    <span className="truncate">{`${n ? `#${n}` : item.id}${git}`}</span>
                    <span className="shrink-0 text-xs text-muted-foreground">{isActive(item.status) ? 'running' : item.status === 'done' ? formatWhen(item.createdAt) : item.status}</span>
                  </DropdownMenuItem>
                )
              })}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </SidebarMenuItem>
    </SidebarMenu>
  )
}

export function ScanSidebar({ scope, site }: { scope: ScanScopeValue, site?: Site | undefined }) {
  const active = useActiveNav()
  const { scan, summary, templates, siteScans, scanId } = scope
  const siteId = site?.id ?? scan?.siteId ?? null
  const origin = site?.origin ?? scan?.origin ?? null
  const running = siteScans.items?.some(item => isActive(item.status)) ?? false
  return (
    <Shell header={<Switcher scope={scope} origin={origin} />}>
      {scanId && (
        <SidebarGroup>
          <SidebarGroupLabel>Scan</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem route={{ name: 'scan', scanId }} active={active === 'issues'} count={summary?.issueCount} icon={CircleAlertIcon}>Issues</NavItem>
              <NavItem route={{ name: 'pages', scanId }} active={active === 'pages'} count={summary?.pages.discovered} icon={FileTextIcon}>Pages</NavItem>
              <NavItem route={{ name: 'templates', scanId }} active={active === 'templates'} count={templates?.length} icon={LayoutTemplateIcon}>Templates</NavItem>
              {summary !== undefined && summary.brokenLinks > 0 && <NavItem route={{ name: 'links', scanId }} active={active === 'links'} count={summary.brokenLinks} icon={LinkIcon}>Links</NavItem>}
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
      {siteId !== null && (
        <SidebarGroup>
          <SidebarGroupLabel>Site</SidebarGroupLabel>
          <SidebarGroupContent>
            <SidebarMenu>
              <NavItem route={{ name: 'site', siteId }} active={active === 'scans'} count={siteScans.total || null} dot={running} icon={HistoryIcon}>Scans</NavItem>
              <NavItem route={{ name: 'compare', siteId, base: null, head: null }} active={active === 'compare'} icon={GitCompareArrowsIcon}>Compare</NavItem>
            </SidebarMenu>
          </SidebarGroupContent>
        </SidebarGroup>
      )}
    </Shell>
  )
}

export function Frame({ sidebar, children }: { sidebar: ReactNode, children: ReactNode }) {
  return (
    <>
      {sidebar}
      <SidebarInset id="main" tabIndex={-1} className="min-w-0 outline-none">{children}</SidebarInset>
    </>
  )
}
