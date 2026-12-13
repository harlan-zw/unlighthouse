<script lang="ts" setup>
// One series row in a chart readout: a 2px line key in the series colour, the
// value in strong ink, then the series name. `previous` adds the comparison
// line under it with a dashed key. Mirrors `renderChartTooltip`
// (utils/chartTooltip.ts), which the Unovis readouts render as HTML, so a hover
// reads the same on every chart.

const { color, label, value, detail, previous, previousLabel = 'Previous period' } = defineProps<{
  /** Series colour, any CSS colour. */
  color: string
  /** Series name. */
  label: string
  /** The formatted value. */
  value: string
  /** Secondary text after the name, such as a share of the total. */
  detail?: string
  /** The formatted previous-period value. */
  previous?: string
  /** Names the previous-period line. */
  previousLabel?: string
}>()
</script>

<template>
  <div data-ui="UiChartTooltipRow" class="grid grid-cols-[12px_auto_minmax(0,1fr)] items-center gap-x-1.5 gap-y-0.5 text-xs tabular-nums">
    <span class="h-0.5 w-3 rounded-full" :style="{ background: color }" aria-hidden="true" />
    <span class="text-right font-semibold text-highlighted">{{ value }}</span>
    <span class="min-w-0 truncate text-muted">
      {{ label }}<span v-if="detail" class="ml-1 text-dimmed">{{ detail }}</span>
    </span>
    <template v-if="previous != null">
      <span class="w-3 border-t-2 border-dashed opacity-50" :style="{ borderColor: color }" aria-hidden="true" />
      <span class="text-right text-muted">{{ previous }}</span>
      <span class="min-w-0 truncate text-dimmed">{{ previousLabel }}</span>
    </template>
  </div>
</template>
