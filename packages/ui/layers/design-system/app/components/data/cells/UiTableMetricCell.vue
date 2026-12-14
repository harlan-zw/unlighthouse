<script setup lang="ts">
import { computed } from 'vue'

type Status = 'good' | 'ni' | 'poor' | 'neutral'
type Indicator = 'text' | 'dot' | 'ring'

const {
  value,
  display,
  status = 'neutral',
  indicator = 'text',
  muted = false,
  align = 'right',
} = defineProps<{
  value: number | null | undefined
  /** Pre-formatted display string. If omitted, value is rendered as-is via String(). */
  display?: string | null
  /** Optional status colour token (e.g. CWV good/needs-improvement/poor). */
  status?: Status
  /**
   * Visual encoding for `ni` and `poor` states:
   * - `text`: colours the numeral directly
   * - `dot`: neutral ink numeral + 6px leading status dot; `good` recedes to `text-muted`
   * - `ring`: neutral ink numeral + 14px SVG score arc (for 0-100 scores)
   */
  indicator?: Indicator
  /** Render in muted secondary tone (e.g. impressions vs primary clicks). */
  muted?: boolean
  align?: 'left' | 'center' | 'right'
}>()

const isNullish = computed(() => value == null || display === null)

const statusClass: Record<Status, string> = {
  good: '',
  ni: 'text-warning',
  poor: 'text-error',
  neutral: '',
}

const dotClass: Record<Status, string> = {
  good: '',
  ni: 'bg-warning',
  poor: 'bg-error',
  neutral: '',
}

const ringStrokeClass: Record<Status, string> = {
  good: 'stroke-[var(--ui-border-accented)]',
  ni: 'stroke-warning',
  poor: 'stroke-error',
  neutral: 'stroke-[var(--ui-border-accented)]',
}

const statusLabel: Record<Status, string | undefined> = {
  good: 'Good',
  ni: 'Needs improvement',
  poor: 'Poor',
  neutral: undefined,
}

const alignClass = computed(() => align === 'right'
  ? 'justify-end'
  : align === 'center'
    ? 'justify-center'
    : 'justify-start')

const formatted = computed(() => display ?? (value == null
  ? ''
  : String(value)))

const ariaLabel = computed(() => {
  const label = statusLabel[status]
  if (!label || !formatted.value)
    return undefined
  return `${formatted.value}, ${label}`
})

const numeralClass = computed(() => {
  if (indicator === 'text') {
    return [
      statusClass[status],
      muted && status === 'neutral'
        ? 'text-muted'
        : 'font-medium',
    ]
  }
  if (status === 'ni' || status === 'poor')
    return 'font-semibold text-highlighted'
  if (status === 'good')
    return 'font-normal text-muted'
  return muted ? 'text-muted' : 'font-medium text-default'
})

const ringCircumference = 2 * Math.PI * 5
const ringDashOffset = computed(() => {
  const clamped = Math.max(0, Math.min(100, Number(value ?? 0)))
  return ringCircumference * (1 - clamped / 100)
})
</script>

<template>
  <div
    class="flex"
    :class="[$slots.trend ? 'flex-col items-stretch gap-1' : 'items-center gap-1.5', alignClass]"
  >
    <UiTableDash v-if="isNullish" />
    <span
      v-else
      class="inline-flex items-center gap-1.5 numerals-display text-sm"
      :aria-label="ariaLabel"
    >
      <span
        v-if="indicator === 'dot' && (status === 'ni' || status === 'poor')"
        class="size-1.5 shrink-0 rounded-full"
        :class="dotClass[status]"
        aria-hidden="true"
      />
      <svg
        v-else-if="indicator === 'ring'"
        viewBox="0 0 14 14"
        class="size-3.5 shrink-0 -rotate-90"
        aria-hidden="true"
      >
        <circle cx="7" cy="7" r="5" fill="none" stroke-width="1.75" class="stroke-[var(--ui-border)]" />
        <circle
          cx="7"
          cy="7"
          r="5"
          fill="none"
          stroke-width="1.75"
          stroke-linecap="round"
          :class="ringStrokeClass[status]"
          :stroke-dasharray="ringCircumference"
          :stroke-dashoffset="ringDashOffset"
        />
      </svg>
      <span :class="numeralClass">{{ formatted }}</span>
    </span>
    <slot v-if="!isNullish" name="trend" />
    <slot v-if="!isNullish" name="after" />
  </div>
</template>
