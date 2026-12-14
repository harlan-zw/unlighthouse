<script setup lang="ts">
import NewScanForm from '~/features/scan/components/NewScanForm.vue'

const route = useRoute()
const initialUrl = (route.query.url as string) || ''

usePageTitle('Run Scan')
</script>

<template>
  <div class="mx-auto max-w-lg space-y-4">
    <h1 class="text-title">
      Run scan
    </h1>

    <NewScanForm :initial-url="initialUrl" focused />
  </div>
</template>
