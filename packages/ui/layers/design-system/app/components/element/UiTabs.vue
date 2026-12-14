<script setup lang="ts" generic="T extends string = string">
import type { ComponentPublicInstance } from 'vue'
import type { RouteLocationRaw } from 'vue-router'
import { useRoute, useRouter } from 'nuxt/app'
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import { NuxtLink } from '#components'
import { useEdgeFade } from '../../composables/useEdgeFade'
/**
 * Horizontal tab strip. Owned primitive (ejected from `UTabs`) — the tab
 * *intents* in DESIGN.md map to a semantic `kind`, and the responsive + a11y
 * behaviour lives in one place. Two modes, one look:
 *
 *  - **Route mode** (`:links`, each with a `to`): tabs that change the URL and
 *    render via `<NuxtPage />`. This is *navigation*, so it renders a `<nav>` of
 *    `NuxtLink`s with `aria-current="page"` (set by NuxtLink); active derives
 *    from the route and navigation is `:to` (no `@click`/`router.push`).
 *
 *  - **Select mode** (`:items` + `v-model`): an in-page view switch that flips a
 *    reactive value the page reads (panels rendered by the consumer via `v-if`).
 *    Renders a `role="tablist"` of `<button role="tab">` with `aria-selected`.
 *
 * Both modes share `kind`:
 *  - `kind="page"`   — primary strip under `ProPageHeader`; white underline on
 *                      the active tab (text-level emphasis, never the CTA violet).
 *  - `kind="subnav"` — nested one level below; recessed hairline track with an
 *                      elevated active tile (matches `UiTogglePill`).
 *
 * For a compact, enclosed segmented toggle in a section header, use `UiTogglePill`.
 * For tabs that need the primitive to render panel slots, use `UTabs`.
 */

export interface UiTabLink {
  label: string
  /** Any NuxtLink target: a path string or a `{ name, params }` route object. */
  to: RouteLocationRaw
  /**
   * Match a section when its landing link differs from the current page, e.g.
   * a Guides tab that stays active on every page below `/guides`. Replaces the
   * exact-route match for this tab.
   */
  active?: (path: string) => boolean
  disabled?: boolean
  /** Route tab links default to no prefetch so tabs never start data work on hover/visibility. */
  prefetch?: boolean
  /**
   * Extra classes for this tab (e.g. `text-dimmed` to mark a tab whose feature
   * isn't set up yet). Applied alongside the shared tab styling; the active
   * state still wins via `exact-active-class`.
   */
  class?: string
}
export interface UiTabItem<T extends string = string> {
  label: string
  value: T
  disabled?: boolean
  /** Stable id for the tab control when the consumer renders a tabpanel. */
  tabId?: string
  /** Stable id of the tabpanel controlled by this tab. */
  panelId?: string
}

const { kind = 'page', links, items, ariaLabel = 'Tabs', modelValue } = defineProps<{
  kind?: 'page' | 'subnav'
  /** Route mode: NuxtLink tabs; active derives from the route. */
  links?: UiTabLink[]
  /** Select mode: in-page selection bound to `v-model`. Pass with v-model, not `links`. */
  items?: UiTabItem<T>[]
  /** Accessible name for the nav landmark / tablist. */
  ariaLabel?: string
  /** Select-mode value. Ignored in route mode. */
  modelValue?: T
}>()

const emit = defineEmits<{ 'update:modelValue': [value: T] }>()

defineSlots<{
  /** Leading content inside a tab (e.g. a category icon or diamond). Receives the link/item. */
  leading?: (props: { link: UiTabLink | UiTabItem<T> }) => unknown
  /** Trailing content inside a tab (e.g. a lock icon). Receives the link/item. */
  trailing?: (props: { link: UiTabLink | UiTabItem<T> }) => unknown
}>()

const model = computed({
  get: () => modelValue,
  set: (value: T) => emit('update:modelValue', value),
})
const route = useRoute()
let router: ReturnType<typeof useRouter> | null = null
try {
  router = useRouter()
}
catch {
  router = null
}

