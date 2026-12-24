<script setup lang="ts">
import type { CategoryScores } from '~/utils/brand-spark'
import { scoresLabel, scoreSparks } from '~/utils/brand-spark'

// The brand mark as a score graphic: one spark per category, scaled by score.
const { scores, width = 88, bloom = false } = defineProps<{
  scores: CategoryScores
  width?: number
  /** Open the sparks from their centres once, when the scores arrive. */
  bloom?: boolean
}>()

const sparks = computed(() => scoreSparks(scores))
const label = computed(() => scoresLabel(scores))
</script>

<template>
  <svg
    :width="width"
    :height="Math.round(width * 204 / 220)"
    viewBox="18 26 220 204"
    fill="none"
    role="img"
    :aria-label="label"
    class="ul-score-mark shrink-0 block"
  >
    <path
      v-for="(s, i) in sparks"
      :key="s.category"
      :d="s.d"
      class="ul-score-spark"
      :class="[`ul-score-spark--${s.role}`, bloom ? 'ul-score-spark--bloom' : '']"
      :style="bloom ? { animationDelay: `${i * 45}ms`, transformOrigin: `${s.cx}px 128px` } : undefined"
    />
  </svg>
</template>

<style scoped>
.ul-score-mark {
  isolation: isolate;
}

.ul-score-spark {
  mix-blend-mode: var(--ul-spark-blend, multiply);
}

.ul-score-spark--bloom {
  animation: ul-bloom 400ms var(--ease-spring) backwards;
}

@keyframes ul-bloom {
  from {
    opacity: 0;
    transform: scale(0.2);
  }
}

@media (prefers-reduced-motion: reduce) {
  .ul-score-spark--bloom {
    animation: none;
  }
}

.ul-score-spark--anchor {
  fill: var(--ul-spark-anchor);
  mix-blend-mode: normal;
}

.ul-score-spark--cyan {
  fill: var(--ul-spark-cyan);
}

.ul-score-spark--emerald {
  fill: var(--ul-spark-emerald);
}

.ul-score-spark--amber {
  fill: var(--ul-spark-amber);
}

.ul-score-spark--coral {
  fill: var(--ul-spark-coral);
}
</style>
