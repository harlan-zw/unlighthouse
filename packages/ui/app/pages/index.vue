<script setup lang="ts">
import type { Category } from '@unlighthouse/contracts'
import type { TogglePillOption } from '#layers/design-system/app/components/element/UiTogglePill.vue'
import type { UiTableColumn } from '#layers/design-system/app/shared/table'
import type { SiteHomeRow } from '~/features/sites/home'
import { h } from 'vue'
import { filterSiteRows, siteGroupOptions, useSitesHome } from '~/features/sites/home'
import { useSitesRegistry } from '~/features/sites/registry'
import { originOf } from '~/features/sites/site-url'
import { scoreBand } from '~/utils/scoring'
import { formatDisplayUrl, normalizeSiteUrl } from '~/utils/site-url'

definePageMeta({ middleware: 'onboarding' })
usePageTitle('Sites')
const isStatic = useIsStatic()
const { openRunScan } = useRunScanModal()
const confirm = useConfirm()

const { scoreToColor, scoreToLabel } = createScoreColorHelpers()

const FaviconC = resolveComponent('UiFavicon')
const SparklineC = resolveComponent('UiSparkline')
const ChipC = resolveComponent('UiChip')
const TooltipC = resolveComponent('UiTooltip')
const TableDashC = resolveComponent('UiTableDash')
const RelativeTimeC = resolveComponent('UiRelativeTime')

const {
  historyStatus,
  historyError,
  sitesError,
  refreshHistory,
  refreshSites,
  rows,
  isEmpty,
  activeScan,
  openActiveScan,
  openSite,
} = useSitesHome()

const {
  editing,
  formOpen,
  formUrl,
  formUrlError,
  formName,
  formGroup,
  saving,
  registeringKey,
  groupSuggestions,
  openAdd,
  openEdit,
  registerDirect,
  saveSite,
  deleteSite,
} = useSitesRegistry()

const searchQuery = ref('')
const selectedGroup = ref('all')

const availableGroups = computed(() => siteGroupOptions(rows.value))
const showSearchFilter = computed(() => rows.value.length > 4)
const showGroupFilter = computed(() => availableGroups.value.length > 1 || groupSuggestions.value.length > 1)
const showFilterBar = computed(() => showSearchFilter.value || showGroupFilter.value)
const groupFilterOptions = computed(() => availableGroups.value.length
  ? availableGroups.value
  : groupSuggestions.value)
const groupPillOptions = computed<TogglePillOption<string>[]>(() => [
  { value: 'all', label: 'All' },
  ...groupFilterOptions.value.map(group => ({ value: group, label: group })),
])

async function requestDeleteSite(row: SiteHomeRow) {
  if (!row.registered)
    return
  await confirm({
    title: 'Remove site?',
    description: `This removes ${row.name} from the registry. Scan history will be preserved.`,
    confirmLabel: 'Remove site',
    cancelLabel: 'Keep site',
    tone: 'danger',
    action: () => deleteSite(row.site.id),
  })
}

watch(groupFilterOptions, (groups) => {
  if (selectedGroup.value !== 'all' && !groups.includes(selectedGroup.value))
    selectedGroup.value = 'all'
})

const filteredRows = computed(() => filterSiteRows(rows.value, searchQuery.value, selectedGroup.value))
const hasActiveFilters = computed(() => Boolean(searchQuery.value.trim()) || selectedGroup.value !== 'all')

function clearFilters() {
  searchQuery.value = ''
  selectedGroup.value = 'all'
}

const editingUrlChanged = computed(() => {
  if (!editing.value)
    return false
  const normalized = normalizeSiteUrl(formUrl.value)
  if (!normalized)
    return false
  return originOf(normalized) !== originOf(editing.value.url)
})

const loadError = computed(() => historyError.value || sitesError.value)
function retryLoad() {
  refreshHistory()
  refreshSites()
}

const { scoreToRingColor } = createScoreColorHelpers()
function score100Color(v: number | null): string | undefined {
  if (v == null)
    return undefined
  const band = scoreBand(v / 100)
  return band === 'average' || band === 'poor'
    ? scoreToRingColor(v / 100)
    : undefined
}

// Sites table
const baseCatCols: Array<{ key: Category, label: string }> = [
  { key: 'performance', label: 'Perf' },
  { key: 'accessibility', label: 'A11y' },
  { key: 'seo', label: 'SEO' },
  { key: 'best-practices', label: 'BP' },
  { key: 'agentic-browsing', label: 'Agentic' },
]

