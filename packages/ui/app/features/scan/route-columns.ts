import type { SortingState } from '@tanstack/vue-table'

const MOBILE_COLUMNS = new Set(['path', 'device', 'scorePerformance'])

export function visibleRouteColumns(
  ids: readonly string[],
  mobile: boolean,
  choices: Readonly<Record<string, boolean>>,
  sorting: SortingState,
  hiddenByDefault?: ReadonlySet<string>,
): string[] {
  const sorted = new Set(sorting.map(sort => sort.id))
  return ids.filter((id) => {
    if (choices[id] !== undefined)
      return choices[id]
    if (sorted.has(id))
      return true
    if (mobile)
      return MOBILE_COLUMNS.has(id)
    return !hiddenByDefault?.has(id)
  })
}
