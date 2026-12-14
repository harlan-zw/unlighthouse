<script setup lang="ts">
import { ToggleGroupItem, ToggleGroupRoot } from 'reka-ui'
import { computed, nextTick, ref, watch } from 'vue'
import { formatGroupedNumber } from '../../composables/formatting'
// Presentational filter primitive: a popover combining a dimension search,
// dimension shortcuts, a branded toggle, saved filters and preset filters.
// All data is prop-driven and actions are emitted — the consumer owns
// persistence and what each dimension/preset means.

interface DimensionOption {
  label: string
  value: string
  icon: string
}
interface SavedFilter {
  id: string
  label: string
}
interface PresetFilter {
  id: string
  label: string
  icon?: string
  /** Rows the preset matches, shown at the row's end. */
  count?: number
  /** Presets that share a group render under that group's label, in first-seen order. */
  group?: string
}
interface BrandedOption {
  label: string
  value: string
  icon?: string
}

const {
  dimensions = [],
  dimensionValues = {},
  brandedOptions = [],
  savedFilters = [],
  presetFilters = [],
  activePreset = '',
  activeCount = 0,
  label = 'Filter',
  searchable = true,
  searchPlaceholder = 'Search…',
  showSaved = true,
  loading = false,
  optionsLoading = false,
  hideBadge = false,
  presetsLabel = 'Preset filters',
} = defineProps<{
  /** Dimension shortcuts (Query/Page/Country/Device). Clicking opens that dimension's `#picker` sub-view. */
  dimensions?: DimensionOption[]
  /** Current applied value per dimension (keyed by dimension value) — shown as a trailing label on the row. */
  dimensionValues?: Record<string, string>
  /** Branded segmented toggle options; omit to hide the section. */
  brandedOptions?: BrandedOption[]
  /** User-persisted saved filters. */
  savedFilters?: SavedFilter[]
  /** Built-in preset filters. */
  presetFilters?: PresetFilter[]
  /** The currently-applied preset id — shown active in the list. */
  activePreset?: string
  /** Count shown in the trigger badge. */
  activeCount?: number
  /** Trigger label. */
  label?: string
  /** Show the in-popover search input. Disable when the consumer renders its own. */
  searchable?: boolean
  /** Placeholder for the search input. */
  searchPlaceholder?: string
  /** Show the Saved Filters section (header + Save current + list). Disable on
   *  surfaces that don't implement saved filters so no dead "Save current"
   *  button renders. */
  showSaved?: boolean
  /** Non-blocking in-place SWR indicator: swaps the leading icon for a 12px spinner without disabling the trigger. */
  loading?: boolean
  /** Show a 4-row shimmer skeleton inside the popover while async facet options load. */
  optionsLoading?: boolean
  /** Suppress the numeric activeCount badge on desktop when active filter chips are rendered inline. */
  hideBadge?: boolean
  /** Heading over ungrouped presets. Grouped presets show their group labels instead. */
  presetsLabel?: string
}>()

const emit = defineEmits<{
  selectDimension: [value: string]
  applySaved: [id: string]
  removeSaved: [id: string]
  applyPreset: [id: string]
  save: []
  clear: []
}>()

// Presets keep their order. Ungrouped presets form one group under
// `presetsLabel`; grouped ones split by group in first-seen order.
const presetGroups = computed(() => {
  const groups: { label: string, presets: PresetFilter[] }[] = []
  for (const preset of presetFilters) {
    const label = preset.group ?? presetsLabel
    const existing = groups.find(g => g.label === label)
    if (existing) {
      existing.presets.push(preset)
    }
    else {
      groups.push({
        label,
        presets: [preset],
      })
    }
  }
  return groups
})

const search = defineModel<string>('search', { default: '' })
const branded = defineModel<string>('branded', { default: '' })

const open = ref(false)

// Two-level popover: selecting a dimension row swaps the menu for that
// dimension's value picker (rendered via the `#picker` slot) with a back
// affordance, matching the seogets filter UX. Reset when the popover closes.
const activeDimension = ref('')
const activeDimensionLabel = computed(() => dimensions.find(d => d.value === activeDimension.value)?.label ?? '')
const backBtn = ref<HTMLButtonElement | null>(null)
const pickerRoot = ref<HTMLElement | null>(null)
const dimensionsRoot = ref<HTMLElement | null>(null)

