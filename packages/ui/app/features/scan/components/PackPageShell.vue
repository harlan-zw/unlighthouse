<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import type { UiTabLink } from '#layers/design-system/app/components/element/UiTabs.vue'
import type { ApiError } from '~/composables/useApiError'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { ICON_ROLES } from '#layers/design-system/shared/icons'
import CategorySpark from '~/components/CategorySpark.vue'
import { partitionPackLinks } from '~/features/navigation/pack-triage'
import { resolvePackCaveat } from '~/features/scan/components/packs/pack-caveat'
import { routeParamString, useScanBase } from '~/features/scan/route-context'
import { useScanStore } from '~/stores/scan'
import { categorySparkForTab } from '~/utils/brand-spark'

interface Props {
  title: string
  pack?: string
  device?: 'mobile' | 'desktop'
  status: 'idle' | 'pending' | 'success' | 'error'
  report: unknown
  error?: ApiError | null
  onRetry?: () => void
  emptyMessage?: string
  loadingMessage?: string
}

const props = withDefaults(defineProps<Props>(), {
  error: null,
  emptyMessage: 'Run a scan to populate this check.',
  loadingMessage: 'Loading check report…',
})

useScanPageTitle(() => props.title)

const PACK_ORDER = [
  'cwv',
  'insights',
  'images',
  'js-bundle',
  'a11y-quick-wins',
  'seo-basics',
  'best-practices',
  'crux',
  'agentic-browsing',
]

const route = useRoute()
const router = useRouter()
const api = useApi()
const store = useScanStore()
const { scanId, scanBase } = useScanBase()

const currentPackName = computed(() => props.pack || routeParamString(route.params.pack) || '')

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

const deviceQuery = computed(() => selectedDevice.value
  ? `?device=${selectedDevice.value}`
  : '')

const { data: packListData } = useApiQuery('pack.list', () => ({}))

const { data: packSummariesResponse, refresh: refreshPackSummaries } = useApiQuery(
  'pack.summaries',
  () => ({
    scanId: scanId.value,
    device: selectedDevice.value,
  }),
  {
    enabled: computed(() => Boolean(scanId.value)),
    staleTime: 30_000,
  },
)
const packSummariesData = computed(() => packSummariesResponse.value?.packs ?? null)
const summaryByName = computed(() => new Map((packSummariesData.value ?? []).map(s => [s.name, s])))

watch(() => [store.scanId, store.isFinished] as const, ([id, finished]) => {
  if (finished && id && id === scanId.value)
    void refreshPackSummaries()
})

const sortedPackInputs = computed(() => [
  ...(packListData.value?.packs ?? []),
]
  .filter(pack => pack.name !== 'overview')
  .sort((a, b) => {
    const ai = PACK_ORDER.indexOf(a.name)
    const bi = PACK_ORDER.indexOf(b.name)
    return ai !== -1 || bi !== -1
      ? (ai === -1
          ? PACK_ORDER.length
          : ai) - (bi === -1
          ? PACK_ORDER.length
          : bi)
      : a.name.localeCompare(b.name)
  })
  .map(pack => ({
    name: pack.name,
    tab: pack.ui.tab,
    to: `${scanBase.value}/packs/${pack.name}${deviceQuery.value}`,
    icon: pack.ui.icon && pack.ui.icon in ICON_ROLES
      ? pack.ui.icon
      : 'archive',
    active: () => currentPackName.value === pack.name,
  })))

const partitionedChecks = computed(() => partitionPackLinks(
  sortedPackInputs.value,
  packSummariesData.value,
  currentPackName.value || undefined,
))

const packInputByTo = computed(() => new Map(sortedPackInputs.value.map(pack => [pack.to, pack])))

const primaryCheckLinks = computed(() => partitionedChecks.value.primary.map((link) => {
  const input = packInputByTo.value.get(String(link.to))
  const summary = input
    ? summaryByName.value.get(input.name)
    : undefined
  return {
    name: input?.name ?? link.label,
    label: link.label,
    to: link.to,
    badge: link.badge,
    active: link.active,
    criticalCount: summary?.criticalCount ?? 0,
  }
}))

const checkTabLinks = computed<UiTabLink[]>(() =>
  primaryCheckLinks.value.map(check => ({
    label: check.label,
    to: check.to,
    active: check.active,
  })),
)

const checkMetaByLabel = computed(() =>
  new Map(primaryCheckLinks.value.map(check => [check.label, check])),
)

const otherCheckLinks = computed(() => partitionedChecks.value.other)

const otherDropdownItems = computed<DropdownMenuItem[][]>(() => {
  if (!otherCheckLinks.value.length)
    return []
  return [
    otherCheckLinks.value.map(link => ({
      label: link.label,
      icon: link.icon,
      to: link.to,
    })),
  ]
})

const ready = computed(() => props.status !== 'pending' && !!props.report)

const caveatLine = computed(() => ready.value
  ? resolvePackCaveat(props.report)
  : null)
</script>

<template>
  <div class="space-y-3">
    <div
      v-if="primaryCheckLinks.length || otherCheckLinks.length"
      class="flex items-center justify-between gap-2"
    >
      <UiTabs
        v-if="checkTabLinks.length"
        kind="subnav"
        :links="checkTabLinks"
        aria-label="Checks"
        class="min-w-0"
      >
        <template #leading="{ link }">
          <CategorySpark
            v-if="categorySparkForTab(link.label)"
            :category="categorySparkForTab(link.label)!"
            :size="14"
          />
        </template>
        <template #trailing="{ link }">
          <template v-if="checkMetaByLabel.get(link.label)">
            <UiSeverityDot
              v-if="checkMetaByLabel.get(link.label)!.criticalCount > 0"
              severity="error"
            />
            <span
              v-if="checkMetaByLabel.get(link.label)!.badge"
              class="tabular-nums text-muted"
            >{{ (checkMetaByLabel.get(link.label)!.criticalCount > 0 ? '' : '· ') + checkMetaByLabel.get(link.label)!.badge }}</span>
          </template>
        </template>
      </UiTabs>

      <UDropdownMenu
        v-if="otherDropdownItems.length"
        :items="otherDropdownItems"
        :content="{ align: 'end' }"
      >
        <UiButton
          purpose="secondary"
          size="xs"
          trailing-icon="chevron-down"
          class="min-h-11 shrink-0 whitespace-nowrap lg:min-h-7"
        >
          Other ({{ otherCheckLinks.length }})
        </UiButton>
      </UDropdownMenu>
    </div>

    <UiPageHeader class="pack-page-header" :title="title" flush :border="false" stack-actions-on-mobile>
      <template #actions>
        <div v-if="hasMultipleDevices || $slots.actions" class="flex flex-wrap items-center gap-3">
          <UiTogglePill
            v-if="hasMultipleDevices"
            v-model="activeDevice"
            size="sm"
            label="Filter by device"
            :options="[
              { value: 'all', label: 'All' },
              { value: 'mobile', label: 'Mobile', icon: 'smartphone' },
              { value: 'desktop', label: 'Desktop', icon: 'monitor' },
            ]"
          />
          <slot name="actions" />
        </div>
      </template>
    </UiPageHeader>

    <QueryError v-if="error" :error="error" :on-retry="onRetry" />

    <UiLoadingState v-else-if="status === 'pending'" :rows="3" />

    <UiEmptyState v-else-if="!ready" icon="layers" :title="emptyMessage" compact />

    <template v-else>
      <p v-if="caveatLine" class="text-xs text-muted">
        {{ caveatLine }}
      </p>
      <slot />
    </template>
  </div>
</template>
