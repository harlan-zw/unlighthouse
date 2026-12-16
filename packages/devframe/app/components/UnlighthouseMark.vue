<script setup lang="ts">
import { computed } from 'vue'
import { sparkPath } from '../spark'

const { size = 24 } = defineProps<{ size?: number }>()

// The Chromatic Spark Strobe mark: five sparks above 20px, three bold sparks
// at small sizes so the mark stays open.
const STANDARD = [
  {
    d: sparkPath(76, 128, 54, 98),
    role: 'anchor',
  },
  {
    d: sparkPath(102, 128, 54, 98),
    role: 'cyan',
  },
  {
    d: sparkPath(128, 128, 54, 98),
    role: 'emerald',
  },
  {
    d: sparkPath(154, 128, 54, 98),
    role: 'amber',
  },
  {
    d: sparkPath(180, 128, 54, 98),
    role: 'coral',
  },
] as const
const SMALL = [
  {
    d: sparkPath(78, 128, 60, 98),
    role: 'cyan',
  },
  {
    d: sparkPath(128, 128, 60, 98),
    role: 'emerald',
  },
  {
    d: sparkPath(178, 128, 60, 98),
    role: 'coral',
  },
] as const

const sparks = computed(() => size <= 20
  ? SMALL
  : STANDARD)
</script>

<template>
  <svg :width="size" :height="size" viewBox="0 0 256 256" fill="none" aria-hidden="true" class="mark">
    <path v-for="spark in sparks" :key="spark.role" :d="spark.d" :class="`spark spark--${spark.role}`" />
  </svg>
</template>

<style scoped>
.mark {
  display: block;
  flex: none;
  isolation: isolate;
}

.spark {
  mix-blend-mode: var(--ul-spark-blend);
}

.spark--anchor {
  fill: var(--ul-spark-anchor);
  mix-blend-mode: normal;
}

.spark--cyan {
  fill: var(--ul-spark-cyan);
}

.spark--emerald {
  fill: var(--ul-spark-emerald);
}

.spark--amber {
  fill: var(--ul-spark-amber);
}

.spark--coral {
  fill: var(--ul-spark-coral);
}
</style>
