import type { LocationQueryRaw, RouteLocationRaw } from 'vue-router'

interface SiteSwitchRoute {
  path: string
  query?: LocationQueryRaw
  hash?: string
}

/** Scan and route IDs belong to one site. Only carry the section across sites. */
export function siteSwitchDestination(route: SiteSwitchRoute, slug: string, latestScanId?: string): RouteLocationRaw {
  const base = `/sites/${encodeURIComponent(slug)}`
  const scanSection = route.path.match(/^\/sites\/[^/]+\/scans\/[^/]+(?:\/(.*))?$/)
  if (scanSection) {
    if (!latestScanId)
      return { path: base }
    const section = (scanSection[1] || '').replace(/\/$/, '')
    const scanBase = `${base}/scans/${encodeURIComponent(latestScanId)}`
    if (!section || section === 'overview')
      return { path: scanBase }
    if (section === 'routes' || /^packs\/[^/]+$/.test(section))
      return { path: `${scanBase}/${section}` }
    return { path: `${scanBase}/routes` }
  }
  if (/^\/sites\/[^/]+\/compare$/.test(route.path))
    return { path: `${base}/compare` }
  if (/^\/sites\/[^/]+\/?$/.test(route.path))
    return { path: base, query: route.query, hash: route.hash }
  return { path: base }
}
