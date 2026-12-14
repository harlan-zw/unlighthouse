<script lang="ts" setup>
import type { MotionValue } from 'motion-v'
import type { ChartBrushRange } from '../../composables/useChartBrush'
import type { ChartTooltipPlacement } from '../../composables/useChartHover'
import type { ChartAnnotation, ChartAnnotationOptions } from '../../utils/chartAnnotations'
import { computed, ref, watch } from 'vue'
import { ANNOTATION_TONE_CLASS, annotationsOnDay } from '../../utils/chartAnnotations'

// Bundles the chart's hover tooltip + brush selection overlay into one tag, and
// (opt-in) the annotation marker overlay + same-day annotations inside the
// tooltip. Card owns the wrap div + ref binding (the brush composable's `wrapRef`
// doesn't survive being passed through a child); this just consolidates the
// overlay calls + their prop wiring.
//
// Tooltip anchors to the cursor (spring-tracked) — see UiChartTooltip. Markers
// render via UiChartAnnotations (shared with non-frame charts); both require the
// host wrap to be `position: relative` with zero horizontal margin (wrap width
// == plot x-span) so the CSS left-percentage maps to the right screen position.

const props = defineProps<{
  // --- brush state (useChartBrush) ---
  dragRange: ChartBrushRange | null
  selectionLeft: number
  selectionWidth: number
  // --- hover state (useChartHover) ---
  tooltipVisible: boolean
  cardSpring: MotionValue<number>
  cursorYSpring: MotionValue<number>
  placement?: ChartTooltipPlacement
  /** Label shown on the leading row of the tooltip (typically the hovered date). */
  hoverLabel: string
  /**
   * Optional event annotations rendered as thin vertical marker lines + a dot at
   * the bottom of the plot area. Default [] — no change to existing charts (opt-in).
   * Requires `xDomain` to resolve pixel positions. When `xDomain` is absent,
   * annotations are silently skipped.
   */
  annotations?: ChartAnnotation[]
  /** Marker presentation shared by single and stacked annotation popovers. */
  annotationOptions?: ChartAnnotationOptions
  /**
   * The visible x range [min, max] of the chart. Pass Date objects, ISO strings,
   * or epoch-ms numbers. Used to convert each annotation's `x` value to a CSS
   * left-percentage. Required when `annotations` are provided.
   */
  xDomain?: [Date | string | number, Date | string | number]
  /**
   * The currently-hovered x value (the day the crosshair is on). When it lands on
   * a day that carries annotations, those annotations are surfaced inside the
   * hover tooltip (a tone dot + label) so the marker isn't a hover-only native
   * title. Pass the hovered datum's date; omit to keep annotations marker-only.
   */
  hoverX?: Date | string | number | null
  /** Hide vertical annotation hairlines at rest; reveal on hover/scrub (compact portfolio cards). */
  quietAnnotations?: boolean
  /** Optional synchronized crosshair left percentage (`0..100`) driven by a sibling fleet card. */
  syncedCrosshairPct?: number | null
}>()

const emit = defineEmits<{
  /** Forwarded from the marker overlay: a user-editable annotation was activated. */
  annotationEdit: [annotation: ChartAnnotation]
}>()

const annotationInteracting = ref(false)
// A marker re-keyed under the pointer never sends its leave event, so the
// flag clears whenever the hover ends too. Else one stale flag hides every
// later tooltip on this chart.
watch(() => props.tooltipVisible, (visible) => {
  if (!visible)
    annotationInteracting.value = false
})

/** Annotations on the hovered day — surfaced inside the tooltip (dot + label). */
const tooltipAnnotations = computed(() =>
  annotationsOnDay(props.annotations ?? [], props.hoverX).map((ann, id) => ({
    id,
    label: ann.label,
    description: ann.description,
    toneClass: ANNOTATION_TONE_CLASS[ann.tone ?? 'neutral'],
  })),
)
</script>

<template>
  <ClientOnly>
    <UiChartTooltip
      :x="cardSpring"
      :y="cursorYSpring"
      :visible="tooltipVisible && !annotationInteracting"
      :placement="placement"
      :label="hoverLabel"
    >
      <template v-if="$slots['tooltip-header']" #header>
        <slot name="tooltip-header" />
      </template>
      <slot name="tooltip-rows" />
      <!-- Annotations on the hovered day: a tone dot + label, separated from the
           metric rows. Dot carries the semantic tone, label stays neutral text
           (color-budget: colored dot + neutral text). -->
      <div v-if="tooltipAnnotations.length" class="mt-1.5 pt-1.5 border-t border-default space-y-1">
        <div v-for="ann in tooltipAnnotations" :key="ann.id" class="grid grid-cols-[auto_minmax(0,1fr)] gap-x-1.5">
          <span :class="ann.toneClass" class="size-1.5 rounded-full shrink-0 mt-1" aria-hidden="true" />
          <div class="min-w-0">
            <p class="text-sm font-medium text-default truncate">
              {{ ann.label }}
            </p>
            <p v-if="ann.description" class="text-sm text-muted mt-0.5">
              {{ ann.description }}
            </p>
          </div>
        </div>
      </div>
      <template v-if="$slots['tooltip-footer']" #footer>
        <slot name="tooltip-footer" />
      </template>
    </UiChartTooltip>

    <UiChartBrushOverlay
      :drag-range="dragRange"
      :selection-left="selectionLeft"
      :selection-width="selectionWidth"
    />

    <!-- Synchronized crosshair hairline mirrored from a sibling card in the fleet. -->
    <div
      v-if="syncedCrosshairPct != null"
      aria-hidden="true"
      class="pointer-events-none absolute top-0 bottom-(--ui-chart-axis-band) z-[4] w-px opacity-70"
      :style="{ left: `${syncedCrosshairPct}%`, backgroundColor: 'var(--ui-border-accented)' }"
    />

    <!-- Annotation markers (thin vertical lines + dots) — shared overlay. -->
    <UiChartAnnotations
      :annotations="annotations"
      :x-domain="xDomain"
      :options="annotationOptions"
      :quiet-lines="quietAnnotations"
      :active-x="hoverX"
      @edit="emit('annotationEdit', $event)"
      @interaction-change="annotationInteracting = $event"
    />
  </ClientOnly>
</template>
