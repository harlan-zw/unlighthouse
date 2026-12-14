import type { ComputedRef, Ref } from 'vue'
import { computed } from 'vue'

export interface GridColsOptions {
  /**
   * Lets each metric column shrink to this width, so the label column keeps
   * `minLabelWidth`. Without it, metric columns stay at their fixed width.
   */
  minColWidth?: string
  /** The narrowest the label column gets once metric columns can shrink. Default `8rem`. */
  minLabelWidth?: string
}

function buildGridCols(colCount: number, options: GridColsOptions = {}): string {
  if (colCount <= 0)
    colCount = 1

  const colWidth = colCount <= 2
    ? '200px'
    : '160px'
  const track = options.minColWidth
    ? `minmax(${options.minColWidth}, ${colWidth})`
    : colWidth
  const label = options.minColWidth
    ? `minmax(${options.minLabelWidth ?? '8rem'}, 1fr)`
    : '1fr'

  const middle = colCount === 1
    ? track
    : Array.from({ length: colCount }).fill(track).join(' 8px ')

  return `48px ${label} ${middle} 60px`
}

export function useGridCols(
  columnCount: Ref<number> | ComputedRef<number>,
  fallbackClass?: Ref<string | false | undefined> | ComputedRef<string | false | undefined>,
  options?: GridColsOptions,
): ComputedRef<string> {
  return computed(() => {
    if (fallbackClass?.value)
      return fallbackClass.value
    return buildGridCols(columnCount.value, options)
  })
}
