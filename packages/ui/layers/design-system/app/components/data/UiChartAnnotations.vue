<script lang="ts" setup>
import type { ChartAnnotation, ChartAnnotationOptions } from '../../utils/chartAnnotations'
import { computed, ref } from 'vue'
import { safeHttpHref } from '../../../shared/utils/urls'
import { annotationIconPreview, annotationsOnDay, DEFAULT_ANNOTATION_ICON_LIMIT, resolveAnnotationMarkerGroups, toChartDayKey } from '../../utils/chartAnnotations'

// Annotation marker overlay: thin vertical lines + interactive dots at specific
// x-positions, for any time-series chart. Extracted from UiChartFrame so charts
// that compose unovis directly (CWV, indexing) get the same markers without
// adopting the whole tooltip/brush frame.
//
// Same-day annotations collapse into ONE marker. Every marker opens the same
// click/keyboard popover, so interactive source and edit actions never depend
// on hover. Up to three item icons preview the stack beside the marker dot;
// remaining items collapse into a +N count.
//
// Positioning: drop this INSIDE the chart's plot wrap (the element whose box is
// `position: relative` and whose width == the plot x-span, i.e. a chart drawn
// with zero horizontal margin). Each marker is `position: absolute` with a CSS
// left-percentage; `width: 0` so it never affects layout, `-translate-x-1/2` to
// centre on the anchor. The marker stops at `--ui-chart-axis-band`, the shared
// x-axis label band, so it meets the baseline on every chart.

const { annotations, xDomain, options, quietLines = false, activeX = null } = defineProps<{
  /** Event annotations. Empty/undefined renders nothing. */
  annotations?: ChartAnnotation[]
  /** Visible x range [min, max] (Date | ISO string | epoch-ms). Required to position. */
  xDomain?: [Date | string | number, Date | string | number]
  /** Marker presentation. Icon previews are capped at three by type. */
  options?: ChartAnnotationOptions
  /** Hide vertical marker hairlines at rest and reveal only on marker hover or matching `activeX`. */
  quietLines?: boolean
  /** Currently hovered/scrubbed x value (reveals matching marker hairline when `quietLines` is true). */
  activeX?: Date | string | number | null
}>()

const emit = defineEmits<{
  /** Activation of a marker carrying a user-editable annotation. */
  edit: [annotation: ChartAnnotation]
  /** Whether the pointer is currently over a marker trigger. */
  interactionChange: [active: boolean]
}>()
const hoveredMarkerId = ref<string | null>(null)
const maxIcons = computed(() => options?.maxIcons ?? DEFAULT_ANNOTATION_ICON_LIMIT)
const small = computed(() => options?.size === 'sm')
const markers = computed(() => resolveAnnotationMarkerGroups(annotations, xDomain, { minGapPct: options?.minGapPct }).map(marker => ({
  ...marker,
  iconPreview: annotationIconPreview(marker.items, marker.count > 1
    ? Math.min(maxIcons.value, 2) as 0 | 1 | 2
    : maxIcons.value),
})))

// Under dense annotation streams (e.g. dozens of releases across 90 days),
// drawing every vertical hairline turns the plot into a striped cage. Hide
// neutral hairlines at rest and reveal them on hover/scrub while keeping
// high-signal markers (Google updates, custom notes) visible.
const isDense = computed(() => markers.value.length > 8)

function isLineVisible(marker: { id: string, priority: boolean, items: ChartAnnotation[] }): boolean {
  if (hoveredMarkerId.value === marker.id)
    return true
  if (activeX != null && annotationsOnDay(marker.items, activeX).length > 0)
    return true
  if (quietLines)
    return false
  if (isDense.value && !marker.priority)
    return false
  return true
}

const shortDateFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', timeZone: 'UTC' })

function formatDayKey(day: string | null | undefined): string {
  if (!day || !/^\d{4}-\d{2}-\d{2}$/.test(day))
    return ''
  return shortDateFmt.format(new Date(`${day}T00:00:00Z`))
}

function clusterHeading(marker: { count: number, days: string[] }): string {
  const base = marker.count === 1
    ? 'Annotation'
    : `${marker.count} annotations`
  if (marker.days.length === 1) {
    const label = formatDayKey(marker.days[0])
    return label
      ? `${base} · ${label}`
      : base
  }
  const first = formatDayKey(marker.days[0])
  const last = formatDayKey(marker.days.at(-1))
  return first && last
    ? `${base} · ${first} – ${last}`
    : base
}

function itemDayLabel(item: ChartAnnotation): string {
  return formatDayKey(item.dayKey ?? toChartDayKey(item.x))
}

function editItem(item: ChartAnnotation, close?: () => void) {
  emit('edit', item)
  close?.()
}

function markerAriaLabel(items: ChartAnnotation[]): string {
  if (items.length <= 3) {
    return items.map(item => item.description
      ? `${item.label}. ${item.description}`
      : item.label).join('; ')
  }
  const head = items.slice(0, 2).map(item => item.label).join('; ')
  return `${items.length} annotations: ${head}, and ${items.length - 2} more`
}

function itemIcon(item: ChartAnnotation): string {
  return item.icon ?? (item.editable ? 'edit' : 'note')
}
</script>

