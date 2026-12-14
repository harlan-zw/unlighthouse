<script setup lang="ts">
import RouteDetailPanel from '~/features/scan/components/RouteDetailPanel.vue'
import { routeParamString } from '~/features/scan/route-context'
import { scanRouteLink } from '~/features/scan/route-links'

const route = useRoute()
const { isOpen, current, hasPrev, hasNext, closeInspect, stepInspect } = useRouteInspector()

const siteId = computed(() => routeParamString(route.params.siteId) ?? '')
const fullPageTo = computed(() => {
  const target = current.value
  if (!target || !siteId.value)
    return undefined
  const scanBase = `/sites/${encodeURIComponent(siteId.value)}/scans/${target.scanId}`
  return scanRouteLink(scanBase, target.path, target.device, target.url)
})

useCloseOnNavigation(() => route.path, () => {
  if (isOpen.value)
    closeInspect()
})
</script>

<template>
  <USlideover
    v-model:open="isOpen"
    side="right"
    :title="current?.path || 'Route detail'"
    description="Inspect route scores, metrics, and audit findings."
    :close="{ size: 'xs' }"
    :ui="{
      content: 'w-full sm:max-w-3xl',
      header: 'flex items-center justify-between gap-2 px-4 py-3 min-h-0',
      wrapper: 'min-w-0 flex-1',
      description: 'sr-only',
      close: 'static shrink-0',
    }"
  >
    <template #title>
      <div class="flex min-w-0 items-center gap-1.5">
        <UiTooltip text="Previous route" trigger-as="child">
          <UiButton
            purpose="quiet"
            size="xs"
            icon="chevron-left"
            :disabled="!hasPrev"
            aria-label="Previous route"
            class="min-h-11 min-w-11 lg:min-h-7 lg:min-w-7 justify-center shrink-0"
            @click="stepInspect(-1)"
          />
        </UiTooltip>
        <UiTooltip text="Next route" trigger-as="child">
          <UiButton
            purpose="quiet"
            size="xs"
            icon="chevron-right"
            :disabled="!hasNext"
            aria-label="Next route"
            class="min-h-11 min-w-11 lg:min-h-7 lg:min-w-7 justify-center shrink-0"
            @click="stepInspect(1)"
          />
        </UiTooltip>
        <UiTooltip v-if="current?.path" :text="current.path" side="bottom" trigger-as="span" class="min-w-0">
          <span class="block font-mono text-sm font-semibold truncate">
            {{ current.path }}
          </span>
        </UiTooltip>
        <span v-else class="font-mono text-sm font-semibold truncate min-w-0">
          Route detail
        </span>
      </div>
    </template>

    <template #actions>
      <UiButton
        v-if="fullPageTo"
        purpose="quiet"
        size="xs"
        trailing-icon="arrow-up-right"
        :to="fullPageTo"
        class="min-h-11 lg:min-h-7 shrink-0"
        @click="closeInspect"
      >
        Full page
      </UiButton>
    </template>

    <template #body>
      <RouteDetailPanel
        v-if="current"
        :scan-id="current.scanId"
        :path="current.path"
        :url="current.url"
        :device="current.device"
        in-slideover
      />
    </template>
  </USlideover>
</template>
