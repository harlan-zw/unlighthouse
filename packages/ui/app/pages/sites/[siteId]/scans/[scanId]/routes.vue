<script setup lang="ts">
import ScanRoutesTable from '~/features/scan/components/ScanRoutesTable.vue'

definePageMeta({ layout: 'scan' })
useScanPageTitle('Routes')
</script>

<template>
  <ScanRoutesTable />
</template>
