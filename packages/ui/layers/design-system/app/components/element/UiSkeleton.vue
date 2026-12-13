<script setup lang="ts">
import { useAttrs } from 'vue'

defineOptions({ inheritAttrs: false })

/**
 * Deterministic skeleton loader that avoids SSR hydration mismatches.
 * Uses index-based pseudo-random sizing instead of Math.random().
 */
const {
  type = 'text',
  lines = 1,
  count = 1,
  index = 0,
  base = 160,
  range = 80,
} = defineProps<{
  /**
   * Skeleton shape. `text`/`bar`/`circle` size themselves from `base`/`index`;
   * `block` sets no width or height of its own, so the caller's utility classes
   * decide the box — use it whenever the placeholder must match a known layout
   * (a `w-full` row, a fixed-width label). The self-sizing types write an inline
   * `width`/`height`, which silently beats any `w-*`/`h-*` class passed in.
   *
   * The presets draw a whole page-level loading shape: `table-row` (a name
   * column and three value columns), `stat` (stat blocks in a grid), `chart`
   * (16 bars), and `card` (two-column cards). `count` sets how many.
   */
  type?: 'text' | 'bar' | 'circle' | 'block' | 'table-row' | 'stat' | 'chart' | 'card'
  /** Number of skeleton lines (text type only) */
  lines?: number
  /** Number of rows, stat blocks, or cards (presets only). The chart always draws 16 bars. */
  count?: number
  /** Seed index for deterministic width/height variation */
  index?: number
  /** Base size in px — text: width, bar: height percent, circle: diameter */
  base?: number
  /** Variation range in px or percent */
  range?: number
}>()

const attrs = useAttrs()

// Deterministic pseudo-random: produces consistent values for the same index on server + client
function seededValue(i: number): number {
  const x = Math.sin(i * 127.1 + 311.7) * 43758.5453
  return x - Math.floor(x) // 0..1
}

function textWidth(i: number): string {
  return `${Math.round(base + seededValue(i + index) * range)}px`
}

function barHeight(i: number): string {
  return `${Math.round(20 + Math.sin(i * 0.3) * 15 + seededValue(i + index) * 30)}%`
}
</script>

<template>
  <!-- Text rows (multiple lines = fragment, wrapped in div for class inheritance) -->
  <div v-if="type === 'text' && lines > 1" aria-hidden="true" v-bind="attrs" class="flex flex-col gap-2">
    <div
      v-for="i in lines"
      :key="i"
      class="ui-skeleton rounded h-3 max-w-full"
      :style="{ width: textWidth(i) }"
    />
  </div>

  <!-- Single text row -->
  <div
    v-else-if="type === 'text'"
    aria-hidden="true"
    v-bind="attrs"
    class="ui-skeleton rounded h-3 max-w-full"
    :style="{ width: textWidth(1) }"
  />

  <!-- Vertical chart bars -->
  <div
    v-else-if="type === 'bar'"
    aria-hidden="true"
    v-bind="attrs"
    class="ui-skeleton rounded-t w-full mt-auto"
    :style="{ height: barHeight(index) }"
  />

  <!-- Caller-sized box: no inline width/height, so `w-*`/`h-*` classes win -->
  <div
    v-else-if="type === 'block'"
    aria-hidden="true"
    v-bind="attrs"
    class="ui-skeleton rounded"
  />

  <!-- Circle -->
  <div
    v-else-if="type === 'circle'"
    aria-hidden="true"
    v-bind="attrs"
    class="ui-skeleton rounded-full"
    :style="{ width: `${base}px`, height: `${base}px` }"
  />

  <!-- Preset: table rows, a name column then three value columns -->
  <div v-else-if="type === 'table-row'" aria-hidden="true" v-bind="attrs" class="space-y-2">
    <div
      v-for="i in count"
      :key="i"
      class="grid grid-cols-[minmax(120px,2fr)_repeat(3,minmax(56px,1fr))] items-center gap-3"
    >
      <div class="ui-skeleton rounded h-3 max-w-full" :style="{ width: textWidth(i) }" />
      <div class="ui-skeleton rounded h-3 w-full" />
      <div class="ui-skeleton rounded h-3 w-2/3 justify-self-end" />
      <div class="ui-skeleton rounded h-3 w-1/2 justify-self-end" />
    </div>
  </div>

  <!-- Preset: stat blocks -->
  <div v-else-if="type === 'stat'" aria-hidden="true" v-bind="attrs" class="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
    <div v-for="i in count" :key="i" class="space-y-2 rounded-lg border border-default bg-muted p-3">
      <div class="ui-skeleton rounded h-3 w-20" />
      <div class="ui-skeleton rounded h-6 max-w-full" :style="{ width: textWidth(i + 10) }" />
      <div class="ui-skeleton rounded h-3 w-24" />
    </div>
  </div>

  <!-- Preset: a bar chart -->
  <div v-else-if="type === 'chart'" aria-hidden="true" v-bind="attrs" class="flex h-56 items-end gap-2">
    <div
      v-for="i in 16"
      :key="i"
      class="ui-skeleton rounded flex-1"
      :style="{ height: barHeight(i) }"
    />
  </div>

  <!-- Preset: cards -->
  <div v-else-if="type === 'card'" aria-hidden="true" v-bind="attrs" class="grid gap-3 sm:grid-cols-2">
    <div v-for="i in count" :key="i" class="space-y-3 rounded-lg border border-default bg-muted p-4">
      <div class="ui-skeleton rounded h-4 max-w-full" :style="{ width: textWidth(i) }" />
      <div class="ui-skeleton rounded h-3 w-full" />
      <div class="ui-skeleton rounded h-3 w-2/3" />
    </div>
  </div>
</template>

<!--
  Cross-fade reveal recipe (consumer responsibility):
    <Transition name="ui-skel-fade">
      <UiSkeleton v-if="loading" />
      <RealContent v-else />
    </Transition>
  with `.ui-skel-fade-enter-active{transition:opacity 160ms ease-out}`. Prevents pop-in.
-->
<style scoped>
.ui-skeleton {
  position: relative;
  background:
    linear-gradient(
      90deg,
      transparent 0%,
      color-mix(in srgb, var(--ui-bg-elevated) 70%, transparent) 50%,
      transparent 100%
    ),
    linear-gradient(
      90deg,
      var(--ui-bg-accented) 0%,
      var(--ui-bg-elevated) 40%,
      var(--ui-bg-accented) 80%
    );
  background-size: 200% 100%, 200% 100%;
  background-repeat: no-repeat;
  background-position: 200% 0, 200% 0;
  /* Single shimmer pass. A second, slower animation on the same
     `background-position` was fully overridden (last-declared animation wins)
     so it only doubled paint work with zero visual effect. */
  animation: ui-shimmer 1.6s ease-in-out infinite;
  box-shadow: var(--elevation-inset);
}

@keyframes ui-shimmer {
  0% { background-position: 200% 0, 0 0; }
  100% { background-position: -200% 0, 0 0; }
}

@media (prefers-reduced-motion: reduce) {
  .ui-skeleton {
    animation: none;
    background: var(--ui-bg-accented);
    opacity: 0.78;
  }
}
</style>
