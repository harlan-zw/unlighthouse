import type { MaybeRefOrGetter, ShallowRef } from 'vue'
import { useResizeObserver } from '@vueuse/core'
import { onBeforeUnmount, toValue, watch } from 'vue'

/** The CSS variable `UiTableFrame` reads for its sticky header `top`. */
export const TABLE_STICKY_TOP_VAR = '--ui-table-sticky-top'

/**
 * A sticky page header covers the top of the viewport, so a sticky table
 * header has to stop below it. The page header calls this with its own
 * element. The height goes on the header's parent, which also holds the page
 * body, so every table on the page reads it and no other page does.
 *
 * Nothing else publishes the height: there is no fixed token, because the
 * header height changes with the title, crumb and breakpoint.
 */
export function useTableStickyOffset(header: Readonly<ShallowRef<HTMLElement | null>>, enabled: MaybeRefOrGetter<boolean> = true): void {
  let owner: HTMLElement | null = null

  function release(): void {
    owner?.style.removeProperty(TABLE_STICKY_TOP_VAR)
    owner = null
  }

  function publish(height: number): void {
    const parent = toValue(enabled)
      ? header.value?.parentElement ?? null
      : null
    if (owner !== parent)
      release()
    if (!parent)
      return
    owner = parent
    owner.style.setProperty(TABLE_STICKY_TOP_VAR, `${Math.round(height)}px`)
  }

  useResizeObserver(header, ([entry]) => {
    if (entry)
      publish(entry.borderBoxSize?.[0]?.blockSize ?? entry.target.getBoundingClientRect().height)
  })
  watch(() => toValue(enabled), () => publish(header.value?.getBoundingClientRect().height ?? 0))
  onBeforeUnmount(release)
}
