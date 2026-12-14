<script lang="ts">
export interface UiTablePaginationCopy {
  /** `{start}`, `{end}` and `{total}` are filled with grouped numbers. */
  range: string
  /**
   * A page holding one row, where start and end are the same. Unset, it is
   * `range` with `{start}–{end}` cut to `{start}`: "10 of 10", never "10–10".
   */
  rangeSingle?: string
  previous: string
  next: string
}

export const UI_TABLE_PAGINATION_COPY: UiTablePaginationCopy = {
  range: '{start}–{end} of {total}',
  previous: 'Previous page',
  next: 'Next page',
}
</script>

<script setup lang="ts">
import { computed, nextTick, ref, useTemplateRef, watch } from 'vue'
import { formatGroupedNumber } from '../../composables/formatting'
import { returnToTableTop, uiTablePageRange, uiTablePagerTargetClass } from '../../shared/table'

/**
 * UiTablePagination: the pager under a table or a card list. It names the
 * visible rows as `26–50 of 340` (COPY.md pager range). After the user changes
 * page, it brings the table above it back into view and moves focus to it. A
 * page the caller sets, such as a page restored from the URL, moves nothing.
 *
 * `compact` is the slim footer of a card or a short list: the range, then
 * previous and next. `copy` rewords the range and the two buttons.
 *
 * The default slot replaces the range label with the caller's own caption.
 */
const { total, pageSize, variant = 'default', copy } = defineProps<{
  total: number
  pageSize: number
  variant?: 'default' | 'compact'
  copy?: Partial<UiTablePaginationCopy>
}>()

const page = defineModel<number>('page', { required: true })

const root = useTemplateRef<HTMLElement>('root')
// The page this pager shows. It moves on a click at once, so a second click
// before the caller re-renders steps from the new page, not the old one.
const current = ref(page.value)
watch(page, (value) => {
  current.value = value
})
const range = computed(() => uiTablePageRange(current.value, pageSize, total))
const pageCount = computed(() => Math.max(1, Math.ceil(total / pageSize)))
const text = computed<UiTablePaginationCopy>(() => ({
  ...UI_TABLE_PAGINATION_COPY,
  ...copy,
}))
const rangeTemplate = computed(() => range.value.start === range.value.end
  ? text.value.rangeSingle ?? text.value.range.replace(/\{start\}\s*[–-]\s*\{end\}/, '{start}')
  : text.value.range)
const rangeLabel = computed(() => rangeTemplate.value
  .replace('{start}', formatGroupedNumber(range.value.start))
  .replace('{end}', formatGroupedNumber(range.value.end))
  .replace('{total}', formatGroupedNumber(range.value.total)))

const paginationUi = {
  first: uiTablePagerTargetClass,
  prev: uiTablePagerTargetClass,
  item: uiTablePagerTargetClass,
  next: uiTablePagerTargetClass,
  last: uiTablePagerTargetClass,
} as const

function onPage(next: number): void {
  if (next === current.value || next < 1 || next > pageCount.value)
    return
  current.value = next
  page.value = next
  // Wait for the new rows to render before the table scrolls into view.
  void nextTick(() => {
    if (root.value)
      returnToTableTop(root.value)
  })
}
</script>

<template>
  <div
    v-if="variant === 'compact'"
    ref="root"
    data-ui="UiTablePagination"
    data-variant="compact"
    class="flex min-h-8 items-center gap-1"
  >
    <p class="text-mini text-dimmed tabular-nums" aria-live="polite">
      <slot :start="range.start" :end="range.end" :total="range.total">
        {{ rangeLabel }}
      </slot>
    </p>
    <!-- UiButton's root is its motion wrapper, so flex placement lives here. -->
    <span class="ml-auto flex items-center gap-1">
      <UiButton
        purpose="quiet"
        size="xs"
        icon="chevron-left"
        :class="uiTablePagerTargetClass"
        :aria-label="text.previous"
        :disabled="current <= 1"
        @click="onPage(current - 1)"
      />
      <UiButton
        purpose="quiet"
        size="xs"
        icon="chevron-right"
        :class="uiTablePagerTargetClass"
        :aria-label="text.next"
        :disabled="current >= pageCount"
        @click="onPage(current + 1)"
      />
    </span>
  </div>
  <div v-else ref="root" data-ui="UiTablePagination" class="flex flex-col items-stretch gap-3 pt-2 sm:flex-row sm:items-center sm:justify-between sm:gap-4">
    <p class="text-center text-sm text-muted tabular-nums sm:text-left" aria-live="polite">
      <slot :start="range.start" :end="range.end" :total="range.total">
        {{ rangeLabel }}
      </slot>
    </p>
    <UPagination
      :page="current"
      class="self-center sm:self-auto"
      size="sm"
      :items-per-page="pageSize"
      :total="total"
      :sibling-count="1"
      :ui="paginationUi"
      @update:page="onPage"
    />
  </div>
</template>
