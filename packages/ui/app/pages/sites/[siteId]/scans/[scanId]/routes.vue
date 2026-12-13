<script setup lang="ts">
import ScanRoutesTable from '~/features/scan/components/ScanRoutesTable.vue'

// `fluid` lets the routes table use the full window width (SidebarShell drops
// its centered max-w-7xl column) so the data-dense table + thumbnails have room.
definePageMeta({ layout: 'scan', fluid: true })
useScanPageTitle('Routes')
</script>

<template>
  <ScanRoutesTable />
</template>
