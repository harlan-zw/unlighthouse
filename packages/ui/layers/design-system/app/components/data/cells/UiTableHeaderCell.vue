<script setup lang="ts" generic="T extends object">
import type { Header } from '@tanstack/vue-table'
import type { UiTableColumn, UiTableFeatures } from '../../../shared/table'
import { FlexRender } from '@tanstack/vue-table'
import { computed } from 'vue'

const { header, sortDirection, nextSortDirection } = defineProps<{
  header: Header<UiTableFeatures, T, unknown>
  sortDirection: 'asc' | 'desc' | false
  /**
   * What the next click does. The `th` carries the current sort in
   * `aria-sort`; this tells a screen reader what pressing the button changes.
   * Undefined when the caller owns the sort cycle.
   */
  nextSortDirection?: 'asc' | 'desc' | false
}>()

const emit = defineEmits<{ sort: [columnId: string] }>()

const nextSortLabel = computed(() => {
  if (nextSortDirection === undefined)
    return ''
  if (nextSortDirection === 'asc')
    return ', sort ascending'
  if (nextSortDirection === 'desc')
    return ', sort descending'
  return ', clear sort'
})

const def = computed(() => header.column.columnDef as UiTableColumn<T>)
const sortable = computed(() => header.column.getCanSort())

const justifyClass = computed(() => {
  if (def.value.align === 'center')
    return 'justify-center'
  if (def.value.align === 'right' || def.value.numeric)
    return 'justify-end'
  return 'justify-start'
})

const isHeaderEmpty = computed(() => {
  const v = def.value.header
  return v === '' || v == null
})

const sortIcon = computed(() => {
  if (sortDirection)
    return 'collapse'
  return 'sort'
})

// Chevron rotates 180° between asc/desc — a single icon animates rather than swapping.
const sortIconRotate = computed(() => sortDirection === 'desc'
  ? 'rotate-180'
  : '')

const buttonClass = 'flex min-h-11 items-center gap-1 w-full text-label ui-table-head cursor-pointer select-none transition-colors rounded focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-primary sm:min-h-0'
</script>

<template>
  <UiTooltip v-if="def.tooltip" :text="def.tooltip">
    <button
      v-if="sortable"
      type="button"
      :class="[buttonClass, justifyClass, sortDirection ? 'text-highlighted' : 'text-muted hover:text-default']"
      :aria-label="isHeaderEmpty ? `Sort by ${header.column.id}` : undefined"
      @click.stop="emit('sort', header.column.id)"
    >
      <FlexRender v-if="!header.isPlaceholder" :header="header" />
      <span v-if="nextSortLabel" class="sr-only">{{ nextSortLabel }}</span>
      <UiIcon :name="sortIcon" class="size-3 text-dimmed transition-transform duration-150" :class="sortIconRotate" aria-hidden="true" />
    </button>
    <div v-else class="flex items-center gap-1" :class="justifyClass">
      <FlexRender v-if="!header.isPlaceholder" :header="header" />
    </div>
  </UiTooltip>
  <button
    v-else-if="sortable"
    type="button"
    :class="[buttonClass, justifyClass, sortDirection ? 'text-highlighted' : 'text-muted hover:text-default']"
    :aria-label="isHeaderEmpty ? `Sort by ${header.column.id}` : undefined"
    @click.stop="emit('sort', header.column.id)"
  >
    <FlexRender v-if="!header.isPlaceholder" :header="header" />
    <span v-if="nextSortLabel" class="sr-only">{{ nextSortLabel }}</span>
    <UiIcon :name="sortIcon" class="size-3 text-dimmed transition-transform duration-150" :class="sortIconRotate" aria-hidden="true" />
  </button>
  <div v-else class="flex items-center gap-1" :class="justifyClass">
    <FlexRender v-if="!header.isPlaceholder" :render="def.header" :props="header.getContext()" />
  </div>
</template>
