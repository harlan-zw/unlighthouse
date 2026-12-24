<script setup lang="ts">
import type { TogglePillOption } from '#layers/design-system/app/components/element/UiTogglePill.vue'
import type { SiteHomeRow } from '~/features/sites/home'
import ScanLauncher from '~/features/scan/components/ScanLauncher.vue'
import DroppedSiteCard from '~/features/sites/components/DroppedSiteCard.vue'
import SiteFormModal from '~/features/sites/components/SiteFormModal.vue'
import SiteMenu from '~/features/sites/components/SiteMenu.vue'
import SiteTile from '~/features/sites/components/SiteTile.vue'
import { filterSiteRows, siteGroupOptions, useSitesHome } from '~/features/sites/home'
import { useSitesRegistry } from '~/features/sites/registry'

definePageMeta({ middleware: 'root-landing' })
usePageTitle('Sites')

/** Below this many sites, reading the list is faster than filtering it. */
const FILTER_FROM = 8

const isStatic = useIsStatic()
const confirm = useConfirm()
const registry = useSitesRegistry()
const {
  isLoading,
  historyError,
  sitesError,
  refreshHistory,
  refreshSites,
  rows,
  droppedRows,
  steadyRows,
  issuesOf,
  livePercent,
  siteLink,
} = useSitesHome({ withIssues: true })

// A scan can start and finish on another page, and the cached list would hide it.
onMounted(() => {
  void refreshHistory()
})

const searchQuery = ref('')
const selectedGroup = ref('all')
const groups = computed(() => siteGroupOptions(rows.value))
const showSearch = computed(() => rows.value.length > FILTER_FROM)
const groupOptions = computed<TogglePillOption<string>[]>(() => [
  { value: 'all', label: 'All' },
  ...groups.value.map(group => ({ value: group, label: group })),
])
watch(groups, (available) => {
  if (selectedGroup.value !== 'all' && !available.includes(selectedGroup.value))
    selectedGroup.value = 'all'
})
watch(showSearch, (visible) => {
  if (!visible)
    searchQuery.value = ''
})

const dropped = computed(() => filterSiteRows(droppedRows.value, searchQuery.value, selectedGroup.value))
const steady = computed(() => filterSiteRows(steadyRows.value, searchQuery.value, selectedGroup.value))
const noMatches = computed(() => rows.value.length > 0 && !dropped.value.length && !steady.value.length)

const loadError = computed(() => historyError.value || sitesError.value)
function retryLoad() {
  void refreshHistory()
  void refreshSites()
}

function clearFilters() {
  searchQuery.value = ''
  selectedGroup.value = 'all'
}

async function requestRemove(row: SiteHomeRow) {
  if (!row.registered)
    return
  await confirm({
    title: 'Remove site?',
    description: `This removes ${row.name} from the registry. Scan history will be preserved.`,
    confirmLabel: 'Remove site',
    cancelLabel: 'Keep site',
    tone: 'danger',
    action: () => registry.deleteSite(row.site.id),
  })
}

function edit(row: SiteHomeRow) {
  if (row.registered)
    registry.openEdit(row.site)
}
</script>

<template>
  <div class="pt-8 sm:pt-14">
    <ScanLauncher v-if="!isStatic" />
    <h1 v-else class="text-launch text-highlighted">
      Sites
    </h1>

    <!-- An unreachable host must not read as "no sites yet". -->
    <QueryError v-if="loadError" class="mt-10" :error="loadError" :on-retry="retryLoad" />

    <div v-else-if="isLoading" class="mt-12 grid gap-4 sm:grid-cols-2 lg:grid-cols-4" role="status" aria-label="Loading sites">
      <UiSkeleton v-for="n in 4" :key="n" class="h-[6.25rem] w-full rounded-(--ui-card-radius)" />
    </div>

    <p v-else-if="isStatic && !rows.length" class="mt-6 text-muted">
      No sites in this report.
    </p>

    <template v-else-if="rows.length">
      <div v-if="showSearch || groups.length > 1" class="mt-10 flex flex-wrap items-center gap-2">
        <UiInput
          v-if="showSearch"
          v-model="searchQuery"
          name="site-search"
          type="search"
          icon="search"
          placeholder="Filter sites"
          autocomplete="off"
          aria-label="Filter sites"
          class="w-full sm:w-64"
          :ui="{ base: 'min-h-11 lg:min-h-9' }"
        />
        <div v-if="groups.length > 1" class="max-w-full overflow-x-auto">
          <UiTogglePill v-model="selectedGroup" label="Filter by group" :options="groupOptions" />
        </div>
      </div>

      <UiEmptyState v-if="noMatches" class="mt-6" icon="search-x" title="No sites match your filter." compact>
        <UiButton purpose="secondary" @click="clearFilters">
          Clear filter
        </UiButton>
      </UiEmptyState>

      <section v-if="dropped.length" class="mt-10 sm:mt-12" aria-labelledby="dropped-sites">
        <h2 id="dropped-sites" class="text-sm! font-emphasis text-muted">
          Dropped since the last scan
        </h2>
        <ul class="mt-4 grid gap-4">
          <li v-for="row in dropped" :key="row.key">
            <DroppedSiteCard :row="row" :to="siteLink(row)" :live-percent="livePercent(row)" :issues="issuesOf(row)">
              <template v-if="!isStatic" #menu>
                <SiteMenu :row="row" @edit="edit(row)" @remove="requestRemove(row)" @register="registry.registerDirect(row)" />
              </template>
            </DroppedSiteCard>
          </li>
        </ul>
      </section>

      <section v-if="steady.length" class="mt-10 sm:mt-12" aria-labelledby="steady-sites">
        <div>
          <h2 id="steady-sites" class="text-sm! font-emphasis text-muted" :class="isStatic && !dropped.length ? 'sr-only' : ''">
            {{ dropped.length ? 'Steady' : 'Sites' }}
          </h2>
        </div>
        <ul class="mt-2 grid gap-4 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <li v-for="row in steady" :key="row.key" class="flex min-w-0">
            <SiteTile :row="row" :to="siteLink(row)" :live-percent="livePercent(row)" :issues="issuesOf(row)">
              <template v-if="!isStatic" #menu>
                <SiteMenu :row="row" @edit="edit(row)" @remove="requestRemove(row)" @register="registry.registerDirect(row)" />
              </template>
            </SiteTile>
          </li>
        </ul>
      </section>
    </template>

    <!-- Outside the lists, so it is there with no sites, or when every site dropped. -->
    <UiButton v-if="!isStatic && !loadError && !isLoading" purpose="quiet" size="sm" class="mt-4 -ml-2.5 min-h-11 text-muted lg:min-h-9" icon="add" @click="registry.openAdd()">
      Add site
    </UiButton>

    <SiteFormModal v-if="!isStatic" :registry="registry" />
  </div>
</template>
