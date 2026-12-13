import type { Ref, WatchSource } from 'vue'
import { readonly, ref, watch } from 'vue'

/**
 * True from the first time `open` reads true, and true after that.
 *
 * An open-on-demand overlay mounts its Lazy component behind this latch. Its
 * chunk then stays out of the page's boot graph and the server render. After
 * the first open the overlay stays mounted, so its leave transition plays and
 * its own state survives a reopen.
 */
export function useOpenedOnce(open: WatchSource<boolean>): Readonly<Ref<boolean>> {
  const opened = ref(false)
  watch(open, (value) => {
    if (value)
      opened.value = true
  }, { immediate: true, flush: 'sync' })
  return readonly(opened)
}
