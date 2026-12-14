export interface FilterableSiteRow {
  name: string
  url: string
  slug: string
  group: string | null
}

export function siteGroupOptions(rows: ReadonlyArray<Pick<FilterableSiteRow, 'group'>>): string[] {
  const groups = new Set<string>()
  for (const row of rows) {
    const g = row.group?.trim()
    if (g)
      groups.add(g)
  }
  return [...groups].sort()
}

export function filterSiteRows<T extends FilterableSiteRow>(rows: ReadonlyArray<T>, query: string, group: string): T[] {
  const needle = query.trim().toLowerCase()
  const activeGroup = group && group !== 'all'
    ? group
    : ''
  return rows.filter((row) => {
    if (activeGroup && (row.group?.trim() ?? '') !== activeGroup)
      return false
    if (needle) {
      const hay = `${row.name} ${row.url} ${row.slug} ${row.group ?? ''}`.toLowerCase()
      if (!hay.includes(needle))
        return false
    }
    return true
  })
}