function normalizePath(path: string): string {
  return path.length > 1
    ? path.replace(/\/+$/, '')
    : path
}

function normalizeQueryValue(val: unknown): string | string[] | undefined {
  if (val == null)
    return undefined
  if (Array.isArray(val)) {
    const clean = val.filter(v => v != null).map(String)
    return clean.length ? clean : undefined
  }
  return String(val)
}

function sameQueryValue(a: string | string[] | undefined, b: string | string[] | undefined): boolean {
  if (a === b)
    return true
  if (Array.isArray(a) && Array.isArray(b))
    return a.length === b.length && a.every((v, i) => v === b[i])
  return false
}

function resolveTabLocation(to: RouteLocationRaw): { path: string, query: Record<string, string | string[] | undefined> } | null {
  if (router) {
    try {
      const resolved = router.resolve(to)
      const query: Record<string, string | string[] | undefined> = {}
      for (const [k, v] of Object.entries(resolved.query ?? {}))
        query[k] = normalizeQueryValue(v)
      return {
        path: normalizePath(resolved.path),
        query,
      }
    }
    catch {
      // Fall through to object/string inspection
    }
  }
  if (typeof to === 'string') {
    const [path = '', qs = ''] = to.split('?')
    const query: Record<string, string | string[] | undefined> = {}
    for (const [k, v] of new URLSearchParams(qs).entries())
      query[k] = v
    return {
      path: normalizePath(path),
      query,
    }
  }
  if (to && typeof to === 'object') {
    const loc = to as { path?: string, query?: Record<string, unknown> }
    const query: Record<string, string | string[] | undefined> = {}
    for (const [k, v] of Object.entries(loc.query ?? {}))
      query[k] = normalizeQueryValue(v)
    return {
      path: normalizePath(loc.path ?? route.path),
      query,
    }
  }
  return null
}

// Vue Router's `isExactActive` checks path only, ignoring query parameters.
// When 2+ sibling tabs share the same path (e.g. Pages vs Route families via
// `?view=routes`), compute only the query keys that differentiate siblings in
// that same-path group and match active state + `aria-current="page"` on them.
// Distinct-path tabs keep native NuxtLink path matching untouched.
const queryActiveState = computed(() => {
  const managed = new Set<UiTabLink>()
  const active = new Set<UiTabLink>()
  if (!links?.length)
    return { managed, active }

  interface Entry { link: UiTabLink, path: string, query: Record<string, string | string[] | undefined> }
  const byPath = new Map<string, Entry[]>()
  for (const link of links) {
    if (link.disabled || link.active)
      continue
    const resolved = resolveTabLocation(link.to)
    if (!resolved)
      continue
    const group = byPath.get(resolved.path) ?? []
    group.push({ link, path: resolved.path, query: resolved.query })
    byPath.set(resolved.path, group)
  }

  const currentPath = normalizePath(route.path)
  const currentQuery: Record<string, string | string[] | undefined> = {}
  for (const [k, v] of Object.entries(route.query ?? {}))
    currentQuery[k] = normalizeQueryValue(v)

  for (const [path, group] of byPath.entries()) {
    if (group.length < 2)
      continue
    for (const entry of group)
      managed.add(entry.link)
    if (path !== currentPath)
      continue

    const allKeys = new Set<string>()
    for (const entry of group) {
      for (const k of Object.keys(entry.query))
        allKeys.add(k)
    }
    const diffKeys = [...allKeys].filter((k) => {
      const first = group[0]!.query[k]
      return group.some(entry => !sameQueryValue(entry.query[k], first))
    })
    if (!diffKeys.length)
      continue

    const exactMatch = group.find(entry =>
      diffKeys.every(k => sameQueryValue(entry.query[k], currentQuery[k])),
    )
    const fallbackMatch = !exactMatch
      ? group.find(entry => diffKeys.every(k => entry.query[k] === undefined))
      : undefined
    const winner = exactMatch ?? fallbackMatch
    if (winner)
      active.add(winner.link)
  }

  return { managed, active }
})