function openDimension(value: string) {
  activeDimension.value = value
  emit('selectDimension', value)
}
function closeDimension() {
  activeDimension.value = ''
}

// Keep keyboard focus inside the popover when the sub-view swaps. Entering a
// dimension focuses its picker (a `UiFacetPicker` marks its filter input or
// listbox), so typing filters at once; else the back affordance. Leaving
// returns focus to the originating dimension row (or the dimensions group).
watch(activeDimension, async (value, prev) => {
  await nextTick()
  if (value) {
    const target = pickerRoot.value?.querySelector<HTMLElement>('[data-facet-picker-focus]') ?? backBtn.value
    target?.focus()
  }
  else if (prev) {
    const row = dimensionsRoot.value?.querySelector<HTMLButtonElement>(`[data-dimension="${prev}"]`)
    ;(row ?? dimensionsRoot.value?.querySelector<HTMLButtonElement>('button'))?.focus()
  }
})

watch(open, (v) => {
  if (!v)
    activeDimension.value = ''
})

defineExpose({
  openMenu: () => {
    open.value = true
  },
  openDimension: (value: string) => {
    open.value = true
    openDimension(value)
  },
})
</script>

<template>
  <UiPopover v-model:open="open" :content="{ align: 'start', side: 'bottom', sideOffset: 8 }">
    <button
      type="button"
      :aria-label="activeCount ? `${label} (${activeCount} active)` : label"
      :aria-expanded="open"
      :data-loading="loading || undefined"
      class="cursor-pointer inline-flex items-center justify-center gap-1.5 px-2.5 min-h-11 min-w-11 sm:min-h-0 sm:min-w-0 sm:h-8 rounded-lg border text-xs font-medium transition-colors duration-150 focus-visible:ring-2 focus-visible:ring-primary outline-none"
      :class="open || loading
        ? 'border-accented bg-elevated text-highlighted'
        : activeCount
          ? 'border-accented bg-default text-highlighted hover:bg-muted/60'
          : 'border-default bg-default text-default hover:border-accented hover:bg-muted/60'"
    >
      <UiIcon
        v-if="loading"
        name="loading"
        class="size-3.5 animate-spin text-dimmed"
        aria-hidden="true"
      />
      <UiIcon v-else name="filter" class="size-3.5 text-dimmed" aria-hidden="true" />
      <span data-toolbar-label>{{ label }}</span>
      <span
        v-if="activeCount && !hideBadge"
        class="min-w-4 px-1 h-4 inline-flex items-center justify-center rounded-full bg-primary text-inverted text-mini font-semibold tabular-nums"
      >{{ activeCount }}</span>
    </button>

    <template #panel>
      <div class="w-[270px] py-1.5">
        <div
          v-if="optionsLoading"
          class="px-2.5 py-1 space-y-1.5 min-h-[124px]"
          role="status"
          aria-busy="true"
          aria-label="Loading filter options"
        >
          <div v-for="(w, i) in [112, 86, 128, 76]" :key="i" class="flex items-center justify-between gap-3 h-7 px-1">
            <UiSkeleton class="h-3 rounded" :style="{ width: `${w}px` }" :index="i" />
            <UiSkeleton class="h-2.5 w-8 rounded" :index="i + 4" />
          </div>
        </div>
        <!-- Dimension value-picker sub-view: replaces the menu while a
         dimension is active, with a back affordance. -->
        <template v-else-if="activeDimension">
          <button
            ref="backBtn"
            type="button"
            :aria-label="`Back to filters, from ${activeDimensionLabel}`"
            class="cursor-pointer w-full flex items-center gap-1.5 px-3 py-2.5 sm:py-1 text-xs font-medium text-muted hover:text-default transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
            @click="closeDimension"
          >
            <UiIcon name="chevron-left" class="size-3.5 shrink-0" aria-hidden="true" />
            <span>{{ activeDimensionLabel }}</span>
          </button>
          <div class="mx-3 my-1.5 border-t border-default/50" role="separator" />
          <div ref="pickerRoot" class="px-2.5 pb-1">
            <slot name="picker" :dimension="activeDimension" :close="closeDimension" />
          </div>
        </template>

        <template v-else>
          <!-- Active-filter header + one-click clear (only when something is applied). -->
          <div v-if="activeCount" class="px-3 pt-0.5 pb-1.5 flex items-center justify-between">
            <UiMetricLabel aria-hidden="true">
              {{ activeCount }} active
            </UiMetricLabel>
            <button
              type="button"
              aria-label="Clear all filters"
              class="min-h-11 cursor-pointer rounded text-xs text-muted outline-none hover:text-default focus-visible:ring-2 focus-visible:ring-primary sm:min-h-0"
              @click="emit('clear')"
            >
              Clear all
            </button>
          </div>

          <!-- Search -->
          <div v-if="searchable" class="px-2 pb-1.5">
            <UInput
              v-model="search"
              type="search"
              :placeholder="searchPlaceholder"
              :aria-label="searchPlaceholder"
              icon="search"
              size="xs"
              class="w-full"
              autocomplete="off"
            />
          </div>

          <!-- Facets slot (consumer-rendered value editors, e.g. country/device) -->
          <div v-if="$slots.facets" class="px-2.5 pb-1.5">
            <slot name="facets" />
          </div>

          <!-- Dimension shortcuts -->
          <div v-if="dimensions.length" ref="dimensionsRoot" role="group" aria-label="Filter dimensions">
            <button
              v-for="d in dimensions"
              :key="d.value"
              type="button"
              :data-dimension="d.value"
              :aria-label="`${d.label}${dimensionValues[d.value] ? `: ${dimensionValues[d.value]}` : ''}`"
              class="cursor-pointer w-full flex items-center gap-2 px-3 py-2.5 sm:py-1 text-xs text-muted hover:text-default hover:bg-[var(--ui-bg-elevated)]/50 transition-colors outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset"
              @click="openDimension(d.value)"
            >
              <UiIcon :name="d.icon" class="size-3.5 shrink-0 text-dimmed" aria-hidden="true" />
              <span class="flex-1 text-left">{{ d.label }}</span>
              <span v-if="dimensionValues[d.value]" class="text-default font-medium truncate max-w-28">{{ dimensionValues[d.value] }}</span>
              <UiIcon name="chevron-right" class="size-3 shrink-0 text-dimmed" aria-hidden="true" />
            </button>
          </div>

          <!-- Branded toggle -->
          <template v-if="brandedOptions.length">
            <div class="mx-3 my-1.5 border-t border-default/50" role="separator" />
            <div class="px-3 pb-1">
              <UiMetricLabel aria-hidden="true">
                Branded
              </UiMetricLabel>
            </div>
            <div class="px-2.5 pb-1">
              <ToggleGroupRoot
                :model-value="branded"
                type="single"
                aria-label="Branded filter"
                class="flex items-center gap-0.5 p-[3px] rounded-lg bg-[var(--ui-segmented-track-bg)] ring-1 ring-inset ring-default/80 dark:ring-default shadow-[inset_0_1px_1px_rgba(15,14,24,0.04)] dark:shadow-[inset_0_1px_2px_rgba(0,0,0,0.35)]"
                @update:model-value="(v: unknown) => { if (typeof v === 'string' && v) branded = v }"
              >
                <ToggleGroupItem
                  v-for="b in brandedOptions"
                  :key="b.value"
                  :value="b.value"
                  class="cursor-pointer flex-1 inline-flex items-center justify-center gap-1 px-2 min-h-11 sm:min-h-7 rounded-md text-xs font-medium whitespace-nowrap transition-[color,background-color,box-shadow] duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary"
                  :class="branded === b.value
                    ? 'bg-[var(--ui-segmented-active-bg)] text-highlighted ring-1 ring-inset ring-default/70 dark:ring-accented/75 shadow-[0_1px_2px_rgba(15,14,24,0.08)] dark:shadow-[0_1px_2px_rgba(0,0,0,0.45),inset_0_1px_0_rgba(255,255,255,0.07)]'
                    : 'text-muted hover:text-highlighted'"
                >
                  <UiIcon v-if="b.icon" :name="b.icon" class="size-3" aria-hidden="true" />
                  <span>{{ b.label }}</span>
                </ToggleGroupItem>
              </ToggleGroupRoot>
            </div>
          </template>

          <!-- Saved filters -->
          <template v-if="showSaved">
            <div class="mx-3 my-1.5 border-t border-default/50" role="separator" />
            <div class="px-3 pb-1 flex items-center justify-between">
              <UiMetricLabel aria-hidden="true">
                Saved Filters
              </UiMetricLabel>
              <button
                type="button"
                class="cursor-pointer min-h-11 sm:min-h-0 text-xs text-primary hover:underline outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                @click="emit('save')"
              >
                Save current
              </button>
            </div>
            <div v-if="savedFilters.length" role="group" aria-label="Saved filters">
              <div
                v-for="s in savedFilters"
                :key="s.id"
                class="group w-full flex items-center gap-2 px-3 py-2.5 sm:py-1 text-xs text-muted hover:bg-[var(--ui-bg-elevated)]/50 transition-colors"
              >
                <button
                  type="button"
                  class="cursor-pointer flex-1 flex items-center gap-2 text-left hover:text-default outline-none focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset rounded"
                  @click="emit('applySaved', s.id)"
                >
                  <UiIcon name="bookmark" class="size-3.5 shrink-0 text-dimmed" aria-hidden="true" />
                  <span class="truncate">{{ s.label }}</span>
                </button>
                <button
                  type="button"
                  :aria-label="`Remove saved filter ${s.label}`"
                  class="cursor-pointer opacity-0 group-hover:opacity-100 focus-visible:opacity-100 text-dimmed hover:text-error transition-[color,opacity] outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                  @click="emit('removeSaved', s.id)"
                >
                  <UiIcon name="close" class="size-3" aria-hidden="true" />
                </button>
              </div>
            </div>
            <p v-else class="px-3 pb-1 text-mini text-dimmed leading-snug">
              Add filters and save them to quickly access them later.
            </p>
          </template>

          <!-- Preset filters, by group -->
          <template v-if="presetFilters.length">
            <template v-for="group in presetGroups" :key="group.label">
              <div class="mx-3 my-1.5 border-t border-default/50" role="separator" />
              <div class="px-3 pb-1 text-xs font-medium text-muted" aria-hidden="true">
                {{ group.label }}
              </div>
              <div role="group" :aria-label="group.label" data-preset-group>
                <button
                  v-for="p in group.presets"
                  :key="p.id"
                  type="button"
                  :aria-pressed="activePreset === p.id"
                  class="relative flex min-h-11 w-full cursor-pointer items-center gap-2 px-3 py-2.5 text-xs outline-none transition-colors focus-visible:ring-2 focus-visible:ring-primary focus-visible:ring-inset sm:min-h-0 sm:py-1"
                  :class="activePreset === p.id
                    ? 'text-default bg-elevated'
                    : 'text-muted hover:text-default hover:bg-[var(--ui-bg-elevated)]/50'"
                  @click="emit('applyPreset', p.id)"
                >
                  <span
                    v-if="activePreset === p.id"
                    class="absolute left-0 inset-y-0.5 w-[2px] rounded-full bg-primary"
                    aria-hidden="true"
                  />
                  <UiIcon :name="p.icon ?? 'ai'" class="size-3.5 shrink-0 text-dimmed" aria-hidden="true" />
                  <span class="min-w-0 flex-1 truncate text-left">{{ p.label }}</span>
                  <span v-if="p.count != null" class="shrink-0 tabular-nums text-muted">{{ formatGroupedNumber(p.count) }}</span>
                  <UiIcon
                    v-if="activePreset === p.id"
                    name="check"
                    class="size-3 text-primary"
                    aria-hidden="true"
                  />
                </button>
              </div>
            </template>
          </template>
        </template>
      </div>
    </template>
  </UiPopover>
</template>
