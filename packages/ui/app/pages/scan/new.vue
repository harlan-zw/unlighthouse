<script setup lang="ts">
import NewScanForm from '~/features/scan/components/NewScanForm.vue'

const route = useRoute()
const initialUrl = (route.query.url as string) || ''

usePageTitle('Run scan')
</script>

<template>
  <div class="mx-auto max-w-lg space-y-4">
    <UiPageHeader title="Run scan" flush :border="false" />

    <NewScanForm :initial-url="initialUrl" focused />
  </div>
</template>