const columns = computed<UiTableColumn<SiteHomeRow>[]>(() => {
  const activeCatCols = baseCatCols.filter(c =>
    c.key !== 'agentic-browsing' || rows.value.some(r => r.cats[c.key] != null),
  )
  const hasGroups = rows.value.some(r => Boolean(r.group))
  const hasTrends = rows.value.some(r => r.series.length >= 2)
  const groupColumn: UiTableColumn<SiteHomeRow> = {
    id: 'group',
    accessorFn: r => r.group ?? '',
    header: 'Group',
    align: 'left',
    cell: ({ row }) => {
      const group = row.original.group
      return group
        ? h(ChipC, { purpose: 'count' }, {
            default: () => group,
          })
        : h(TableDashC, { class: 'text-xs' })
    },
  }
  const trendColumn: UiTableColumn<SiteHomeRow> = {
    id: 'trend',
    header: 'Trend',
    enableSorting: false,
    align: 'left',
    cell: ({ row }) => row.original.series.length >= 2
      ? h(SparklineC, {
          data: row.original.series,
          color: score100Color(row.original.avg != null
            ? row.original.avg * 100
            : null),
          width: '100%',
          height: 20,
          preserveAspectRatio: 'none',
        })
      : h(TableDashC, { class: 'text-xs' }),
  }
  return [
    {
      accessorKey: 'name',
      header: 'Site',
      cell: ({ row }) => h('div', { class: 'flex items-center gap-3 min-w-0' }, [
        h(FaviconC, { domain: row.original.slug, size: 18, alt: `${row.original.name} favicon` }),
        h('div', { class: 'min-w-0' }, [
          h('div', { class: 'flex items-center gap-2 min-w-0' }, [
            h('span', { class: 'text-sm font-medium truncate' }, row.original.name),
            !row.original.registered && h(TooltipC, {
              title: 'Unregistered',
              description: 'Scan history exists for this origin, but it isn\'t in the registry.',
              triggerAs: 'button',
            }, {
              default: () => h(ChipC, { purpose: 'tag', size: 'xs' }, {
                default: () => 'Unregistered',
              }),
            }),
          ]),
          row.original.name !== row.original.slug
            ? h('span', {
                'class': 'block text-xs text-dimmed font-mono truncate',
                'aria-label': `Site ${formatDisplayUrl(row.original.url)}`,
              }, formatDisplayUrl(row.original.url))
            : null,
        ]),
      ]),
    },
    ...(hasGroups
      ? [groupColumn]
      : []),
    {
      id: 'avg',
      accessorFn: (r: SiteHomeRow) => r.avg ?? undefined,
      header: 'Score',
      sortUndefined: 'last',
      numeric: true,
      cell: ({ row }) => h('span', { class: `numerals-display text-sm font-semibold ${scoreToColor(row.original.avg)}` }, scoreToLabel(row.original.avg)),
    },
    ...activeCatCols.map((c): UiTableColumn<SiteHomeRow> => ({
      id: c.key,
      accessorFn: (r: SiteHomeRow) => r.cats[c.key] ?? undefined,
      header: c.label,
      sortUndefined: 'last' as const,
      numeric: true,
      cell: ({ row }) => {
        const v = row.original.cats[c.key]
        return h('span', { class: `text-xs font-semibold tabular-nums ${scoreToColor(v ?? null)}` }, scoreToLabel(v ?? null))
      },
    })),
    ...(hasTrends
      ? [trendColumn]
      : []),
    {
      id: 'last',
      accessorFn: (r: SiteHomeRow) => r.lastAt ?? '',
      header: 'Last scan',
      align: 'right',
      cell: ({ row }) => row.original.lastAt
        ? h(RelativeTimeC, { date: row.original.lastAt, format: 'narrow', class: 'text-xs text-muted tabular-nums' })
        : h(TableDashC, { class: 'text-xs' }),
    },
  ]
})
</script>

