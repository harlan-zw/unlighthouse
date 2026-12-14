<script setup lang="ts">
import { computed, useSlots } from 'vue'
// Within-a-page section title: optional mark slot + heading, optional status
// badge, info tooltip, and a trailing actions area (defaults to a "View all"
// link when `to` is set).
const {
  title,
  badge,
  tooltip,
  to,
  size = 'sm',
} = defineProps<{
  title: string
  /** Status count/label chip beside the title. */
  badge?: string | number
  /** Info tooltip beside the title. */
  tooltip?: string
  /** Trailing "View all"-style link target. Overridden by the #actions slot. */
  to?: string
  /**
   * `sm` is the dashboard tier: the `.text-heading` section heading. `lg` is
   * the long-form page tier: a 24 to 30px heading over a top rule, so page
   * sections keep their hierarchy above an on-page FAQ heading.
   */
  size?: 'sm' | 'lg'
}>()

const slots = useSlots()
const headingClass = computed(() => size === 'lg'
  ? 'font-sans text-2xl font-semibold tracking-[-0.025em] text-default md:text-3xl'
  : 'text-heading text-default')
</script>

<template>
  <div class="flex items-center justify-between gap-3" :class="size === 'lg' ? 'mb-6 border-t border-accented pt-5' : 'mb-3'">
    <div class="flex items-center gap-2 min-w-0">
      <slot name="mark" />
      <div class="min-w-0">
        <h2 class="flex items-center gap-2" :class="headingClass">
          <slot name="title">
            {{ title }}
          </slot>
          <UiChip v-if="badge != null" purpose="status" status="neutral" tabular>
            {{ badge }}
          </UiChip>
          <LazyUiTooltip v-if="tooltip" :text="tooltip" trigger-as="button">
            <UiIcon name="note" class="size-3 text-dimmed" aria-hidden="true" />
          </LazyUiTooltip>
          <slot name="after-title" />
        </h2>
      </div>
    </div>
    <div class="flex items-center gap-2 shrink-0">
      <slot v-if="slots.actions" name="actions" />
      <ULink
        v-else-if="to"
        :to="to"
        class="text-xs text-muted hover:text-default transition-colors inline-flex items-center gap-1"
      >
        View all
        <UiIcon name="next" class="size-3" aria-hidden="true" />
      </ULink>
    </div>
  </div>
</template>
