<script lang="ts" setup generic="K extends string">
import type { ChartAnnotationControlItem } from '../../utils/chartAnnotations'
import { computed } from 'vue'

const { items, dense = false, chip = false } = defineProps<{
  items: readonly ChartAnnotationControlItem<K>[]
  /** Compact icon+chevron trigger for a joined toolbar pill (e.g. beside a metric toggle) instead of the standalone quiet button. */
  dense?: boolean
  /** Match the standalone metric chips in a portfolio toolbar. */
  chip?: boolean
}>()

const emit = defineEmits<{
  toggle: [key: K, enabled: boolean]
}>()

const enabledCount = computed(() => items.filter(item => item.enabled).length)
const triggerLabel = computed(() => enabledCount.value
  ? `Configure chart annotations, ${enabledCount.value} shown`
  : 'Configure chart annotations')
</script>

<template>
  <UiPopover :content="{ side: 'bottom', align: 'end' }">
    <button
      v-if="dense || chip"
      type="button"
      data-annotation-controls
      :aria-label="triggerLabel"
      class="cursor-pointer inline-flex items-center justify-center transition-colors duration-150 outline-none focus-visible:ring-2 focus-visible:ring-primary"
      :class="[
        chip
          ? 'min-h-11 min-w-11 gap-1.5 px-2 rounded-lg border sm:min-h-0 sm:min-w-0 sm:h-7'
          : 'min-h-11 sm:min-h-0 sm:h-full px-2 gap-1 focus-visible:ring-inset',
        enabledCount
          ? (chip
            ? 'border-primary/30 bg-primary/10 text-primary hover:border-primary/50'
            : 'bg-primary/10 text-primary hover:bg-primary/15')
          : (chip
            ? 'border-default text-muted hover:text-default hover:border-accented'
            : 'text-muted hover:text-default hover:bg-elevated/60'),
      ]"
    >
      <UiIcon name="flag" class="size-3.5" aria-hidden="true" />
      <span v-if="enabledCount" class="text-mini font-medium tabular-nums">{{ enabledCount }}</span>
      <UiIcon name="chevron-down" class="size-2.5" aria-hidden="true" />
    </button>
    <UiButton
      v-else
      data-annotation-controls
      purpose="quiet"
      size="xs"
      icon="sliders"
      :aria-label="triggerLabel"
      :class="enabledCount ? 'size-11 text-primary bg-primary/10 sm:size-8' : 'size-11 text-muted sm:size-8'"
    />

    <template #panel>
      <div data-annotation-controls-panel class="w-64 max-w-[calc(100vw-2rem)] p-3">
        <p class="px-1 pb-2 text-xs font-medium text-muted">
          Show on charts
        </p>
        <div class="divide-y divide-default" role="group" aria-label="Annotation sources">
          <label
            v-for="item in items"
            :key="item.key"
            class="min-h-11 grid grid-cols-[1.5rem_minmax(0,1fr)_auto_auto] items-center gap-2 px-1 text-sm text-default cursor-pointer"
          >
            <span class="size-6 rounded-full bg-default ring-1 ring-default grid place-items-center text-muted" aria-hidden="true">
              <UiIcon :name="item.icon" class="size-3.5" />
            </span>
            <span class="min-w-0 truncate">{{ item.label }}</span>
            <span v-if="item.count != null" class="text-mini text-dimmed tabular-nums">
              {{ item.count }}
            </span>
            <UCheckbox
              :model-value="item.enabled"
              size="sm"
              :aria-label="`Show ${item.label}`"
              @update:model-value="emit('toggle', item.key, $event === true)"
            />
          </label>
        </div>
      </div>
    </template>
  </UiPopover>
</template>
