<script setup lang="ts">
import type { VNodeChild } from 'vue'
import { nextTick, ref, useId } from 'vue'

/**
 * UiChartDataReveal
 *
 * The keyboard path to a chart's values. Chart readouts (crosshair, point and
 * band tooltips) open on pointer hover only, and each chart already carries its
 * data as a screen-reader table. This wraps that table: it stays visually
 * hidden, and a "Show data table" button appears on keyboard focus and lays the
 * same table over the chart. Escape or the button hides it again. Pointer users
 * see no change.
 *
 * The host chart root must be `position: relative`; the open table covers it.
 */

defineSlots<{ default?: () => VNodeChild }>()

const shown = ref(false)
const panelId = useId()
const toggle = ref<HTMLButtonElement>()

async function hide(): Promise<void> {
  shown.value = false
  await nextTick()
  toggle.value?.focus()
}
</script>

<template>
  <button
    ref="toggle"
    type="button"
    data-ui="UiChartDataReveal"
    class="ui-chart-data-reveal__toggle rounded-md bg-default px-2 py-1 focus-visible:px-2 focus-visible:py-1 text-xs font-medium text-default ring-1 ring-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
    :class="shown ? 'absolute top-1 right-1 z-30' : 'sr-only focus-visible:not-sr-only focus-visible:absolute focus-visible:top-1 focus-visible:right-1 focus-visible:z-30'"
    :aria-expanded="shown"
    :aria-controls="panelId"
    @click="shown ? hide() : shown = true"
    @keydown.esc="shown && hide()"
  >
    {{ shown ? 'Hide data table' : 'Show data table' }}
  </button>
  <div
    :id="panelId"
    :tabindex="shown ? 0 : undefined"
    :role="shown ? 'region' : undefined"
    :aria-label="shown ? 'Chart data' : undefined"
    :class="shown ? 'ui-chart-data-reveal__panel absolute inset-0 z-20 overflow-auto rounded-md bg-default p-2 pt-9 ring-1 ring-default' : 'sr-only'"
    @keydown.esc.stop="shown && hide()"
  >
    <slot />
  </div>
</template>

<style scoped>
.ui-chart-data-reveal__panel :deep(table) {
  width: 100%;
  border-collapse: collapse;
  font-size: 0.75rem;
  font-variant-numeric: tabular-nums;
}

.ui-chart-data-reveal__panel :deep(caption) {
  padding-bottom: 0.25rem;
  text-align: left;
  font-weight: 600;
  color: var(--ui-text-highlighted);
}

.ui-chart-data-reveal__panel :deep(th),
.ui-chart-data-reveal__panel :deep(td) {
  padding: 0.25rem 0.5rem;
  border-bottom: 1px solid var(--ui-border);
  text-align: left;
  white-space: nowrap;
}

.ui-chart-data-reveal__panel :deep(thead th) {
  color: var(--ui-text-muted);
  font-weight: 500;
}
</style>
