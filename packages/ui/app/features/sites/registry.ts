import type { SiteHomeRow } from '~/features/sites/home'
import { computed, nextTick, ref, watch } from 'vue'
import { toast } from 'vue-sonner'
import { siteSlug } from '~/utils/site'
import { normalizeSiteUrl } from '~/utils/site-url'

export interface Site {
  id: string
  name: string
  url: string
  group: string | null
  createdAt: string
}

export function useSitesRegistry() {
  const { openRunScan } = useRunScanModal()

  // Site-list read for `groupSuggestions` only. The merged Sites home page
  // (features/sites/home.ts) owns the row-level `sites.list` read; nuxt-use-query
  // dedupes both against the same cache key.
  const { data: sitesData } = useApiQuery('sites.list', () => ({}))

  // Both write paths invalidate the list, so it refetches automatically
  // instead of the old manual `refresh()` after each call.
  const createSite = useApiMutation('sites.create', {
    invalidates: ['sites.list'],
  })
  const deleteSiteMutation = useApiMutation('sites.delete', {
    invalidates: ['sites.list'],
  })

  const editing = ref<Site | null>(null)
  const formOpen = ref(false)
  const formUrl = ref('')
  const formUrlError = ref('')
  const formName = ref('')
  const formGroup = ref('')
  const saving = createSite.isPending
  const registeringKey = ref<string | null>(null)

  const sites = computed(() => (sitesData.value?.sites ?? []) as Site[])

  function resetForm() {
    editing.value = null
    formUrl.value = ''
    formUrlError.value = ''
    formName.value = ''
    formGroup.value = ''
  }

  async function focusFormField(id: 'site-url' | 'display-name') {
    await nextTick()
    const target = document.getElementById(id)
    if (target instanceof HTMLInputElement)
      target.focus()
    else
      target?.querySelector<HTMLInputElement>('input')?.focus()
  }

  function openAdd() {
    resetForm()
    formOpen.value = true
    void focusFormField('site-url')
  }

  function openEdit(site: Site) {
    editing.value = site
    formUrl.value = site.url
    formName.value = site.name
    formGroup.value = site.group ?? ''
    formOpen.value = true
    void focusFormField('display-name')
  }

  // Prefills the add form with an origin discovered via scan history rather
  // than typed by hand. Used to register an unregistered origin from the
  // Sites home table.
  function openRegister(url: string) {
    resetForm()
    formUrl.value = url
    formName.value = siteSlug(url)
    formOpen.value = true
    void focusFormField('display-name')
  }

  async function registerDirect(row: Pick<SiteHomeRow, 'key' | 'url' | 'name'>) {
    const url = normalizeSiteUrl(row.url) ?? row.url
    registeringKey.value = row.key
    try {
      const result = await createSite.mutateSafe({
        url,
        name: row.name?.trim() || siteSlug(url),
      })
      if (result._tag === 'err') {
        toast.error('Site registration failed', {
          description: `${normalizeApiError(result.error).message}. Check the URL and retry.`,
        })
        return
      }
      toast.success('Site registered', { description: result.data.site.name })
    }
    finally {
      registeringKey.value = null
    }
  }

  async function saveSite() {
    if (!formUrl.value.trim()) {
      formUrlError.value = 'Enter a site URL.'
      await focusFormField('site-url')
      return
    }

    const url = normalizeSiteUrl(formUrl.value)
    if (!url) {
      formUrlError.value = 'Enter a valid web address, such as example.com.'
      await focusFormField('site-url')
      return
    }

    const result = await createSite.mutateSafe({
      url,
      name: formName.value.trim() || undefined,
      group: formGroup.value.trim() || null,
    })
    if (result._tag === 'err') {
      toast.error(editing.value ? 'Site update failed' : 'Site add failed', { description: `${normalizeApiError(result.error).message}. Check the URL and retry.` })
      return
    }
    toast.success(editing.value ? 'Site updated' : 'Site added')
    formOpen.value = false
  }

  async function deleteSite(id: string) {
    const result = await deleteSiteMutation.mutateSafe({ id })
    if (result._tag === 'err') {
      toast.error('Site delete failed', { description: `${normalizeApiError(result.error).message}. Check the scan host and retry.` })
      return
    }
    toast.success('Site removed')
  }

  function scanSite(url: string) {
    openRunScan(url)
  }

  const groupSuggestions = computed(() => {
    const groups = new Set<string>()
    for (const site of sites.value) {
      if (site.group?.trim())
        groups.add(site.group.trim())
    }
    return Array.from(groups).sort()
  })

  watch(formUrl, () => {
    formUrlError.value = ''
  })

  return {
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
    openRegister,
    registerDirect,
    saveSite,
    deleteSite,
    scanSite,
  }
}
