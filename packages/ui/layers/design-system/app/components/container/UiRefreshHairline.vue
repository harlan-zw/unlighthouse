<script setup lang="ts">
/**
 * The one moving mark of a refetch: a hairline sweep along the top edge of a
 * region that keeps its data on screen while a new read runs. The parent
 * positions itself `relative` and sets `aria-busy`; this mark is decorative.
 * Reduced motion holds it still (`.ui-swr-hairline` in global.css).
 */
</script>

<template>
  <div
    data-ui="UiRefreshHairline"
    aria-hidden="true"
    class="pointer-events-none absolute inset-x-0 top-0 z-10 h-px overflow-hidden rounded-full"
  >
    <div class="ui-swr-hairline h-full w-2/5" />
  </div>
</template>
