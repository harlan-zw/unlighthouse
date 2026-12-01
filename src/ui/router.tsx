import {
  createBrowserHistory,
  createHashHistory,
  createRootRoute,
  createRoute,
  createRouter,
  notFound,
  Outlet,
  redirect,
  retainSearchParams,
  rootRouteId,
  useLocation,
} from '@tanstack/react-router'
import { CATEGORIES, DEVICES, type Category, type Device, type PageStatus } from '../types.ts'
import { buttonVariants } from '@/components/ui/button.tsx'
import { SidebarProvider } from '@/components/ui/sidebar.tsx'
import { TooltipProvider } from '@/components/ui/tooltip.tsx'
import { EmptyState } from './components/controls.tsx'
import { CloseSidebarOnNavigate, HomeFrame, ScanFrame, SiteFrame } from './components/frames.tsx'
import { TopBar } from './components/layout.tsx'
import { RouteLink } from './links.tsx'
import { ComparePage } from './screens/Compare.tsx'
import { HomePage } from './screens/Home.tsx'
import { IssueDetailPage } from './screens/IssueDetail.tsx'
import { LinksPage } from './screens/ScanLinks.tsx'
import { PageDetailPage } from './screens/PageDetail.tsx'
import { PagesPage } from './screens/ScanPages.tsx'
import { ScanPage } from './screens/Scan.tsx'
import { SitePage } from './screens/Site.tsx'
import { TemplatesPage } from './screens/Templates.tsx'

type Search = Record<string, unknown>

const PAGE_STATUSES: readonly PageStatus[] = ['queued', 'running', 'done', 'failed', 'skipped']

function text(search: Search, key: string): string | undefined {
  const value = search[key]
  if (typeof value === 'number')
    return String(value)
  return typeof value === 'string' && value !== '' ? value : undefined
}

function oneOf<T extends string>(search: Search, key: string, options: readonly T[]): T | undefined {
  const value = text(search, key)
  return options.find(option => option === value)
}

function count(search: Search, key: string): number | undefined {
  const value = text(search, key)
  return value && /^\d+$/.test(value) ? Number(value) : undefined
}

function compact<T extends Record<string, unknown>>(value: T): { [K in keyof T]?: Exclude<T[K], undefined> } {
  return Object.fromEntries(Object.entries(value).filter(([, entry]) => entry !== undefined)) as { [K in keyof T]?: Exclude<T[K], undefined> }
}

export function parseSearch(search: string): Record<string, string> {
  return Object.fromEntries(new URLSearchParams(search))
}

export function stringifySearch(search: Record<string, unknown>): string {
  const params = new URLSearchParams()
  for (const [key, value] of Object.entries(search)) {
    if (value !== undefined && value !== null)
      params.set(key, String(value))
  }
  const query = params.toString().replace(/=(&|$)/g, '$1')
  return query ? `?${query}` : ''
}

export interface IssueSearch {
  category?: Category
  template?: string
  device?: Device
}

export interface PageListSearch {
  device?: Device
  template?: string
  status?: PageStatus
  sort?: string
  order?: 'asc' | 'desc'
  offset?: number
  q?: string
}

function NotFound() {
  const { pathname } = useLocation()
  return (
    <HomeFrame>
      <TopBar crumbs={[{ label: 'Not found' }]} />
      <EmptyState title="Page not found" action={<RouteLink className={buttonVariants({ variant: 'outline' })} route={{ name: 'home' }}>Home</RouteLink>}>
        <span className="font-mono">{pathname}</span>
      </EmptyState>
    </HomeFrame>
  )
}

const rootRoute = createRootRoute({
  validateSearch: (search: Search): { mock?: string } => {
    const mock = search['mock']
    return typeof mock === 'string' ? { mock } : {}
  },
  search: { middlewares: [retainSearchParams(['mock'])] },
  component: () => (
    <TooltipProvider>
      <SidebarProvider>
        <CloseSidebarOnNavigate />
        <Outlet />
      </SidebarProvider>
    </TooltipProvider>
  ),
})

const homeRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/',
  component: () => <HomeFrame><HomePage /></HomeFrame>,
})

const siteRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/sites/$siteId',
  beforeLoad: ({ params }) => {
    if (!/^\d+$/.test(params.siteId))
      throw notFound({ routeId: rootRouteId })
  },
  component: function SiteScreen() {
    const siteId = Number(siteRoute.useParams().siteId)
    return <SiteFrame siteId={siteId} preferred={null}><SitePage siteId={siteId} /></SiteFrame>
  },
})

const compareRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/compare',
  validateSearch: (search: Search) => compact({ site: count(search, 'site'), base: text(search, 'base'), head: text(search, 'head') }),
  component: function CompareScreen() {
    const { site, base, head } = compareRoute.useSearch()
    return (
      <SiteFrame siteId={site ?? null} preferred={head ?? null}>
        <ComparePage siteId={site ?? null} base={base ?? null} head={head ?? null} />
      </SiteFrame>
    )
  },
})

const scanRoute = createRoute({
  getParentRoute: () => rootRoute,
  path: '/scans/$scanId',
  component: function ScanLayout() {
    const { scanId } = scanRoute.useParams()
    return <ScanFrame key={scanId} scanId={scanId}><Outlet /></ScanFrame>
  },
})

const scanIndexRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: '/',
  validateSearch: (search: Search): IssueSearch => compact({
    category: oneOf(search, 'category', CATEGORIES),
    template: text(search, 'template'),
    device: oneOf(search, 'device', DEVICES),
  }),
  component: ScanPage,
})

const issuesRedirectRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'issues',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/scans/$scanId', params: { scanId: params.scanId }, replace: true })
  },
})

const overviewRedirectRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'overview',
  beforeLoad: ({ params }) => {
    throw redirect({ to: '/scans/$scanId', params: { scanId: params.scanId }, replace: true })
  },
})

const issueRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'issues/$auditId',
  component: function IssueScreen() {
    const { auditId } = issueRoute.useParams()
    return <IssueDetailPage key={auditId} auditId={auditId} />
  },
})

const templatesRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'templates',
  component: TemplatesPage,
})

const pagesRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'pages',
  validateSearch: (search: Search): PageListSearch => compact({
    device: oneOf(search, 'device', DEVICES),
    template: text(search, 'template'),
    status: oneOf(search, 'status', PAGE_STATUSES),
    sort: text(search, 'sort'),
    order: oneOf(search, 'order', ['asc', 'desc'] as const),
    offset: count(search, 'offset'),
    q: text(search, 'q'),
  }),
  component: PagesPage,
})

const linksRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'links',
  component: LinksPage,
})

const pageRoute = createRoute({
  getParentRoute: () => scanRoute,
  path: 'page',
  validateSearch: (search: Search): { url: string, device: Device } => ({
    url: text(search, 'url') ?? '',
    device: oneOf(search, 'device', DEVICES) ?? 'mobile',
  }),
  beforeLoad: ({ search }) => {
    if (!search.url)
      throw notFound({ routeId: rootRouteId })
  },
  component: function PageScreen() {
    const { scanId } = pageRoute.useParams()
    const { url, device } = pageRoute.useSearch()
    return <PageDetailPage key={`${url}:${device}`} scanId={scanId} url={url} device={device} />
  },
})

const routeTree = rootRoute.addChildren([
  homeRoute,
  siteRoute,
  compareRoute,
  scanRoute.addChildren([
    scanIndexRoute,
    issuesRedirectRoute,
    overviewRedirectRoute,
    issueRoute,
    templatesRoute,
    pagesRoute,
    linksRoute,
    pageRoute,
  ]),
])

export function createAppRouter(hash: boolean) {
  return createRouter({
    routeTree,
    history: hash ? createHashHistory() : createBrowserHistory(),
    parseSearch,
    stringifySearch,
    notFoundMode: 'root',
    defaultNotFoundComponent: NotFound,
  })
}

declare module '@tanstack/react-router' {
  interface Register {
    router: ReturnType<typeof createAppRouter>
  }
}
