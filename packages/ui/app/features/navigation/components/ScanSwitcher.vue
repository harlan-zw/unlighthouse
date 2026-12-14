<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { formatScanSwitcherLabel, scanSwitchDestination } from '~/features/navigation/pack-triage'
import { originOf } from '~/features/sites/site-url'
import { siteSlug } from '~/utils/site'

const props = defineProps<{
  siteId: string
  siteUrl: string
  scanId: string
  startedAt?: string | null
}>()

const emit = defineEmits<{ navigate: [] }>()

const route = useRoute()
const router = useRouter()
const { fmtRelTime, fmtTimestamp } = createFormatters()

const { data: globalHistory } = useApiQuery(
  'history.list',
  () => ({ page: 1, pageSize: 200 }),
)

const targetOrigin = computed(() => props.siteUrl
  ? (originOf(props.siteUrl) ?? props.siteUrl)
  : '')

const matchedGlobalScans = computed(() =>
  (globalHistory.value?.items ?? [])
    .filter(scan =>
      siteSlug(scan.site) === props.siteId
      || (targetOrigin.value && (originOf(scan.site) ?? scan.site) === targetOrigin.value),
    )
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt)),
)

const { data: siteHistory } = useApiQuery(
  'history.list',
  () => ({ site: props.siteUrl, page: 1, pageSize: 20 }),
  {
    enabled: computed(() => Boolean(props.siteUrl)),
  },
)

const scans = computed(() => {
  const byId = new Map<string, (typeof matchedGlobalScans.value)[number]>()
  for (const scan of siteHistory.value?.items ?? [])
    byId.set(scan.scanId, scan)
  for (const scan of matchedGlobalScans.value)
    byId.set(scan.scanId, scan)
  return Array.from(byId.values())
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
    .slice(0, 20)
})
const currentScan = computed(() => scans.value.find(scan => scan.scanId === props.scanId))

function formatShortDate(iso: string): string {
  const ms = Date.parse(iso)
  if (!Number.isNaN(ms) && (Date.now() - ms) < 86_400_000)
    return fmtRelTime(iso)
  return fmtTimestamp(iso, 'short')
}

const resolvedStartedAt = computed(() => currentScan.value?.startedAt || props.startedAt || null)

const triggerLabel = computed(() => resolvedStartedAt.value
  ? formatShortDate(resolvedStartedAt.value)
  : props.scanId.slice(0, 8))

const triggerTooltip = computed(() => currentScan.value
  ? formatScanSwitcherLabel(currentScan.value, formatShortDate)
  : resolvedStartedAt.value
    ? fmtTimestamp(resolvedStartedAt.value)
    : props.scanId)

const dropdownItems = computed<DropdownMenuItem[][]>(() => [
  scans.value.map(scan => ({
    label: formatScanSwitcherLabel(scan, formatShortDate),
    active: scan.scanId === props.scanId,
    onSelect: () => {
      emit('navigate')
      if (scan.scanId !== props.scanId)
        void router.push(scanSwitchDestination(route, props.siteId, scan.scanId))
    },
  })),
])

function isActiveItem(item: unknown): boolean {
  return Boolean(item && typeof item === 'object' && 'active' in item && (item as { active?: boolean }).active)
}
</script>

<template>
  <UDropdownMenu
    v-if="scans.length"
    :items="dropdownItems"
    :content="{ align: 'start', sideOffset: 6 }"
    :ui="{ content: 'w-72 max-h-80' }"
    :modal="false"
  >
    <UiTooltip :text="triggerTooltip" side="bottom" trigger-as="child">
      <button
        type="button"
        class="inline-flex min-h-11 lg:min-h-7 items-center gap-1 rounded-md px-2 py-1 font-mono text-xs text-muted transition-colors hover:bg-elevated hover:text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented cursor-pointer"
        aria-label="Switch scan"
      >
        <span class="truncate max-w-36">{{ triggerLabel }}</span>
        <UiIcon name="chevron-down" class="size-3 shrink-0" aria-hidden="true" />
      </button>
    </UiTooltip>

    <template #item-trailing="{ item }">
      <UiIcon v-if="isActiveItem(item)" name="check" class="size-3.5 text-highlighted shrink-0" aria-hidden="true" />
    </template>
  </UDropdownMenu>
  <span v-else class="px-1 font-mono text-xs text-muted">{{ triggerLabel }}</span>
</template>
