<script setup lang="ts">
import type { UiTableCellProps, UiTableSize } from '../../shared/table'
import { computed } from 'vue'
import { uiTableCellSizeClass, uiTableVisibleFromClass } from '../../shared/table'

const {
  align = 'left',
  size = 'md',
  noPadding = false,
  numeric = false,
  rowHeader = false,
  visibleFrom,
  colspan,
  title,
} = defineProps<UiTableCellProps & {
  size?: UiTableSize
  noPadding?: boolean
  rowHeader?: boolean
  /** Columns this cell spans, e.g. a full-width note row. */
  colspan?: number | string
  /** Native tooltip, e.g. the full value behind a truncated cell. */
  title?: string
}>()

const resolvedAlign = computed(() => numeric ? 'right' : align)
const textAlign = computed(() => resolvedAlign.value === 'right'
  ? 'text-right'
  : resolvedAlign.value === 'center'
    ? 'text-center'
    : 'text-left')
const padClass = computed(() => noPadding ? '' : 'px-3')
</script>

<template>
  <component
    :is="rowHeader ? 'th' : 'td'"
    :scope="rowHeader ? 'row' : undefined"
    :colspan="colspan"
    :title="title"
    class="ui-table-cell font-normal text-default relative"
    :class="[
      uiTableCellSizeClass[size],
      padClass,
      textAlign,
      numeric ? 'tabular-nums' : '',
      visibleFrom ? uiTableVisibleFromClass[visibleFrom] : '',
    ]"
  >
    <slot />
  </component>
</template>