<template>
  <div
    v-for="m in markers"
    :key="m.id"
    class="absolute top-0 bottom-(--ui-chart-axis-band) z-[5] pointer-events-none w-0"
    :style="{ left: m.leftPct }"
  >
    <!-- Thin 1px vertical marker line centred on the anchor point. -->
    <div
      class="absolute inset-y-0 w-px -translate-x-1/2 transition-opacity duration-150"
      :class="[m.toneClass, isLineVisible(m) ? 'opacity-50' : 'opacity-0']"
      aria-hidden="true"
    />
    <UiPopover :content="{ side: 'top', align: 'center' }">
      <button
        type="button"
        data-annotation-marker
        class="group absolute -bottom-4.5 h-11 min-w-11 -translate-x-1/2 pointer-events-auto rounded-full grid place-items-center cursor-pointer active:scale-[0.97] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
        :aria-label="markerAriaLabel(m.items)"
        :title="`${clusterHeading(m)}: ${markerAriaLabel(m.items)}`"
        @pointerenter.stop="hoveredMarkerId = m.id; emit('interactionChange', true)"
        @pointerleave.stop="hoveredMarkerId = null; emit('interactionChange', false)"
        @focus="hoveredMarkerId = m.id"
        @blur="hoveredMarkerId = null"
        @pointerdown.stop
        @pointermove.stop
        @mousemove.stop
        @click.stop
      >
        <span
          v-if="m.iconPreview.visible.length || m.iconPreview.overflowCount"
          data-annotation-icon-preview
          class="inline-flex items-center justify-center gap-0.5 rounded-full bg-default ring-1 shadow-xs transition-[transform,box-shadow,color] duration-100 group-hover:scale-105 group-hover:ring-primary group-hover:text-default text-muted"
          :class="[
            small ? 'h-3.5' : 'h-5',
            m.count > 1 ? (small ? 'px-1' : 'px-1.5') : (small ? 'w-3.5' : 'w-5'),
            m.priority ? 'ring-accented text-default' : 'ring-default',
          ]"
          aria-hidden="true"
        >
          <span
            v-for="(item, index) in m.iconPreview.visible"
            :key="item.id ?? index"
            data-annotation-icon
            class="inline-flex items-center justify-center shrink-0"
          >
            <UiIcon :name="itemIcon(item)" :class="small ? 'size-2' : 'size-2.5'" />
          </span>
          <span
            v-if="m.iconPreview.overflowCount"
            data-annotation-overflow
            class="font-mono text-[9.5px] font-medium leading-none tabular-nums text-muted group-hover:text-default"
          >
            {{ m.iconPreview.uniformIcon ? m.count : `+${m.iconPreview.overflowCount}` }}
          </span>
        </span>
        <span
          v-else
          class="size-1.5 transition-transform duration-100 group-hover:scale-125 group-hover:ring-2 group-hover:ring-primary"
          :class="[m.toneClass, m.editable ? 'rounded-[2px]' : 'rounded-full']"
          aria-hidden="true"
        />
      </button>
      <template #panel="{ close }">
        <div data-annotation-popover-panel class="w-96 max-w-[calc(100vw-2rem)] p-4">
          <p class="pb-3 text-xs font-medium text-muted">
            {{ clusterHeading(m) }}
          </p>
          <div class="max-h-80 overflow-y-auto -mr-2 pr-2 divide-y divide-default">
            <div
              v-for="(item, i) in m.items"
              :key="item.id ?? i"
              class="grid grid-cols-[1.25rem_minmax(0,1fr)_auto] items-start gap-x-3 gap-y-1 py-3 first:pt-0 last:pb-0"
            >
              <span class="mt-0.5 size-5 rounded-full bg-default ring-1 ring-default grid place-items-center text-muted" aria-hidden="true">
                <UiIcon :name="itemIcon(item)" class="size-3" />
              </span>
              <div class="min-w-0">
                <button
                  v-if="item.editable"
                  type="button"
                  class="min-h-11 min-w-0 text-left text-sm font-semibold leading-5 text-default hover:text-primary sm:min-h-0"
                  @click="editItem(item, close)"
                >
                  {{ item.label }}
                </button>
                <p v-else class="min-w-0 text-sm font-semibold leading-5 text-default">
                  {{ item.label }}
                </p>
                <p v-if="m.days.length > 1 && itemDayLabel(item)" class="text-mini text-dimmed">
                  {{ itemDayLabel(item) }}
                </p>
              </div>
              <a
                v-if="safeHttpHref(item.href)"
                :href="safeHttpHref(item.href)"
                target="_blank"
                rel="noopener noreferrer"
                class="size-11 -my-3 shrink-0 rounded-md grid place-items-center text-muted hover:text-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary sm:-my-1 sm:size-7"
                :aria-label="`Open source for ${item.label}`"
              >
                <UiIcon name="arrow-up-right" class="size-4" aria-hidden="true" />
              </a>
              <p v-if="item.description" class="col-start-2 col-end-4 text-sm leading-5 text-muted">
                {{ item.description }}
              </p>
              <img
                v-if="item.image"
                :src="item.image.src"
                :alt="item.image.alt"
                loading="lazy"
                width="1600"
                height="800"
                class="col-start-2 col-end-4 mt-1 aspect-[2/1] w-full rounded-md object-cover object-top ring-1 ring-default"
              >
            </div>
          </div>
        </div>
      </template>
    </UiPopover>
  </div>
</template>
