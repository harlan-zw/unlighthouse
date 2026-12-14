import type { Ref } from 'vue'
import { useEventListener, useResizeObserver } from '@vueuse/core'
import { onMounted, ref } from 'vue'

/**
 * Edge-fade affordance for a horizontal scroller: reports which side still has
 * content off-screen. Bind the result to `data-fade-start` / `data-fade-end` on
 * an element carrying the `.ui-edge-fade` class (`css/global.css`), which masks
 * only the side that can scroll. The flags clear when the content fits, so a
 * wide viewport never masks.
 *
 * Shared by `UiTabs` and the `ProDataToolbar` metric row, so every scrolling
 * strip in the product fades the same way.
 */
export function useEdgeFade(el: Ref<HTMLElement | undefined | null>, onResize?: () => void) {
  const fadeStart = ref(false)
  const fadeEnd = ref(false)

  function update() {
    const node = el.value
    if (!node)
      return
    fadeStart.value = node.scrollLeft > 1
    fadeEnd.value = Math.ceil(node.scrollLeft + node.clientWidth) < node.scrollWidth - 1
  }

  onMounted(() => {
    useEventListener(el, 'scroll', update, { passive: true })
    useResizeObserver(el, () => {
      update()
      onResize?.()
    })
    update()
  })

  return { fadeStart, fadeEnd, update }
}
