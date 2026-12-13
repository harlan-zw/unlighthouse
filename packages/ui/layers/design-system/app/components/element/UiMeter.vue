<script setup lang="ts">
import { computed } from 'vue'

// A value against a known range: a quota (Crawl limit), a length budget
// (title characters) or task progress (URLs inspected). The consumer decides
// what the value means and passes its tone; the meter only draws it, so a
// threshold rule lives once, next to its domain, not in every bar's classes.

export type MeterTone = 'neutral' | 'primary' | 'success' | 'warning' | 'error'

const {
  value,
  max,
  min = 0,
  threshold,
  tone = 'primary',
  size = 'sm',
  label,
  valueText,
  progress = false,
} = defineProps<{
  value: number
  max: number
  min?: number
  /** Draws a tick at this value, such as a limit inside a longer track. */
  threshold?: number
  tone?: MeterTone
  /** `xs` is a 3px hairline, `sm` 4px, `md` 8px. */
  size?: 'xs' | 'sm' | 'md'
  /** Accessible name. */
  label: string
  /** Spoken value, such as "52 of 60 characters". Defaults to the number. */
  valueText?: string
  /** Task progress (role `progressbar`) instead of a measurement (role `meter`). */
  progress?: boolean
}>()

const span = computed(() => Number.isFinite(max - min) && max > min
  ? max - min
  : 0)
const clamped = computed(() => {
  const v = Number.isFinite(value)
    ? value
    : min
  return Math.min(max, Math.max(min, v))
})
const percent = computed(() => span.value
  ? ((clamped.value - min) / span.value) * 100
  : 0)
const thresholdPercent = computed(() => threshold != null && span.value && threshold > min && threshold < max
  ? ((threshold - min) / span.value) * 100
  : null)

const FILL: Record<MeterTone, string> = {
  neutral: 'bg-[var(--ui-text-dimmed)]',
  primary: 'bg-primary',
  success: 'bg-success',
  warning: 'bg-warning',
  error: 'bg-error',
}
const HEIGHT = { xs: 'h-[3px]', sm: 'h-1', md: 'h-2' } as const
</script>

<template>
  <div
    data-ui="UiMeter"
    :data-tone="tone"
    :role="progress ? 'progressbar' : 'meter'"
    :aria-label="label"
    :aria-valuemin="min"
    :aria-valuemax="max"
    :aria-valuenow="clamped"
    :aria-valuetext="valueText"
    class="relative overflow-hidden rounded-full bg-accented"
    :class="HEIGHT[size]"
  >
    <div
      class="h-full rounded-full transition-[width] duration-200 motion-reduce:transition-none"
      :class="FILL[tone]"
      :style="{ width: `${percent}%` }"
    />
    <span
      v-if="thresholdPercent != null"
      aria-hidden="true"
      class="absolute inset-y-0 w-px bg-[var(--ui-text-muted)]"
      :style="{ left: `${thresholdPercent}%` }"
    />
  </div>
</template>
