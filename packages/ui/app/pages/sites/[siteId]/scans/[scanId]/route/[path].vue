<script setup lang="ts">
import RouteDetailPanel from '~/features/scan/components/RouteDetailPanel.vue'
import { getScanId, routeParamString } from '~/features/scan/route-context'
import { routeDetailPath } from '~/features/scan/route-links'

definePageMeta({ layout: 'scan' })

const route = useRoute()
const scanId = computed(() => getScanId())
const routePath = computed(() => routeDetailPath(route.params.path))
const queryUrl = computed(() => routeParamString(route.query.url))
const queryDevice = computed(() => routeParamString(route.query.device))

useScanPageTitle(computed(() => `Route ${formatTitleRoutePath(routePath.value)}`))
</script>

<template>
  <RouteDetailPanel
    :scan-id="scanId"
    :path="routePath"
    :url="queryUrl"
    :device="queryDevice"
  />
</template>
