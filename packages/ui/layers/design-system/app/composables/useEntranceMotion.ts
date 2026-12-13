import type { ComputedRef, MaybeRefOrGetter } from 'vue'
import type { EntrancePreset } from '../../shared/motion'
import { useReducedMotion } from 'motion-v'
import { tryUseNuxtApp } from 'nuxt/app'
import { computed, toValue } from 'vue'
import { entranceProps } from '../../shared/motion'

/**
 * motion-v entrance props for an `<m.*>` root, with content visible by default.
 *
 * The server cannot read `prefers-reduced-motion`, and Vue keeps server styles
 * through hydration. An entrance bound on the server therefore ships the hidden
 * `initial` frame, and a reduced-motion reader never sees the content. So the
 * server render and the hydration pass bind nothing. Only an element the client
 * mounts after hydration animates in.
 */
export function useEntranceMotion(preset: EntrancePreset, enabled: MaybeRefOrGetter<boolean> = true): ComputedRef<ReturnType<typeof entranceProps>> {
  const reduced = useReducedMotion()
  const nuxtApp = tryUseNuxtApp()
  const renderedOnServer = import.meta.server || Boolean(nuxtApp?.ssrContext) || Boolean(nuxtApp?.isHydrating)
  return computed(() => toValue(enabled) && !renderedOnServer
    ? entranceProps(preset, reduced.value)
    : {})
}
