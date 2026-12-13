<script setup lang="ts">
import { computed } from 'vue'
import { calcTrendPercent } from '../../../composables/formatting'

const {
  current,
  previous,
  inverted = false,
  size = '2xs',
  align = 'right',
} = defineProps<{
  current: number | null | undefined
  previous: number | null | undefined
  /** When true, a decrease is treated as positive (e.g. position ranking). */
  inverted?: boolean
  size?: '2xs' | 'xs' | 'sm'
  align?: 'left' | 'center' | 'right'
}>()

// Raw change only. UiTrend owns the `inverted` handling, so flipping the sign
// here too would point the number against its own arrow and colour. A rise
// from 0 has no percent: it is new, which a dash ("no data") hid.
const change = computed<{ _tag: 'Missing' } | { _tag: 'New' } | { _tag: 'Percent', value: number }>(() => {
  if (current == null || previous == null)
    return { _tag: 'Missing' }
  if (previous === 0) {
    return current > 0
      ? { _tag: 'New' }
      : { _tag: 'Missing' }
  }
  return {
    _tag: 'Percent',
    value: calcTrendPercent(current, previous),
  }
})

const alignClass = computed(() => align === 'right'
  ? 'justify-end'
  : align === 'center'
    ? 'justify-center'
    : 'justify-start')
</script>

<template>
  <div class="flex items-center" :class="alignClass">
    <UiTableDash v-if="change._tag === 'Missing'" />
    <UiTrend v-else-if="change._tag === 'New'" is-new :size="size" />
    <UiTrend v-else :value="change.value" format="percent" :inverted="inverted" :size="size" />
  </div>
</template>
