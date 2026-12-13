<script setup lang="ts">
import type { ApiError } from '~/composables/useApiError'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { resolvePackCaveat } from '~/features/scan/components/packs/pack-caveat'
import { useScanBase } from '~/features/scan/route-context'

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

const route = useRoute()
const router = useRouter()
const api = useApi()
const { scanId } = useScanBase()

const { data: scanMeta } = useApiQuery(
  'scan.meta',
  () => ({ scanId: scanId.value }),
)

const { data: deviceProbe } = useNuxtAsyncQuery<{ mobile: boolean, desktop: boolean }>(
  async () => {
    const readCount = (d: 'mobile' | 'desktop') =>
      api['scan.results']({
        scanId: scanId.value,
        device: d,
        page: 1,
        pageSize: 1,
      }).catch((err) => {
        logOperationalWarn('ui.optional_api_read_failed', err, { command: 'scan.results', feature: 'pack-shell' }, console)
        return null
      })
    const [mobile, desktop] = await Promise.all([
      readCount('mobile'),
      readCount('desktop'),
    ])
    return {
      mobile: (mobile?.total ?? 0) > 0,
      desktop: (desktop?.total ?? 0) > 0,
    }
  },
  {
    key: () => `scan-devices:${scanId.value}`,
  },
)

const hasMultipleDevices = computed(() => Boolean(
  (scanMeta.value?.summary?.devices?.length ?? 0) > 1
  || (deviceProbe.value?.mobile && deviceProbe.value?.desktop),
))

const activeDevice = computed<'all' | 'mobile' | 'desktop'>({
  get: () => {
    const fromProp = props.device
    if (fromProp === 'mobile' || fromProp === 'desktop')
      return fromProp
    const fromQuery = route.query.device
    if (fromQuery === 'mobile' || fromQuery === 'desktop')
      return fromQuery
    return 'all'
  },
  set: (next) => {
    void router.replace({
      query: {
        ...route.query,
        device: next === 'all'
          ? undefined
          : next,
      },
    })
  },
})

const selectedDevice = computed<'mobile' | 'desktop' | undefined>(() =>
  activeDevice.value === 'all'
    ? undefined
    : activeDevice.value,
)

const resolvedRoutesTo = computed(() => {
  if (!props.routesTo)
    return undefined
  if (!selectedDevice.value)
    return props.routesTo
  const [pathname = '', queryString = ''] = props.routesTo.split('?')
  const params = new URLSearchParams(queryString)
  params.set('device', selectedDevice.value)
  const suffix = params.toString()
  return suffix
    ? `${pathname}?${suffix}`
    : pathname
})

const ready = computed(() => props.status !== 'pending' && !!props.report)

const caveatLine = computed(() => ready.value
  ? resolvePackCaveat(props.report)
  : null)
</script>

<template>
  <div class="space-y-4">
    <UiPageHeader class="pack-page-header" :title="title" flush stack-actions-on-mobile>
      <template #actions>
        <div class="flex flex-wrap items-center gap-3">
          <UTabs
            v-if="hasMultipleDevices"
            v-model="activeDevice"
            :content="false"
            size="sm"
            :ui="{ trigger: 'min-h-11 min-w-11 md:min-h-8 md:min-w-0' }"
            :items="[
              { value: 'all', label: 'All' },
              { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
              { value: 'desktop', label: 'Desktop', icon: 'monitor' },
            ]"
          />
          <UiHelpLabel
            v-if="!selectedDevice"
            text="Distinct URLs"
            tooltip="Totals summarize distinct audited URLs, using mobile when both devices exist."
          />
          <UiButton v-if="resolvedRoutesTo" purpose="link" size="sm" icon="list" :to="resolvedRoutesTo">
            View routes
          </UiButton>
        </div>
      </template>
    </UiPageHeader>

    <QueryError v-if="error" :error="error" :on-retry="onRetry" />

    <UiLoadingState v-else-if="status === 'pending'" :rows="3" />

    <UiEmptyState v-else-if="!ready" icon="inbox" :title="emptyMessage" compact />

    <template v-else>
      <p v-if="caveatLine" class="text-xs text-muted">
        {{ caveatLine }}
      </p>
      <slot />
    </template>
  </div>
</template>
