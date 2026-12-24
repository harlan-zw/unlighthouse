<script setup lang="ts">
import type { DropdownMenuItem } from '@nuxt/ui'
import { siteSwitchDestination } from '~/features/navigation/pack-triage'
import { useSitesHome } from '~/features/sites/home'

const { siteId, siteName } = defineProps<{ siteId: string, siteName: string }>()

const FILTER_FROM = 8

const route = useRoute()
const { rows } = useSitesHome()

const items = computed<DropdownMenuItem[][]>(() => [
  rows.value.map(row => ({
    label: row.name,
    host: row.slug,
    to: siteSwitchDestination(route, row.slug, row.latestScanId),
    exact: true,
    current: row.slug === siteId,
  })),
  [
    { label: 'All sites', to: '/?all=1', icon: 'layout' },
  ],
])

function field(item: DropdownMenuItem, key: 'host' | 'current') {
  return (item as DropdownMenuItem & { host?: string, current?: boolean })[key]
}
</script>

<template>
  <UDropdownMenu
    v-if="rows.length > 1"
    :items="items"
    :filter="rows.length > FILTER_FROM ? { placeholder: 'Filter sites' } : false"
    :filter-fields="['label', 'host']"
    :content="{ align: 'start', sideOffset: 6 }"
    :ui="{ content: 'w-72 max-h-96' }"
    :modal="false"
  >
    <UiButton
      purpose="quiet"
      size="sm"
      class="min-h-11 min-w-11 justify-center lg:min-h-8 lg:min-w-8"
      icon="chevron-down"
      :aria-label="`Switch site. Current site: ${siteName}`"
    />
    <template #item-leading="{ item }">
      <UiFavicon v-if="field(item, 'host')" :domain="String(field(item, 'host'))" :size="16" decorative class="shrink-0" />
      <UiIcon v-else name="layout" class="size-4 shrink-0 text-muted" aria-hidden="true" />
    </template>
    <template #item-trailing="{ item }">
      <UiIcon v-if="field(item, 'current')" name="check" class="size-3.5 shrink-0 text-highlighted" aria-hidden="true" />
    </template>
  </UDropdownMenu>
</template>