<template>
  <div class="space-y-4">
    <UModal v-if="!isStatic" v-model:open="formOpen" :title="editing ? 'Edit site' : 'Add site'" :ui="{ content: 'sm:max-w-md', body: 'p-4 sm:p-4' }">
      <template #body>
        <form id="site-form" class="space-y-4" @submit.prevent="saveSite">
          <UFormField name="site-url" label="URL" required :error="formUrlError || undefined">
            <UiInput id="site-url" v-model="formUrl" name="site-url" type="text" :autofocus="!editing" placeholder="example.com…" autocomplete="url" inputmode="url" enterkeyhint="done" autocapitalize="none" :spellcheck="false" aria-required="true" :aria-invalid="Boolean(formUrlError)" class="w-full font-mono" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
          </UFormField>
          <p v-if="editingUrlChanged" class="text-sm text-warning">
            Changing the URL creates a new site. The old one will remain.
          </p>
          <UFormField name="display-name" label="Display name" hint="optional">
            <UiInput id="display-name" v-model="formName" name="display-name" :autofocus="Boolean(editing)" :placeholder="editing?.name || 'example.com'" autocomplete="organization" class="w-full" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
          </UFormField>
          <UFormField name="site-group" label="Group" hint="optional">
            <UiInput id="site-group" v-model="formGroup" name="site-group" placeholder="Production or staging" autocomplete="off" class="w-full" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
            <div v-if="groupSuggestions.length" class="mt-2 flex flex-wrap gap-2" role="group" aria-label="Existing groups">
              <UiButton
                v-for="g in groupSuggestions"
                :key="g"
                :purpose="formGroup.trim() === g ? 'cta' : 'secondary'"
                size="xs"
                :aria-pressed="formGroup.trim() === g"
                class="min-h-11 sm:min-h-8"
                @click="formGroup = formGroup.trim() === g ? '' : g"
              >
                {{ g }}
              </UiButton>
            </div>
          </UFormField>
        </form>
      </template>
      <template #footer>
        <div class="flex w-full justify-end gap-2">
          <UiButton purpose="secondary" size="md" class="min-h-11 sm:min-h-8" @click="formOpen = false">
            Cancel
          </UiButton>
          <UiButton purpose="cta" size="md" type="submit" form="site-form" class="min-h-11 sm:min-h-8" :loading="saving" :disabled="saving" :aria-busy="saving">
            {{ saving ? 'Saving…' : editing ? 'Save site' : 'Add site' }}
          </UiButton>
        </div>
      </template>
    </UModal>

    <UiPageHeader title="Sites" flush>
      <template v-if="!isStatic && !isEmpty" #actions>
        <UiButton purpose="secondary" size="sm" icon="add" label="Add site" class="min-h-11 sm:min-h-8" @click="openAdd" />
        <UiButton purpose="cta" size="sm" icon="radar" class="min-h-11 sm:min-h-8" @click="openRunScan()">
          Run scan
        </UiButton>
      </template>
    </UiPageHeader>

    <!-- Active scan banner -->
    <button v-if="activeScan.isActive" type="button" class="w-full cursor-pointer rounded-(--ui-card-radius) border border-default bg-(--ui-card-bg) p-4 text-left shadow-(--ui-card-shadow) transition-colors hover:border-accented focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented" @click="openActiveScan">
      <div class="flex items-center justify-between mb-3">
        <div class="flex items-center gap-2">
          <UiSyncDot status="syncing" size="2" />
          <UiFavicon v-if="activeScan.site" :domain="activeScan.site" :size="16" decorative class="shrink-0" />
          <span class="text-sm font-medium">Scanning {{ formatDisplayUrl(activeScan.site) }}</span>
        </div>
        <span class="text-sm tabular-nums text-muted">{{ activeScan.scanned }}/{{ activeScan.total }}</span>
      </div>
      <UiMeter
        :value="activeScan.percent"
        :max="100"
        tone="neutral"
        size="sm"
        progress
        :label="`Scanning ${formatDisplayUrl(activeScan.site)}`"
        :value-text="`${activeScan.scanned} of ${activeScan.total} routes`"
      />
    </button>

    <!-- Failed to load sites or scans. Shown instead of the empty state so an
         unreachable backend doesn't read as "nothing registered yet". -->
    <QueryError v-if="loadError" :error="loadError" :on-retry="retryLoad" />

    <!-- Empty state -->
    <UiEmptyState
      v-else-if="isEmpty"
      icon="radar"
      :title="isStatic ? 'No sites in this report.' : 'Connect a site to run your first audit'"
      compact
    >
      <div v-if="!isStatic" class="flex items-center gap-2">
        <UiButton purpose="secondary" icon="add" @click="openAdd">
          Add site
        </UiButton>
        <UiButton purpose="cta" icon="radar" @click="openRunScan()">
          Run scan
        </UiButton>
      </div>
    </UiEmptyState>

    <template v-else>
      <div v-if="showFilterBar" class="flex flex-wrap items-center gap-2">
        <UiInput
          v-if="showSearchFilter"
          v-model="searchQuery"
          name="site-search"
          type="text"
          icon="search"
          placeholder="Filter sites…"
          autocomplete="off"
          aria-label="Filter sites"
          size="sm"
          class="w-full sm:w-64"
          :ui="{
            base: ['min-h-11 lg:min-h-8', searchQuery ? 'pe-8' : ''],
            trailing: 'pe-2',
          }"
        >
          <template v-if="searchQuery" #trailing>
            <UiButton
              purpose="quiet"
              size="xs"
              icon="close"
              aria-label="Clear filter"
              class="min-h-11 min-w-11 sm:min-h-6 sm:min-w-6"
              @click="searchQuery = ''"
            />
          </template>
        </UiInput>
        <div v-if="showGroupFilter" class="max-w-full overflow-x-auto">
          <UiTogglePill
            v-model="selectedGroup"
            size="sm"
            label="Filter by group"
            :options="groupPillOptions"
          />
        </div>
      </div>

      <UiEmptyState
        v-if="hasActiveFilters && !filteredRows.length"
        icon="search-x"
        title="No sites match your filter."
        compact
      >
        <UiButton purpose="quiet" size="sm" icon="filter-remove" @click="clearFilters">
          Clear filter
        </UiButton>
      </UiEmptyState>

      <UiTable v-else size="sm" class="site-results min-w-0 max-w-full" label="Sites" :columns="columns" :data="filteredRows" :loading="historyStatus === 'pending'" enable-sorting row-clickable row-hover row-id="key" @row-click="openSite">
        <template #actions="{ row }">
          <div class="flex items-center justify-end gap-1">
            <UiTooltip text="Scan history" trigger-as="child">
              <UiButton
                purpose="quiet"
                size="xs"
                icon="history"
                :to="`/sites/${encodeURIComponent(row.slug)}`"
                :aria-label="`Scan history for ${row.name}`"
                class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0"
                @click.stop
              />
            </UiTooltip>
            <UiButton v-if="isStatic" purpose="quiet" size="xs" icon="external" :aria-label="`Open ${row.name}`" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" @click.stop="openSite(row)" />
            <template v-else-if="row.registered">
              <UiTooltip text="Run scan" trigger-as="child">
                <UiButton purpose="quiet" size="xs" icon="radar" :aria-label="`Run scan for ${row.name}`" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" @click.stop="openRunScan(row.url)" />
              </UiTooltip>
              <UiTooltip text="Edit site" trigger-as="child">
                <UiButton purpose="quiet" size="xs" icon="edit" :aria-label="`Edit ${row.name}`" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" @click.stop="openEdit(row.site)" />
              </UiTooltip>
              <UiTooltip text="Remove site" trigger-as="child">
                <UiButton purpose="quiet" size="xs" icon="delete" :aria-label="`Delete ${row.name}`" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" @click.stop="requestDeleteSite(row)" />
              </UiTooltip>
            </template>
            <template v-else>
              <UiTooltip text="Run scan" trigger-as="child">
                <UiButton purpose="quiet" size="xs" icon="radar" :aria-label="`Run scan for ${row.name}`" class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0" @click.stop="openRunScan(row.url)" />
              </UiTooltip>
              <UiTooltip text="Register site" trigger-as="child">
                <UiButton
                  purpose="quiet"
                  size="xs"
                  icon="add"
                  :loading="registeringKey === row.key"
                  :aria-label="`Register ${row.name}`"
                  class="min-h-11 min-w-11 sm:min-h-0 sm:min-w-0"
                  @click.stop="registerDirect(row)"
                />
              </UiTooltip>
            </template>
          </div>
        </template>
      </UiTable>
    </template>
  </div>
</template>

<style scoped>
@media (max-width: 767px) {
  .site-results :deep(thead button) {
    min-height: 44px;
    min-width: 44px;
  }
}
</style>
