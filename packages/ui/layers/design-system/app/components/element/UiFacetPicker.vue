<script setup lang="ts">
import { createReusableTemplate } from '@vueuse/core'
import { ListboxContent, ListboxFilter, ListboxGroup, ListboxGroupLabel, ListboxItem, ListboxItemIndicator, ListboxRoot } from 'reka-ui'
import { computed, ref } from 'vue'

// The value list inside a filter menu's `#picker` sub-view: one listbox with
// arrow keys, type to filter, a check mark per selected option, an optional
// count per option and an "All" row that clears the selection. Single and
// multi select share one model: the selected values, where empty means All.

export interface FacetPickerOption {
  value: string
  label: string
  icon?: string
  /** Shown right aligned, already formatted (e.g. "42%", "1.2K"). */
  count?: string | number
  /** Extra search terms, such as a country code. */
  keywords?: readonly string[]
  /** Key of a `groups` entry. Options without one render first, ungrouped. */
  group?: string
  disabled?: boolean
}

export interface FacetPickerGroup {
  key: string
  label: string
}

const {
  options,
  groups = [],
  multiple = false,
  noun,
  allLabel,
  label,
  searchable = 'auto',
  required = false,
} = defineProps<{
  options: readonly FacetPickerOption[]
  /** Order and labels for grouped options. */
  groups?: readonly FacetPickerGroup[]
  multiple?: boolean
  /** Plural noun for the options, such as "countries". Builds the All row, search and no-match copy. */
  noun: string
  /** Overrides the All row label (default "All {noun}"). */
  allLabel?: string
  /** Accessible name of the listbox. */
  label: string
  /** Single select that always holds one value: no All row, and a second click keeps it. */
  required?: boolean
  /** Show the filter input. `auto` shows it past 8 options. */
  searchable?: boolean | 'auto'
}>()

const selected = defineModel<string[]>({
  default: () => [],
})

// The All row is a real option, so arrow keys reach it and it carries the
// check mark while nothing is selected.
const ALL = '\u0000all'

// 44px rows on touch, 32px from `sm`. Checked rows read in full ink.
const ROW = 'flex items-center gap-2 min-h-11 sm:min-h-8 px-2 rounded-md text-sm sm:text-xs text-default cursor-pointer select-none outline-none data-[highlighted]:bg-[var(--ui-bg-elevated)]/50 data-[highlighted]:text-highlighted data-[state=checked]:text-highlighted data-[state=checked]:font-medium data-[disabled]:opacity-50 data-[disabled]:cursor-not-allowed'
const [DefineOption, ReuseOption] = createReusableTemplate<{ option: FacetPickerOption }>()

const query = ref('')
const showSearch = computed(() => searchable === 'auto'
  ? options.length > 8
  : searchable)
const resolvedAllLabel = computed(() => allLabel ?? `All ${noun}`)

const matches = computed(() => {
  const q = query.value.trim().toLowerCase()
  if (!q)
    return options
  return options.filter(option => option.label.toLowerCase().includes(q)
    || option.value.toLowerCase() === q
    || option.keywords?.some(keyword => keyword.toLowerCase() === q))
})

const sections = computed(() => {
  const ungrouped = matches.value.filter(option => !option.group || !groups.some(g => g.key === option.group))
  return [
    { key: '', label: '', options: ungrouped },
    ...groups.map(group => ({
      key: group.key,
      label: group.label,
      options: matches.value.filter(option => option.group === group.key),
    })),
  ].filter(section => section.options.length)
})

const listboxValue = computed(() => multiple
  ? (selected.value.length
      ? selected.value
      : [ALL])
  : (selected.value[0] ?? ALL))

function onUpdate(next: unknown) {
  if (multiple) {
    const values = (Array.isArray(next)
      ? next
      : []) as string[]
    const before = new Set(listboxValue.value as string[])
    const added = values.filter(value => !before.has(value))
    // Picking All alone clears. Any other change drops the All row, so
    // Ctrl+A (which adds every row) selects every value.
    selected.value = added.length === 1 && added[0] === ALL
      ? []
      : values.filter(value => value !== ALL)
    return
  }
  if (typeof next === 'string' && next !== ALL)
    selected.value = [next]
  else if (!required)
    selected.value = []
}
</script>

<template>
  <DefineOption v-slot="{ option }">
    <ListboxItem :value="option.value" :disabled="option.disabled" :class="ROW">
      <UiIcon v-if="option.icon" :name="option.icon" class="size-4 shrink-0 rounded-sm" aria-hidden="true" />
      <span class="flex-1 truncate">{{ option.label }}</span>
      <span v-if="option.count != null" class="text-dimmed tabular-nums">{{ option.count }}</span>
      <span class="inline-flex justify-center w-3.5 shrink-0">
        <ListboxItemIndicator>
          <UiIcon name="check" class="size-3.5 text-primary" aria-hidden="true" />
        </ListboxItemIndicator>
      </span>
    </ListboxItem>
  </DefineOption>
  <ListboxRoot
    :model-value="listboxValue"
    :multiple="multiple"
    highlight-on-hover
    data-ui="UiFacetPicker"
    class="flex flex-col gap-1.5"
    @update:model-value="onUpdate"
  >
    <div v-if="showSearch" class="relative">
      <UiIcon name="search" class="absolute left-2.5 top-1/2 -translate-y-1/2 size-3.5 text-dimmed pointer-events-none" aria-hidden="true" />
      <ListboxFilter v-model="query" as-child>
        <input
          data-facet-picker-focus
          :aria-label="`Search ${noun}`"
          :placeholder="`Search ${noun}…`"
          autocomplete="off"
          class="w-full h-11 sm:h-8 pl-8 pr-2.5 rounded-md border border-default bg-default text-sm sm:text-xs text-highlighted placeholder:text-dimmed outline-none focus-visible:ring-2 focus-visible:ring-primary"
        >
      </ListboxFilter>
    </div>
    <ListboxContent
      :data-facet-picker-focus="showSearch ? undefined : ''"
      :aria-label="label"
      class="max-h-64 overflow-y-auto -mx-0.5 px-0.5 outline-none focus-visible:ring-2 focus-visible:ring-primary rounded-md"
    >
      <ListboxItem
        v-if="!required && !query.trim()"
        :value="ALL"
        :class="ROW"
      >
        <span class="flex-1 truncate">{{ resolvedAllLabel }}</span>
        <span class="inline-flex justify-center w-3.5 shrink-0">
          <ListboxItemIndicator>
            <UiIcon name="check" class="size-3.5 text-primary" aria-hidden="true" />
          </ListboxItemIndicator>
        </span>
      </ListboxItem>
      <template v-for="section in sections" :key="section.key">
        <ListboxGroup v-if="section.key">
          <ListboxGroupLabel class="block px-2 pt-2 pb-1 text-xs text-muted">
            {{ section.label }}
          </ListboxGroupLabel>
          <ReuseOption v-for="option in section.options" :key="option.value" :option="option" />
        </ListboxGroup>
        <ReuseOption v-for="option in section.options" v-else :key="option.value" :option="option" />
      </template>
    </ListboxContent>
    <!-- Outside the listbox: a listbox may hold only options and groups. -->
    <p v-if="!matches.length" role="status" class="px-2 py-2 text-xs text-muted">
      No {{ noun }} match "{{ query.trim() }}"
    </p>
  </ListboxRoot>
</template>
