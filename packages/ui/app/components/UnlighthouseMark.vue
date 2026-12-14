<script setup lang="ts">
import { sparkPath } from '~/utils/brand-spark'

const {
  size = 24,
  mono = false,
} = defineProps<{
  size?: number
  mono?: boolean
}>()

// 1F-A Square-Balanced Chromatic Spark Strobe:
// Standard cut (> 20px): 5 overlapping chromatic sparks
// Small cut (<= 20px): 3 bold sparks so 16px icons stay open
const standardSparks = [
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

const smallSparks = [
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

const activeSparks = computed(() => size <= 20
  ? smallSparks
  : standardSparks)
</script>

<template>
  <svg
    :width="size"
    :height="size"
    viewBox="0 0 256 256"
    fill="none"
    aria-hidden="true"
    class="ul-mark shrink-0 block"
    :class="{ 'ul-mark--mono': mono }"
  >
    <path
      v-for="s in activeSparks"
      :key="s.role"
      :d="s.d"
      :class="`ul-spark ul-spark--${s.role}`"
    />
  </svg>
</template>

<style scoped>
.ul-mark {
  isolation: isolate;
}

.ul-spark {
  mix-blend-mode: var(--ul-spark-blend, multiply);
}

.ul-spark--anchor {
  fill: var(--ul-spark-anchor, #111316);
  mix-blend-mode: normal;
}

.ul-spark--cyan {
  fill: var(--ul-spark-cyan, #0EA5E9);
}

.ul-spark--emerald {
  fill: var(--ul-spark-emerald, #10B981);
}

.ul-spark--amber {
  fill: var(--ul-spark-amber, #F59E0B);
}

.ul-spark--coral {
  fill: var(--ul-spark-coral, #F43F5E);
}

.ul-mark--mono .ul-spark {
  fill: currentColor;
  mix-blend-mode: normal;
}
</style>
