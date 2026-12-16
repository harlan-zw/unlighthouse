<script setup lang="ts">
import type { CategoryScore } from '../../src/shared/protocol'
import { computed } from 'vue'
import { band, BAND_WORDS, score100 } from '../format'
import CategorySpark from './CategorySpark.vue'

const { category, selected = false, devBuild = false } = defineProps<{
  category: CategoryScore
  selected?: boolean
  /** Performance on a dev server measures unbundled modules. */
  devBuild?: boolean
}>()

defineEmits<{ select: [] }>()

const SIZE = 52
const STROKE = 4
const RADIUS = (SIZE - STROKE) / 2
const CIRCUMFERENCE = 2 * Math.PI * RADIUS

const scoreBand = computed(() => band(category.score))
const dash = computed(() => `${(category.score ?? 0) * CIRCUMFERENCE} ${CIRCUMFERENCE}`)
const delta = computed(() => {
  if (category.score == null || category.previousScore == null)
    return 0
  return Math.round(category.score * 100) - Math.round(category.previousScore * 100)
})
const label = computed(() => {
  const value = category.score == null
    ? 'no score'
    : `${score100(category.score)}, ${BAND_WORDS[scoreBand.value!]}`
  const change = delta.value
    ? `, ${delta.value > 0
      ? 'up'
      : 'down'} ${Math.abs(delta.value)} since the last audit`
    : ''
  return `${category.title}: ${value}${change}`
})
</script>

<template>
  <button
    type="button"
    class="dial"
    :class="[scoreBand && `dial--${scoreBand}`, { 'dial--selected': selected }]"
    :aria-pressed="selected"
    :aria-label="label"
    @click="$emit('select')"
  >
    <span class="ring">
      <svg :width="SIZE" :height="SIZE" :viewBox="`0 0 ${SIZE} ${SIZE}`" aria-hidden="true">
        <circle class="track" :cx="SIZE / 2" :cy="SIZE / 2" :r="RADIUS" :stroke-width="STROKE" />
        <circle
          class="value"
          :cx="SIZE / 2"
          :cy="SIZE / 2"
          :r="RADIUS"
          :stroke-width="STROKE"
          :stroke-dasharray="dash"
          stroke-linecap="round"
          :transform="`rotate(-90 ${SIZE / 2} ${SIZE / 2})`"
        />
      </svg>
      <span class="score numerals">{{ score100(category.score) }}</span>
    </span>
    <span class="title">
      <CategorySpark :category="category.id" />
      {{ category.title }}
      <abbr v-if="devBuild" class="dev" title="The dev server serves unbundled modules. Compare changes between audits, not the absolute score.">dev</abbr>
    </span>
    <span class="delta numerals" :class="delta > 0 ? 'delta--up' : delta < 0 ? 'delta--down' : ''" aria-hidden="true">
      <template v-if="delta">{{ delta > 0 ? '+' : '−' }}{{ Math.abs(delta) }}</template>
    </span>
  </button>
</template>

<style scoped>
.dial {
  display: flex;
  flex-direction: column;
  align-items: center;
  gap: 6px;
  min-width: 0;
  padding: 10px 6px 6px;
  border: 1px solid transparent;
  border-radius: var(--radius);
  background: transparent;
  cursor: pointer;
  transition: background-color 150ms var(--ease-standard), border-color 150ms var(--ease-standard);
}

.dial:hover {
  background: var(--hover);
}

.dial--selected,
.dial--selected:hover {
  border-color: var(--border-accented);
  background: var(--card);
}

.ring {
  position: relative;
  display: grid;
  place-items: center;
}

.track {
  fill: none;
  stroke: var(--border);
}

/* Passing scores stay neutral, so the warnings carry the colour. */
.value {
  fill: none;
  stroke: var(--border-accented);
  transition: stroke-dasharray 400ms var(--ease-standard);
}

.dial--good .value {
  stroke: var(--text-dimmed);
}

.dial--average .value {
  stroke: var(--warning-fill);
}

.dial--poor .value {
  stroke: var(--error-fill);
}

.score {
  position: absolute;
  font-size: 17px;
  color: var(--text-highlighted);
}

.dial--average .score {
  color: var(--warning);
}

.dial--poor .score {
  color: var(--error);
}

.title {
  display: block;
  max-width: 100%;
  font-size: 12px;
  line-height: 1.25;
  color: var(--text-muted);
  text-align: center;
  text-wrap: balance;
}

.title :deep(svg) {
  display: inline-block;
  margin-right: 4px;
  vertical-align: 0;
}

.title .dev {
  margin-left: 4px;
}

.dial--selected .title {
  color: var(--text-highlighted);
}

.dev {
  padding: 0 4px;
  border-radius: 999px;
  background: var(--bg-muted);
  box-shadow: var(--elevation-flat);
  font-family: var(--font-mono);
  font-size: 10px;
  text-decoration: none;
  color: var(--text-dimmed);
  cursor: help;
}

.delta {
  height: 16px;
  font-size: 11px;
  color: var(--text-dimmed);
}

.delta--up {
  color: var(--success);
}

.delta--down {
  color: var(--error);
}
</style>
