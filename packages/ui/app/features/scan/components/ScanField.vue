<script setup lang="ts">
import { useElementSize } from '@vueuse/core'
import { fieldColumns, scanField } from '~/features/scan/scan-field'
import { sparkPath } from '~/utils/brand-spark'

// The scan as a field of sparks, one per audit. Each lights up when its audit
// lands, so the picture is the progress and never a decoration beside it.
const { scanned, failed, running, total } = defineProps<{
  scanned: number
  failed: number
  running: number
  total: number
}>()

const field = computed(() => scanField({ scanned, failed, running, total }))
const root = useTemplateRef<HTMLElement>('root')
const { width } = useElementSize(root)
/** Narrowest pitch that keeps neighbouring sparks apart. */
const PITCH = 24
const columns = computed(() => fieldColumns(field.value.cells.length, width.value / PITCH))
const spark = sparkPath(8, 8, 6, 8)
</script>

<template>
  <div ref="root" class="ul-field" aria-hidden="true" :style="{ gridTemplateColumns: `repeat(${columns}, minmax(0, 1fr))` }">
    <svg v-for="(state, index) in field.cells" :key="index" viewBox="0 0 16 16" class="ul-field__cell" :data-state="state">
      <path :d="spark" />
    </svg>
  </div>
</template>

<style scoped>
.ul-field {
  display: grid;
  row-gap: 0.5rem;
}

.ul-field__cell {
  width: 1.125rem;
  height: 1.125rem;
  overflow: visible;
  fill: var(--ui-border-accented);
  transform: scale(0.5);
  transition:
    transform 400ms var(--ease-spring),
    fill 200ms var(--ease-standard);
}

.ul-field__cell[data-state='done'] {
  fill: var(--ui-text-highlighted);
  transform: scale(1);
}

.ul-field__cell[data-state='failed'] {
  fill: var(--ui-error);
  transform: scale(1);
}

.ul-field__cell[data-state='running'] {
  fill: var(--ui-text-muted);
  animation: ul-field-pulse 1.2s var(--ease-standard) infinite alternate;
}

@keyframes ul-field-pulse {
  from { transform: scale(0.5); }
  to { transform: scale(0.85); }
}

@media (prefers-reduced-motion: reduce) {
  .ul-field__cell {
    transition: none;
  }

  .ul-field__cell[data-state='running'] {
    animation: none;
    transform: scale(0.7);
  }
}
</style>
