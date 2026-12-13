<script setup lang="ts">
const props = withDefaults(defineProps<{
  score: number | null
  size?: 'sm' | 'md' | 'lg'
  label?: string
}>(), {
  size: 'md',
})

const { scoreToRingColor, scoreToLabel } = createScoreColorHelpers()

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

const color = computed(() => scoreToRingColor(props.score))
const percent = computed(() => (props.score === null
  ? 0
  : Math.round(props.score * 100)))
</script>

<template>
  <div class="relative inline-flex items-center justify-center">
    <UiProgressCircle
      :percent="percent"
      :size="dimensions"
      :stroke-size="strokeWidth"
      :color="color"
      rounded
      :label="label"
    />
    <span
      class="absolute font-bold tabular-nums"
      :class="fontSize"
      :style="{ color }"
    >
      {{ scoreToLabel(score) }}
    </span>
  </div>
</template>
