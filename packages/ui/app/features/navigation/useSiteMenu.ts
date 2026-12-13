import type { DropdownMenuItem } from '@nuxt/ui'
import { toast } from 'vue-sonner'
import { siteSwitchDestination } from '~/features/navigation/site-switch'
import { originOf } from '~/features/sites/site-url'
import { siteSlug } from '~/utils/site'

export interface SiteMenuEntry {
  label: string
  slug: string
  url: string
  description: string
  group: string | null
}

export function useSiteMenu() {
  const route = useRoute()
  const router = useRouter()
  const api = useApi()
  const isStatic = useIsStatic()
  const { openRunScan } = useRunScanModal()
  const switching = ref(false)

  const slug = computed(() => String(route.params.siteId || ''))
  const { data, error, status, refresh } = useApiQuery('sites.list', () => ({}))

  const sites = computed<SiteMenuEntry[]>(() => (data.value?.sites ?? []).map(site => ({
    label: site.name || siteSlug(site.url),
    slug: siteSlug(site.url),
    url: site.url,
    description: siteSlug(site.url),
    group: site.group,
  })))

  const currentSite = computed(() => sites.value.find(site => site.slug === slug.value))
  const { data: unregisteredHistoryData } = useApiQuery(
    'history.list',
    () => ({ page: 1, pageSize: 200 }),
    {
      key: () => `sitemenu:history:${slug.value}`,
      // Wait for sites.list to resolve before deciding the origin is unregistered.
      enabled: computed(() => Boolean(data.value) && Boolean(slug.value) && !currentSite.value),
      staleTime: 60_000,
    },
  )
  const historyMatchedOrigin = computed(() => {
    const match = (unregisteredHistoryData.value?.items ?? []).find(item => siteSlug(item.site) === slug.value)
    return match
      ? originOf(match.site)
      : undefined
  })
  const currentSiteUrl = computed(() => currentSite.value?.url || historyMatchedOrigin.value || (slug.value
    ? `https://${slug.value}`
    : ''))
  const name = computed(() => currentSite.value?.label || slug.value)
  const otherCount = computed(() => sites.value.filter(site => site.slug !== slug.value).length)

  const selectItems = computed(() => {
    const grouped = new Map<string, SiteMenuEntry[]>()
    for (const site of sites.value) {
      const group = site.group || ''
      const bucket = grouped.get(group) ?? []
      bucket.push(site)
      grouped.set(group, bucket)
    }
    return [
      ...grouped.entries(),
    ].map(([group, bucket]) => [
      ...(group || grouped.size > 1
        ? [
            {
              type: 'label' as const,
              label: group || 'Ungrouped',
              slug: `group:${group}`,
              url: '',
              description: '',
              group,
            },
          ]
        : []),
      ...bucket,
    ])
  })

  async function switchSite(value: string) {
    const target = sites.value.find(site => site.slug === value)
    if (!target || value === slug.value || switching.value)
      return
    switching.value = true
    const source = {
      path: route.path,
      query: { ...route.query },
      hash: route.hash,
    }
    const history = route.params.scanId
      ? await api['history.list']({ site: target.url, page: 1, pageSize: 1 })
          .then(res => ({ _tag: 'ok' as const, data: res }))
          .catch(err => ({
            _tag: 'err' as const,
            error: normalizeApiError(err),
          }))
      : undefined
    if (history?._tag === 'err')
      toast.error('Could not load scan history. Opening the site.', { description: history.error.message })
    const latestScanId = history?._tag === 'ok'
      ? history.data.items[0]?.scanId
      : undefined
    await router.push(siteSwitchDestination(source, value, latestScanId))
      .finally(() => { switching.value = false })
  }

  function buildDropdownItems(onNavigate?: () => void): DropdownMenuItem[][] {
    const grouped = new Map<string, SiteMenuEntry[]>()
    for (const site of sites.value) {
      const group = site.group || ''
      const bucket = grouped.get(group) ?? []
      bucket.push(site)
      grouped.set(group, bucket)
    }

    const groups: DropdownMenuItem[][] = [
      ...grouped.entries(),
    ].map(([group, bucket]) => [
      ...(group || grouped.size > 1
        ? [
            { type: 'label' as const, label: group || 'Ungrouped' },
          ]
        : []),
      ...bucket.map(site => ({
        label: site.label,
        siteSlug: site.slug,
        active: site.slug === slug.value,
        onSelect: () => {
          onNavigate?.()
          void switchSite(site.slug)
        },
      })),
    ])

    const footer: DropdownMenuItem[] = [
      ...(sites.value.length > 1
        ? [
            {
              label: 'All sites',
              icon: 'i-lucide-layout-grid',
              to: '/?all=1',
              onSelect: () => onNavigate?.(),
            },
          ]
        : []),
      ...(!isStatic
        ? [
            {
              label: 'Run scan',
              icon: 'i-lucide-radar',
              onSelect: () => {
                onNavigate?.()
                openRunScan(currentSiteUrl.value || undefined)
              },
            },
          ]
        : []),
    ]

    if (footer.length)
      groups.push(footer)

    return groups
  }

  return {
    slug,
    sites,
    currentSite,
    currentSiteUrl,
    name,
    otherCount,
    selectItems,
    error,
    status,
    refresh,
    switching,
    switchSite,
    buildDropdownItems,
  }
}
