import { Link, useNavigate } from '@tanstack/react-router'
import { useCallback, type AnchorHTMLAttributes, type ReactNode, type Ref } from 'react'
import type { Device } from '../types.ts'

export type Route =
  | { name: 'home' }
  | { name: 'site', siteId: number }
  | { name: 'scan', scanId: string }
  | { name: 'issue', scanId: string, auditId: string }
  | { name: 'templates' | 'pages' | 'links', scanId: string }
  | { name: 'page', scanId: string, url: string, device: Device }
  | { name: 'compare', siteId: number | null, base: string | null, head: string | null }

export type RouteLinkProps = { route: Route, children?: ReactNode, ref?: Ref<HTMLAnchorElement> } & Omit<AnchorHTMLAttributes<HTMLAnchorElement>, 'href' | 'target'>

function compareSearch(route: Extract<Route, { name: 'compare' }>): { site?: number, base?: string, head?: string } {
  return {
    ...(route.siteId !== null ? { site: route.siteId } : {}),
    ...(route.base ? { base: route.base } : {}),
    ...(route.head ? { head: route.head } : {}),
  }
}

export function RouteLink({ route, ...rest }: RouteLinkProps) {
  switch (route.name) {
    case 'home': return <Link {...rest} to="/" />
    case 'site': return <Link {...rest} to="/sites/$siteId" params={{ siteId: String(route.siteId) }} />
    case 'scan': return <Link {...rest} to="/scans/$scanId" params={{ scanId: route.scanId }} />
    case 'issue': return <Link {...rest} to="/scans/$scanId/issues/$auditId" params={{ scanId: route.scanId, auditId: route.auditId }} />
    case 'templates': return <Link {...rest} to="/scans/$scanId/templates" params={{ scanId: route.scanId }} />
    case 'pages': return <Link {...rest} to="/scans/$scanId/pages" params={{ scanId: route.scanId }} />
    case 'links': return <Link {...rest} to="/scans/$scanId/links" params={{ scanId: route.scanId }} />
    case 'page': return <Link {...rest} to="/scans/$scanId/page" params={{ scanId: route.scanId }} search={{ url: route.url, device: route.device }} />
    case 'compare': return <Link {...rest} to="/compare" search={compareSearch(route)} />
  }
}

export function useGo(): (route: Route, options?: { replace?: boolean }) => void {
  const navigate = useNavigate()
  return useCallback((route: Route, options: { replace?: boolean } = {}) => {
    const replace = options.replace ?? false
    switch (route.name) {
      case 'home': return void navigate({ to: '/', replace })
      case 'site': return void navigate({ to: '/sites/$siteId', params: { siteId: String(route.siteId) }, replace })
      case 'scan': return void navigate({ to: '/scans/$scanId', params: { scanId: route.scanId }, replace })
      case 'issue': return void navigate({ to: '/scans/$scanId/issues/$auditId', params: { scanId: route.scanId, auditId: route.auditId }, replace })
      case 'templates': return void navigate({ to: '/scans/$scanId/templates', params: { scanId: route.scanId }, replace })
      case 'pages': return void navigate({ to: '/scans/$scanId/pages', params: { scanId: route.scanId }, replace })
      case 'links': return void navigate({ to: '/scans/$scanId/links', params: { scanId: route.scanId }, replace })
      case 'page': return void navigate({ to: '/scans/$scanId/page', params: { scanId: route.scanId }, search: { url: route.url, device: route.device }, replace })
      case 'compare': return void navigate({ to: '/compare', search: compareSearch(route), replace })
    }
  }, [navigate])
}
