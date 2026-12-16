<script setup lang="ts">
import type { CategoryId } from '../../src/shared/protocol'
import { CATEGORY_SPARKS, sparkPath } from '../spark'

const { category, size = 10 } = defineProps<{ category: CategoryId, size?: number }>()

const d = sparkPath(128, 128, 76, 108)
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 256 256" aria-hidden="true" class="spark" :class="`spark--${CATEGORY_SPARKS[category]}`">
    <path :d="d" fill-opacity="0.88" stroke-width="14" stroke-linejoin="round" />
  </svg>
</template>

<style scoped>
.spark {
  display: block;
  flex: none;
}

.spark--anchor {
  fill: var(--ul-spark-anchor);
  stroke: var(--ul-spark-anchor);
}

.spark--cyan {
  fill: var(--ul-spark-cyan);
  stroke: var(--ul-spark-cyan);
}

.spark--emerald {
  fill: var(--ul-spark-emerald);
  stroke: var(--ul-spark-emerald);
}

.spark--amber {
  fill: var(--ul-spark-amber);
  stroke: var(--ul-spark-amber);
}

.spark--coral {
  fill: var(--ul-spark-coral);
  stroke: var(--ul-spark-coral);
}
</style>
