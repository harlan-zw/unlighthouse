<script setup lang="ts">
import type { VNodeChild } from 'vue'
import { useElementSize } from '@vueuse/core'
import { computed, useTemplateRef } from 'vue'
import { useSquircleFallback } from '../../composables/useSquircleFallback'
import { squircleSvgPath } from '../../utils/squircle'

export type UiCardEmphasisTone = 'primary' | 'error' | 'warning' | 'neutral'
export type UiCardEmphasis = boolean | UiCardEmphasisTone

const {
  size = 'md',
  emphasis = false,
  flush = false,
  headerBorder = true,
  titleTag = 'h3',
} = defineProps<{
  title?: string
  /** Match the card title to its page section depth. */
  titleTag?: 'h2' | 'h3' | 'h4'
  description?: string
  divided?: boolean
  /** 'default' = tinted bg-elevated (forms, settings). 'subtle' = translucent bg (data displays, lists). 'surface' = crisp bg-default card. */
  variant?: 'default' | 'subtle' | 'surface'
  /** Render the bottom hairline under the header. Default true. */
  headerBorder?: boolean
  /** 'xs' = tight (inline/nested). 'sm' = compact (lists, dense tables). 'md' = default. 'lg' = spacious (hero/feature cards). */
  size?: 'xs' | 'sm' | 'md' | 'lg'
  /**
   * The single sanctioned in-page contrast move: lift + tinted top bevel
   * (--elevation-emphasis) that survives the dashboard's raised→flat remap.
   * Pass a semantic tone ('error' | 'warning' | 'neutral') when the card
   * reports a non-healthy state so a primary/brand tint never frames an error.
   * Budget: at most ONE per page — two emphasis cards means neither is.
   */
  emphasis?: UiCardEmphasis
  /**
   * Drop the body padding so rows sit flush to the card edges and their
   * dividers span the full width. The rows own their inset instead — match the
   * header with `px-4 sm:px-(--density-card-padding)` so the two line up.
   */
  flush?: boolean
}>()

const slots = defineSlots<{
  default?: () => VNodeChild
  header?: () => VNodeChild
  actions?: () => VNodeChild
}>()

const EMPHASIS_ELEVATION: Record<UiCardEmphasisTone, string> = {
  primary: 'var(--elevation-emphasis)',
  error: 'var(--elevation-emphasis-error)',
  warning: 'var(--elevation-emphasis-warning)',
  neutral: 'var(--elevation-emphasis-neutral)',
}

const EMPHASIS_BORDER: Record<UiCardEmphasisTone, string> = {
  primary: 'border-primary-400/25',
  error: 'border-error/25',
  warning: 'border-warning/25',
  neutral: 'border-default',
}

// The default (md) size reads the --density-card-padding knob at sm+ so card
// density tunes centrally per context (:root / .dashboard-theme). The explicit
// sizes (xs/sm/lg) are local intent and stay fixed.
const headerClass = {
  xs: 'px-2.5 py-2',
  sm: 'px-3 sm:px-4 py-3',
  md: 'px-4 sm:px-(--density-card-padding) py-4',
  lg: 'px-6 sm:px-8 py-5',
}[size]

const bodyClass = {
  xs: 'p-2.5',
  sm: 'p-3 sm:p-4',
  md: 'p-4 sm:p-(--density-card-padding)',
  lg: 'p-6 sm:p-8',
}[size]

const bodyDividedClass = {
  xs: 'divide-y divide-[var(--ui-border)] [&>*]:p-2.5',
  sm: 'divide-y divide-[var(--ui-border)] [&>*]:p-3 [&>*]:sm:p-4',
  md: 'divide-y divide-[var(--ui-border)] [&>*]:p-4 [&>*]:sm:p-(--density-card-padding)',
  lg: 'divide-y divide-[var(--ui-border)] [&>*]:p-6 [&>*]:sm:p-8',
}[size]

// Size stays driven by the card's `size` prop (not the theme-resizing role
// tokens); only the weight routes through the .font-strong token so it tunes
// centrally with the rest of the type system.
const titleClass = {
  xs: 'text-xs font-strong text-default',
  sm: 'text-sm font-strong text-default',
  md: 'font-strong text-default',
  lg: 'text-lg font-strong text-default',
}[size]

