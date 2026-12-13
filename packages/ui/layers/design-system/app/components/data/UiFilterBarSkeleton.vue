<script setup lang="ts">
const {
  showSearch = true,
  showDate = true,
  showFilter = true,
  showMode = true,
  showMetrics = false,
  label = 'Loading filters',
} = defineProps<{
  showSearch?: boolean
  showDate?: boolean
  showFilter?: boolean
  showMode?: boolean
  showMetrics?: boolean
  label?: string
}>()
</script>

<template>
  <div
    data-ui="UiFilterBarSkeleton"
    role="toolbar"
    :aria-label="label"
    aria-busy="true"
    class="flex flex-col gap-2 min-w-0 select-none"
  >
    <span class="sr-only" role="status">{{ label }}</span>

    <!-- Line 1: exact 32px desktop / 44px touch silhouettes matching live toolbar geometry -->
    <div class="flex items-center gap-2 min-w-0" aria-hidden="true">
      <span
        v-if="showSearch"
        class="h-11 sm:h-8 w-44 sm:w-52 shrink-0 rounded-lg border border-default/60 bg-muted ui-filter-skeleton-bar"
      />
      <span
        v-if="showDate"
        class="h-11 sm:h-8 w-32 sm:w-40 shrink-0 rounded-lg bg-muted ui-filter-skeleton-bar"
      />
      <span
        v-if="showFilter"
        class="h-11 sm:h-8 w-20 shrink-0 rounded-lg bg-muted ui-filter-skeleton-bar"
      />
      <span class="flex-1 min-w-2" />
      <span
        v-if="showMode"
        class="hidden sm:inline-block h-8 w-28 shrink-0 rounded-lg bg-muted ui-filter-skeleton-bar"
      />
    </div>

    <!-- Optional Line 2: metric legend chip silhouettes (zero-CLS on chart pages) -->
    <div
      v-if="showMetrics"
      class="flex items-center gap-1.5 min-w-0 min-h-7"
      aria-hidden="true"
    >
      <span class="h-7 w-16 rounded-md bg-muted ui-filter-skeleton-bar" />
      <span class="h-7 w-24 rounded-md bg-muted ui-filter-skeleton-bar" />
      <span class="h-7 w-14 rounded-md bg-muted ui-filter-skeleton-bar" />
      <span class="h-7 w-20 rounded-md bg-muted ui-filter-skeleton-bar" />
    </div>
  </div>
</template>

<style scoped>
.ui-filter-skeleton-bar {
  background-image: linear-gradient(
    90deg,
    var(--ui-bg-muted) 0%,
    var(--ui-bg-elevated) 45%,
    var(--ui-bg-muted) 90%
  );
  background-size: 200% 100%;
  animation: ui-filter-skel-sweep 1.4s cubic-bezier(0.4, 0, 0.2, 1) infinite;
}

@keyframes ui-filter-skel-sweep {
  0% { background-position: 200% 0; }
  100% { background-position: -200% 0; }
}

@media (prefers-reduced-motion: reduce) {
  .ui-filter-skeleton-bar {
    animation: none;
    background-image: none;
  }
}
</style>
