export type RouteGrouping = 'none' | 'family'

export const NO_ROUTE_FAMILY_LABEL = 'No route family'

interface RouteFamilyMember {
  /** Set at ingest from `routeDefinitions`. Empty when no definition matched the URL. */
  routeName?: string | null
}

export interface RouteFamilyGroup<T> {
  family: string | null
  rows: T[]
}

export function isRouteGrouping(value: string): value is RouteGrouping {
  return value === 'none' || value === 'family'
}

export function hasRouteFamilies(rows: readonly RouteFamilyMember[]): boolean {
  return rows.some(row => Boolean(row.routeName))
}

/** Named families sort A to Z. Routes without a family come last. Row order is kept. */
export function groupRoutesByFamily<T extends RouteFamilyMember>(rows: readonly T[]): RouteFamilyGroup<T>[] {
  const groups = new Map<string | null, T[]>()
  for (const row of rows) {
    const family = row.routeName || null
    const members = groups.get(family)
    if (members)
      members.push(row)
    else
      groups.set(family, [row])
  }
  return [...groups]
    .map(([family, members]) => ({ family, rows: members }))
    .sort((a, b) => {
      if (a.family === null)
        return 1
      if (b.family === null)
        return -1
      return a.family.localeCompare(b.family)
    })
}
