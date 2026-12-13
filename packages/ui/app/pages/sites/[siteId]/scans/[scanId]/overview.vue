<script setup lang="ts">
import { scanLinkPath } from '~/features/scan/scan-links'

const route = useRoute()
const siteId = String(route.params.siteId || '')
const scanId = String(route.params.scanId || '')

await navigateTo({
  path: scanLinkPath(siteId, scanId),
  query: route.query,
  hash: route.hash,
}, { replace: true })
</script>

<template>
  <div />
</template>
