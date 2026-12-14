<script setup lang="ts">
import { computed, ref } from 'vue'

export interface ActiveFilterItem {
  /** Stable unique identifier (e.g. dimension key or rule id). */
  key: string
  /** Short dimension label (e.g. "Country", "Device"). */
  label: string
  /** Condition between label and value (e.g. "is"). Omit for a label/value chip. */
  operator?: string
  /** Rendered value label (e.g. "United States", "Mobile"). */
  value: string
  /** Optional leading icon name. */
  icon?: string
  /** Clicking the value opens that facet for editing. Default true when editable. */
  editable?: boolean
}

const {
  items,
  maxVisible = 4,
  editingKey = null,
  loadingKey = null,
  showClear = true,
  clearLabel = 'Clear',
  label = 'Active filters',
  wrap = true,
} = defineProps<{
  items: readonly ActiveFilterItem[]
  /** Cap visible chips before collapsing extras into a "+N more" pill. */
  maxVisible?: number
  /** Key of the chip currently open in an editor popover (draws primary focus ring). */
  editingKey?: string | null
  /** Key of the chip currently triggering an in-place SWR refetch (swaps leading icon for a 12px spinner). */
  loadingKey?: string | null
  /** Show the trailing one-click Clear button when at least one item is active. */
  showClear?: boolean
  /** Trailing clear button label. */
  clearLabel?: string
  /** Accessible group label. */
  label?: string
  /** Wrap onto more lines. Off inside a scrolling toolbar row, where "+N more" bounds the width. */
  wrap?: boolean
}>()

const emit = defineEmits<{
  edit: [item: ActiveFilterItem]
  remove: [item: ActiveFilterItem]
  clear: []
}>()

const expanded = ref(false)
const visibleItems = computed(() => expanded.value
  ? items
  : items.slice(0, Math.max(1, maxVisible)))
const hiddenCount = computed(() => Math.max(0, items.length - visibleItems.value.length))
</script>

<template>
  <div
    v-if="items.length"
    data-ui="UiActiveFilters"
    role="group"
    :aria-label="label"
    class="flex items-center gap-1.5 min-w-0"
    :class="wrap ? 'flex-wrap' : 'flex-nowrap'"
  >
    <div
      v-for="item in visibleItems"
      :key="item.key"
      class="inline-flex items-center h-11 sm:h-8 rounded-lg border bg-muted text-xs overflow-hidden whitespace-nowrap transition-[border-color,box-shadow] duration-150"
      :class="editingKey === item.key
        ? 'border-primary ring-2 ring-primary/15'
        : 'border-default'"
    >
      <span class="inline-flex items-center gap-1 pl-2 pr-1 text-dimmed font-normal">
        <UiIcon
          v-if="loadingKey === item.key"
          name="loading"
          class="size-3 shrink-0 animate-spin text-dimmed"
          aria-hidden="true"
        />
        <UiIcon
          v-else-if="item.icon"
          :name="item.icon"
          class="size-3 shrink-0 text-dimmed"
          aria-hidden="true"
        />
        {{ item.label }}
      </span>
      <span v-if="item.operator" class="pr-1 text-dimmed">{{ item.operator }}</span>
      <button
        v-if="item.editable !== false"
        type="button"
        class="h-full pl-0.5 pr-2 font-medium text-highlighted hover:bg-elevated transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset max-w-36 truncate"
        :aria-label="`Edit ${item.label}${item.operator ? ` ${item.operator}` : ':'} ${item.value}`"
        @click="emit('edit', item)"
      >
        {{ item.value }}
      </button>
      <span
        v-else
        class="pl-0.5 pr-2 font-medium text-highlighted max-w-36 truncate"
      >
        {{ item.value }}
      </span>
      <button
        type="button"
        class="relative inline-flex items-center justify-center w-11 sm:w-6 h-full border-l border-default/60 text-dimmed hover:bg-elevated hover:text-highlighted transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
        :aria-label="`Remove ${item.label} filter`"
        @click="emit('remove', item)"
      >
        <UiIcon name="close" class="size-3" aria-hidden="true" />
      </button>
    </div>

    <button
      v-if="hiddenCount > 0"
      type="button"
      class="inline-flex items-center h-11 sm:h-8 px-2 rounded-lg border border-default bg-default text-xs font-medium text-muted hover:text-highlighted hover:border-accented transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary"
      @click="expanded = true"
    >
      +{{ hiddenCount }} more
    </button>

    <slot name="trailing" />

    <button
      v-if="showClear"
      type="button"
      class="inline-flex items-center h-11 sm:h-8 px-2 rounded-lg text-xs font-medium text-muted hover:text-highlighted hover:bg-muted transition-colors cursor-pointer outline-none focus-visible:ring-2 focus-visible:ring-primary"
      @click="emit('clear')"
    >
      {{ clearLabel }}
    </button>
  </div>
</template>
