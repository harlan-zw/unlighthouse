import { useLocation } from '@tanstack/react-router'
import { useEffect, type ReactNode } from 'react'
import { useSidebar } from '@/components/ui/sidebar.tsx'
import type { Site } from '../../types.ts'
import { useQuery } from '../hooks.ts'
import { ScopeContext, useScanScope, useSiteScans } from '../scope.tsx'
import { isActive } from './controls.tsx'
import { Frame, HomeSidebar, ScanSidebar } from './sidebar.tsx'

export function CloseSidebarOnNavigate() {
  const { pathname } = useLocation()
  const { setOpenMobile } = useSidebar()
  useEffect(() => setOpenMobile(false), [pathname, setOpenMobile])
  return null
}

export function HomeFrame({ children }: { children: ReactNode }) {
  return <Frame sidebar={<HomeSidebar />}>{children}</Frame>
}

export function ScanFrame({ scanId, children }: { scanId: string, children: ReactNode }) {
  const scope = useScanScope(scanId)
  return (
    <ScopeContext value={scope}>
      <Frame sidebar={<ScanSidebar scope={scope} />}>{children}</Frame>
    </ScopeContext>
  )
}

export function SiteFrame({ siteId, preferred, children }: { siteId: number | null, preferred: string | null, children: ReactNode }) {
  const sites = useQuery('sites.list', {})
  const site: Site | undefined = siteId === null ? undefined : sites.data?.find(s => s.id === siteId)
  const list = useSiteScans(site?.origin ?? null)
  const target = site ? preferred ?? list.items?.find(scan => scan.status === 'done' || isActive(scan.status))?.id ?? list.items?.[0]?.id ?? null : null
  const scope = useScanScope(target, site?.origin ?? null)
  return <Frame sidebar={site ? <ScanSidebar scope={scope} site={site} /> : <HomeSidebar />}>{children}</Frame>
}
