<script setup lang="ts">
import SiteWorkspaceHeader from '~/features/navigation/components/SiteWorkspaceHeader.vue'
</script>

<template>
  <div class="space-y-4">
    <SiteWorkspaceHeader />
    <slot />
  </div>
</template>
