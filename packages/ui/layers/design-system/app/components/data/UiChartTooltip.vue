<script lang="ts" setup>
import type { MotionValue } from 'motion-v'
import type { ChartTooltipPlacement } from '../../composables/useChartHover'
import { motion } from 'motion-v'
import { onBeforeUnmount, onMounted, ref, watch } from 'vue'
// Single floating readout for time-series chart hover. Anchored to the cursor
// position (spring-tracked x + y), sitting above or below depending on
// available room, or beside it on a plot too short to hold it. Teleported to
// `body` over a 0x0 in-flow anchor so `overflow-hidden` cards and group frames
// never clip the tooltip when it extends past the chart bounds. Uses the shared
// overlay chrome (`.ui-popover-content` + `--ui-overlay-bg`, falling back to `--ui-bg`) so it reads as a solid
// raised card in both light/dark — the metric rows consumers pass in use the
// standard text tokens (text-muted / text-default / text-dimmed), which only
// stay legible on a non-inverted surface. No companion crosshair pill, no
// chart-edge pinning.
//
// Position decomposition:
//   - In-flow 0x0 anchor: marks the chart wrapper's `(0, 0)` origin in the
//     viewport.
//   - Fixed portal wrapper: translates to the anchor's viewport `(left, top)`
//     and mirrors `.dashboard-theme` when the chart sits inside one.
//   - Outer motion.div: spring-tracked translate to cursor (x, y) in chart
//     coordinates. Acts as the anchor point.
//   - Inner div: applies `-translate-x-1/2` (centre horizontally on cursor)
//     plus `-translate-y-full -mt-3` (anchor bottom edge above cursor) or
//     `mt-3` (anchor top edge below cursor) based on `placement`. Left and
//     right centre the card on the anchor row beside the cursor.
//
// Slots:
//   #header  — optional badge row (e.g. GSC's "Estimated")
//   default  — metric rows; `UiChartTooltipRow` draws the shared row
//              (line key, value, series name), the same row the Unovis
//              readouts render through `utils/chartTooltip.ts`
//   #footer  — optional comparison-date strip

const props = defineProps<{
  x: MotionValue<number>
  y: MotionValue<number>
  visible: boolean
  /** Date label always rendered on the leading row. */
  label: string
  /** Which side of the cursor the tooltip sits on. */
  placement?: ChartTooltipPlacement
}>()

// Side offsets for each placement. Above and below centre the card on the
// cursor; left and right centre it on the anchor row.
const PLACEMENT_CLASS: Record<ChartTooltipPlacement, string> = {
  above: '-translate-x-1/2 -translate-y-full -mt-3',
  below: '-translate-x-1/2 mt-3',
  left: '-translate-x-full -translate-y-1/2 -ml-3.5',
  right: '-translate-y-1/2 ml-3.5',
}

const anchorRef = ref<HTMLElement | null>(null)
const mounted = ref(false)
const origin = ref({ x: 0, y: 0 })
const inDashboardTheme = ref(false)

function syncOrigin() {
  const el = anchorRef.value
  if (!el)
    return
  const rect = el.getBoundingClientRect()
  if (rect.left !== origin.value.x || rect.top !== origin.value.y)
    origin.value = { x: rect.left, y: rect.top }
  inDashboardTheme.value = Boolean(el.closest('.dashboard-theme'))
}

let listening = false
function setViewportListeners(active: boolean) {
  if (!import.meta.client || active === listening)
    return
  listening = active
  if (active) {
    window.addEventListener('scroll', syncOrigin, { capture: true, passive: true })
    window.addEventListener('resize', syncOrigin, { passive: true })
  }
  else {
    window.removeEventListener('scroll', syncOrigin, true)
    window.removeEventListener('resize', syncOrigin)
  }
}

onMounted(() => {
  mounted.value = true
  syncOrigin()
  if (props.visible)
    setViewportListeners(true)
})

watch(() => [props.visible, props.label] as const, ([visible]) => {
  if (visible) {
    syncOrigin()
    setViewportListeners(true)
  }
  else {
    setViewportListeners(false)
  }
})

onBeforeUnmount(() => {
  setViewportListeners(false)
})
</script>

<template>
  <!-- Marks the chart wrapper's viewport origin for the teleported readout. -->
  <span
    ref="anchorRef"
    data-chart-tooltip-anchor
    class="pointer-events-none absolute top-0 left-0 size-0"
    aria-hidden="true"
  />
  <!-- One element for the whole hover, teleported to `body` so card and group
       `overflow-hidden` bounds never clip it. It fades in with CSS, hides at
       once and never unmounts, so a hidden tooltip can never stay behind half
       faded on the plot, or flash empty rows as its data clears. -->
  <Teleport v-if="mounted" to="body">
    <div
      class="pointer-events-none fixed top-0 left-0 z-50"
      :class="inDashboardTheme && 'dashboard-theme'"
      :style="{ transform: `translate3d(${origin.x}px, ${origin.y}px, 0)` }"
    >
      <motion.div
        :style="{ x, y }"
        class="absolute top-0 left-0 w-max pointer-events-none"
        :class="visible ? 'opacity-100 visible transition-opacity duration-100 ease-out motion-reduce:transition-none' : 'opacity-0 invisible'"
        :aria-hidden="visible ? undefined : 'true'"
        data-chart-tooltip
        :data-visible="visible || undefined"
      >
        <div
          class="ui-popover-content min-w-[120px] max-w-[280px] rounded-md bg-[var(--ui-overlay-bg,var(--ui-bg))] text-default ring ring-default transition-transform duration-150 ease-out motion-reduce:transition-none"
          :class="PLACEMENT_CLASS[placement ?? 'above']"
        >
          <div
            v-if="$slots.header"
            class="px-2 pt-1.5 pb-1 border-b border-muted flex items-center gap-2"
          >
            <slot name="header" />
          </div>
          <!-- 12px floor: the readout is the only statement of these values. -->
          <div class="px-2 py-1.5 flex flex-col gap-1 whitespace-nowrap text-xs tabular-nums">
            <span class="text-muted">{{ label }}</span>
            <div v-if="$slots.default" class="flex flex-col gap-0.5">
              <slot />
            </div>
          </div>
          <div
            v-if="$slots.footer"
            class="px-2 pt-1 pb-1.5 border-t border-muted flex items-center justify-between gap-2 text-xs"
          >
            <slot name="footer" />
          </div>
        </div>
      </motion.div>
    </div>
  </Teleport>
</template>