function isQueryManaged(link: UiTabLink): boolean {
  return queryActiveState.value.managed.has(link)
}

function isQueryActive(link: UiTabLink): boolean {
  return queryActiveState.value.active.has(link)
}

const isSelect = computed(() => !!items)
const enabledItems = computed(() => items?.filter(i => !i.disabled) ?? [])

// Root is the horizontal scroll container; one ref drives both keyboard roving
// (select mode) and the overflow-fade affordance (both modes).
const rootEl = ref<HTMLElement>()
function setRoot(el: Element | ComponentPublicInstance | null) {
  const root = el && '$el' in el
    ? el.$el
    : el
  rootEl.value = root instanceof HTMLElement
    ? root
    : undefined
}

// Edge fades: only show the gradient on a side that actually has more tabs to
// reach. Self-activates when the strip overflows (i.e. narrow / mobile widths)
// and clears when it fits, so desktop never masks.
const { fadeStart, fadeEnd, update: updateFades } = useEdgeFade(rootEl, scrollSelectedIntoView)

onMounted(scrollSelectedIntoView)
watch(() => (items?.length ?? 0) + (links?.length ?? 0), scrollSelectedIntoView)

// Bring the active tab into view on load and after URL/model-driven selection.
// This is especially important for grouped strips where the selected item may
// live beyond the narrow viewport.
function scrollSelectedIntoView() {
  nextTick(() => {
    requestAnimationFrame(() => {
      const root = rootEl.value
      const selected = root?.querySelector<HTMLElement>('[aria-selected="true"], [aria-current="true"], [aria-current="page"]')
        ?? root?.querySelector<HTMLElement>('.router-link-exact-active')
      if (root && selected) {
        const rootBounds = root.getBoundingClientRect()
        const selectedBounds = selected.getBoundingClientRect()
        const selectedLeft = selectedBounds.left - rootBounds.left + root.scrollLeft
        root.scrollLeft = Math.max(0, selectedLeft - (root.clientWidth - selectedBounds.width) / 2)
      }
      updateFades()
    })
  })
}
watch(model, scrollSelectedIntoView)
watch(() => route.fullPath, scrollSelectedIntoView, { flush: 'post' })

// Roving tabindex: only the active tab is in the Tab sequence (APG tablist).
// When nothing is selected yet, the first enabled tab is the entry point so the
// tablist stays keyboard-reachable.
function isTabStop(item: UiTabItem<T>): boolean {
  if (item.disabled)
    return false
  if (enabledItems.value.some(enabled => enabled.value === model.value))
    return model.value === item.value
  return item.value === enabledItems.value[0]?.value
}

// Arrow/Home/End move between tabs with automatic activation (switching is
// cheap — the consumer just re-renders a v-if panel). Horizontal orientation.
function onKeydown(e: KeyboardEvent) {
  if (!items || ![
    'ArrowRight',
    'ArrowLeft',
    'Home',
    'End',
  ].includes(e.key)) {
    return
  }
  const enabled = enabledItems.value
  if (!enabled.length)
    return
  e.preventDefault()
  const current = enabled.findIndex(i => i.value === model.value)
  let nextIdx: number
  if (e.key === 'Home') {
    nextIdx = 0
  }
  else if (e.key === 'End') {
    nextIdx = enabled.length - 1
  }
  else {
    nextIdx = ((current === -1
      ? 0
      : current) + (e.key === 'ArrowRight'
      ? 1
      : -1) + enabled.length) % enabled.length
  }
  const next = enabled[nextIdx]!
  model.value = next.value
  const domIdx = items.findIndex(i => i.value === next.value)
  nextTick(() => rootEl.value?.querySelectorAll<HTMLElement>('[role="tab"]')[domIdx]?.focus())
}

