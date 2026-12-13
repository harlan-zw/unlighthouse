<script setup lang="ts">
import type { ApiError } from '~/composables/useApiError'

interface Props {
  title: string
  device?: 'mobile' | 'desktop'
  routesTo?: string
  status: 'idle' | 'pending' | 'success' | 'error'
  report: unknown
  error?: ApiError | null
  onRetry?: () => void
  emptyMessage?: string
  loadingMessage?: string
}

const props = withDefaults(defineProps<Props>(), {
  error: null,
  emptyMessage: 'Run a scan to populate this pack.',
  loadingMessage: 'Loading pack report...',
})

useScanPageTitle(() => props.title)

const ready = computed(() => props.status !== 'pending' && !!props.report)
const scopeTooltip = computed(() => props.device
  ? `Totals summarize audited URLs for ${props.device}.`
  : 'Totals summarize distinct audited URLs, using mobile when both devices exist.')
</script>

<template>
  <div class="space-y-6">
    <UiPageHeader class="pack-page-header" :title="title" flush stack-actions-on-mobile>
      <template #actions>
        <div class="flex flex-wrap items-center gap-3">
          <UiChip v-if="device" purpose="count" class="capitalize">
            {{ device }}
          </UiChip>
          <UiHelpLabel :text="device ? device : 'Distinct URLs'" :tooltip="scopeTooltip" />
          <UiButton v-if="routesTo" purpose="link" size="sm" icon="list" :to="routesTo">
            View routes
          </UiButton>
        </div>
      </template>
    </UiPageHeader>

    <QueryError v-if="error" :error="error" :on-retry="onRetry" />

    <div v-else-if="status === 'pending'" class="space-y-3 py-2">
      <UiLoadingState :rows="3" />
      <p class="text-xs text-muted text-center">
        {{ loadingMessage }}
      </p>
    </div>

    <UiEmptyState v-else-if="!ready" icon="inbox" :title="emptyMessage" compact />

    <template v-else>
      <slot />
    </template>
  </div>
</template>
