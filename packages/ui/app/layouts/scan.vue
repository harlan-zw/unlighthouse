<script setup lang="ts">
import SiteWorkspaceHeader from '~/features/navigation/components/SiteWorkspaceHeader.vue'
import RouteInspectSlideover from '~/features/scan/components/RouteInspectSlideover.vue'

useScanSubscription()
</script>

<template>
  <div class="space-y-4">
    <SiteWorkspaceHeader />
    <slot />
    <RouteInspectSlideover />
  </div>
</template>
