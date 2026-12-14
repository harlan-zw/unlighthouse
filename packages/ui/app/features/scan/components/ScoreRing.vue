<script setup lang="ts">
import { restrainedScoreColor, restrainedScoreFillColor } from '~/features/scan/score-restraint'
import { scoreBand } from '~/utils/scoring'

const props = withDefaults(defineProps<{
  score: number | null
  size?: 'sm' | 'md' | 'lg'
  label?: string
}>(), {
  size: 'md',
})

const dimensions = computed(() => {
  const map = { sm: 40, md: 64, lg: 96 }
  return map[props.size]
})

const strokeWidth = computed(() => {
  const map = { sm: 3, md: 4, lg: 5 }
  return map[props.size]
})

const fontSize = computed(() => {
  const map = { sm: 'text-xs', md: 'text-lg', lg: 'text-2xl' }
  return map[props.size]
})

const ringColor = computed(() => restrainedScoreFillColor(props.score))
const textColorClass = computed(() => restrainedScoreColor(props.score))
const percent = computed(() => (props.score === null
  ? 0
  : Math.round(props.score * 100)))
const scoreDisplay = computed(() => (props.score === null
  ? '—'
  : String(percent.value)))
const accessibleLabel = computed(() => {
  if (props.label)
    return props.label
  if (props.score === null)
    return 'No score'
  const band = scoreBand(props.score)
  const word = band === 'good'
    ? 'passing'
    : band === 'average'
      ? 'needs work'
      : 'poor'
  return `${percent.value}, ${word}`
})
</script>

<template>
  <div class="relative inline-flex items-center justify-center">
    <UiProgressCircle
      :percent="percent"
      :size="dimensions"
      :stroke-size="strokeWidth"
      :color="ringColor"
      rounded
      :label="accessibleLabel"
    />
    <span
      class="numerals-display absolute font-bold tabular-nums"
      :class="[fontSize, textColorClass]"
      aria-hidden="true"
    >
      {{ scoreDisplay }}
    </span>
  </div>
</template>