// Shared styling so route + select tabs are visually identical; `kind` and
// active-state are the only differences. The focus ring is inset: the strip
// scrolls (`overflow-x-auto`), and an outset ring on a tab that fills the strip
// height was clipped to a sliver.
const baseClass = 'group/uitab relative inline-flex items-center justify-center gap-1.5 shrink-0 whitespace-nowrap min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 text-sm font-medium text-muted transition-[color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-primary'
const kindBase = computed(() => kind === 'page'
  ? 'px-1 pb-2.5 -mb-px border-b-2 border-transparent focus-visible:rounded-sm'
  : 'px-2.5 py-1 rounded-md')
// A section tab (`active`) or query-managed same-path tab names itself current.
// Only it binds `aria-current`: a bound attribute, even an undefined one,
// replaces the `aria-current="page"` the link sets on an exact route.
function linkAriaCurrent(link: UiTabLink): { 'aria-current'?: 'true' | 'page' } {
  if (link.disabled)
    return {}
  if (link.active) {
    return {
      'aria-current': link.active(route.path)
        ? 'true'
        : undefined,
    }
  }
  if (isQueryManaged(link)) {
    return {
      'aria-current': isQueryActive(link)
        ? 'page'
        : undefined,
    }
  }
  return {}
}
const activeClass = computed(() => kind === 'page'
  ? 'text-highlighted border-inverted!'
  : 'bg-[var(--ui-segmented-active-bg)] text-highlighted ring-1 ring-inset ring-default/70 dark:ring-accented/75 shadow-[0_1px_2px_rgba(15,14,24,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.07)]')
const rootClass = computed(() => kind === 'page'
  ? 'gap-4 border-b border-default items-stretch'
  : 'gap-0.5 w-fit max-w-full items-center rounded-lg p-[3px] bg-[var(--ui-segmented-track-bg)] ring-1 ring-inset ring-default/80 dark:ring-default shadow-[inset_0_1px_1px_rgba(15,14,24,0.04)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]')
</script>

<template>
  <component
    :is="isSelect ? 'div' : 'nav'"
    :ref="setRoot"
    :role="isSelect ? 'tablist' : undefined"
    :aria-orientation="isSelect ? 'horizontal' : undefined"
    :aria-label="ariaLabel"
    class="ui-tabs ui-edge-fade flex overflow-x-auto"
    :class="rootClass"
    :data-fade-start="fadeStart || undefined"
    :data-fade-end="fadeEnd || undefined"
    @keydown="isSelect ? onKeydown($event) : undefined"
  >
    <!-- Select mode: in-page view switch -->
    <template v-if="isSelect">
      <button
        v-for="item in items"
        :id="item.tabId"
        :key="item.value"
        type="button"
        role="tab"
        :aria-controls="item.panelId"
        :aria-selected="model === item.value"
        :tabindex="isTabStop(item) ? 0 : -1"
        :disabled="item.disabled"
        class="cursor-pointer"
        :class="[
          baseClass,
          kindBase,
          model === item.value ? activeClass : '',
          item.disabled ? 'opacity-45 cursor-not-allowed' : 'hover:text-highlighted',
        ]"
        @click="model = item.value"
      >
        <slot name="leading" :link="item" />
        <span>{{ item.label }}</span>
        <slot name="trailing" :link="item" />
      </button>
    </template>

    <!-- Route mode: navigation -->
    <template v-else>
      <component
        :is="link.disabled ? 'span' : NuxtLink"
        v-for="link in links"
        :key="link.label"
        :to="link.disabled ? undefined : link.to"
        :prefetch="link.disabled ? undefined : (link.prefetch ?? false)"
        :aria-disabled="link.disabled || undefined"
        :tabindex="link.disabled ? -1 : undefined"
        :exact-active-class="link.disabled || link.active || isQueryManaged(link) ? '' : activeClass"
        v-bind="linkAriaCurrent(link)"
        :class="[
          baseClass,
          kindBase,
          link.disabled ? 'opacity-45 cursor-not-allowed' : 'hover:text-highlighted',
          !link.disabled && (link.active?.(route.path) || isQueryActive(link)) ? activeClass : '',
          link.class,
        ]"
      >
        <slot name="leading" :link="link" />
        <span>{{ link.label }}</span>
        <slot name="trailing" :link="link" />
      </component>
    </template>
  </component>
</template>