// Figma-squircle corners. Chrome gets the native `corner-shape: squircle`
// (global.css), so `rounded-xl` (0.75rem ≈ 12px) is both the SSR shape and the
// final shape — no JS, no morph. Safari/Firefox fall back to a generated
// clip-path (clips bg + content to the squircle) plus an SVG hairline overlay
// whose stroke is `var(--ui-border)`, so it follows the curve and tracks the
// theme for free. The CSS border is hidden in that case so the clip can't
// slice it.
const RADIUS = 12
const cardRef = useTemplateRef<HTMLElement>('card')
const { width, height } = useElementSize(cardRef)
const { enabled: squircle } = useSquircleFallback()

const path = computed(() => squircle.value
  ? squircleSvgPath(width.value, height.value, { radius: RADIUS, smoothing: 0.6 })
  : '')
const emphasisTone = computed<UiCardEmphasisTone | null>(() => {
  if (!emphasis)
    return null
  return emphasis === true
    ? 'primary'
    : emphasis
})

// Emphasis shadow rides the inner card. In squircle-fallback browsers the
// clip-path swallows the ambient drop shadow (inset bevel survives the clip) —
// acceptable degradation; Chrome renders the full preset.
const cardStyle = computed(() => {
  const style: Record<string, string> = {}
  if (path.value) {
    style.clipPath = `path("${path.value}")`
    style.borderColor = 'transparent'
  }
  if (emphasisTone.value)
    style.boxShadow = EMPHASIS_ELEVATION[emphasisTone.value]
  return Object.keys(style).length
    ? style
    : undefined
})
</script>

<template>
  <div class="relative flex flex-col">
    <div
      ref="card"
      data-ui-card
      data-ui-surface="card"
      class="group/card relative overflow-hidden rounded-(--ui-card-radius) border shadow-(--ui-card-shadow) flex flex-col flex-1"
      :class="[
        emphasisTone ? EMPHASIS_BORDER[emphasisTone] : 'border-default',
        emphasisTone
          ? 'bg-(--ui-card-bg-emphasis)'
          : variant === 'surface'
            ? 'bg-default'
            : variant === 'subtle' ? 'bg-(--ui-card-bg-subtle)' : 'bg-(--ui-card-bg)',
      ]"
      :style="cardStyle"
    >
      <!-- Header slot -->
      <div v-if="slots.header" class="relative shrink-0" :class="[headerBorder ? 'border-b border-default' : 'pb-0', headerClass]">
        <slot name="header" />
      </div>
      <!-- Auto header from title/description -->
      <div v-else-if="title || slots.actions" class="relative shrink-0 flex flex-col items-stretch gap-3 sm:flex-row sm:justify-between" :class="[description ? 'sm:items-start' : 'sm:items-center', headerBorder ? 'border-b border-default' : 'pb-0', headerClass]">
        <div class="min-w-0">
          <component :is="titleTag" v-if="title" class="break-words" :class="[titleClass]">
            {{ title }}
          </component>
          <p v-if="description" class="text-sm text-muted mt-1">
            {{ description }}
          </p>
        </div>
        <div v-if="slots.actions" class="flex flex-wrap items-center justify-end gap-1 sm:shrink-0">
          <slot name="actions" />
        </div>
      </div>

      <div
        data-card-body class="relative flex-1 flex flex-col"
        :class="[flush ? '' : divided ? bodyDividedClass : bodyClass]"
      >
        <slot />
      </div>
    </div>

    <!-- Squircle hairline border (fallback browsers only). Stroke reads the
         live token so it tracks the theme; non-scaling so it stays 1px. -->
    <svg
      v-if="path"
      class="pointer-events-none absolute inset-0 size-full"
      :viewBox="`0 0 ${width} ${height}`"
      preserveAspectRatio="none"
      aria-hidden="true"
    >
      <path
        :d="path"
        fill="none"
        stroke-width="1"
        vector-effect="non-scaling-stroke"
        style="stroke: var(--ui-border)"
      />
    </svg>
  </div>
</template>
