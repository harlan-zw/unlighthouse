<script setup lang="ts">
const {
  size = 24,
  mono = false,
} = defineProps<{
  size?: number
  mono?: boolean
}>()

function spark(cx: number, rx: number, ry: number): string {
  const dx = Math.round(rx * 0.14)
  const dy = Math.round(ry * 0.15)
  return `M ${cx} ${128 - ry} Q ${cx + dx} ${128 - dy} ${cx + rx} 128 Q ${cx + dx} ${128 + dy} ${cx} ${128 + ry} Q ${cx - dx} ${128 + dy} ${cx - rx} 128 Q ${cx - dx} ${128 - dy} ${cx} ${128 - ry} Z`
}

// 1F-A Square-Balanced Chromatic Spark Strobe:
// Standard cut (> 20px): 5 overlapping chromatic sparks
// Small cut (<= 20px): 3 bold sparks so 16px icons stay open
const standardSparks = [
  {
    d: spark(76, 54, 98),
    role: 'anchor',
  },
  {
    d: spark(102, 54, 98),
    role: 'cyan',
  },
  {
    d: spark(128, 54, 98),
    role: 'emerald',
  },
  {
    d: spark(154, 54, 98),
    role: 'amber',
  },
  {
    d: spark(180, 54, 98),
    role: 'coral',
  },
] as const

const smallSparks = [
  {
    d: spark(78, 60, 98),
    role: 'cyan',
  },
  {
    d: spark(128, 60, 98),
    role: 'emerald',
  },
  {
    d: spark(178, 60, 98),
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
  fill: #0EA5E9;
}

.ul-spark--emerald {
  fill: #10B981;
}

.ul-spark--amber {
  fill: #F59E0B;
}

.ul-spark--coral {
  fill: #F43F5E;
}

.ul-mark--mono .ul-spark {
  fill: currentColor;
  mix-blend-mode: normal;
}
</style>
