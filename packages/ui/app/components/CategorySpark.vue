<script setup lang="ts">
import { computed } from 'vue'
import { categorySparkForKey, sparkPath } from '~/utils/brand-spark'

const {
  category,
  size = 14,
  mono = false,
} = defineProps<{
  category: string
  size?: number
  mono?: boolean
}>()

const d = sparkPath(128, 128, 76, 108)
const role = computed(() => categorySparkForKey(category))
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 256 256"
    fill="none"
    aria-hidden="true"
    class="ul-category-spark shrink-0 block"
    :class="role && !mono ? `ul-category-spark--${role}` : 'ul-category-spark--mono'"
  >
    <path
      :d="d"
      fill-opacity="0.88"
      stroke-width="14"
      stroke-linejoin="round"
    />
  </svg>
</template>

<style scoped>
.ul-category-spark--anchor {
  fill: var(--ul-spark-anchor, #111316);
  stroke: var(--ul-spark-anchor, #111316);
}

.ul-category-spark--cyan {
  fill: var(--ul-spark-cyan, #0EA5E9);
  stroke: var(--ul-spark-cyan, #0EA5E9);
}

.ul-category-spark--emerald {
  fill: var(--ul-spark-emerald, #10B981);
  stroke: var(--ul-spark-emerald, #10B981);
}

.ul-category-spark--amber {
  fill: var(--ul-spark-amber, #F59E0B);
  stroke: var(--ul-spark-amber, #F59E0B);
}

.ul-category-spark--coral {
  fill: var(--ul-spark-coral, #F43F5E);
  stroke: var(--ul-spark-coral, #F43F5E);
}

.ul-category-spark--mono {
  fill: currentColor;
  stroke: currentColor;
}
</style>
