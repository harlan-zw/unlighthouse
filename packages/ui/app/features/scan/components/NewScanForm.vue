<script setup lang="ts">
import type { Category, Device } from '@unlighthouse/contracts'
import type { UnlighthouseClient } from '@unlighthouse/contracts/client'
import type { PageLimitPreference } from '~/features/scan/recommendations'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'
import { useDebounceFn } from '@vueuse/core'
import { toast } from 'vue-sonner'
import { estimateScanDuration } from '~/features/scan/estimate'
import {
  effectivePageCount,
  recommendPageLimit,
} from '~/features/scan/recommendations'
import { scanLinkPath } from '~/features/scan/scan-links'
import { useScanStore } from '~/stores/scan'
import { siteSlug } from '~/utils/site'
import { normalizeSiteUrl } from '~/utils/site-url'

const props = withDefaults(defineProps<{
  initialUrl?: string
  hideCancel?: boolean
  cancelTo?: string
  emphasis?: boolean
  focused?: boolean
  inModal?: boolean
}>(), {
  initialUrl: '',
  hideCancel: false,
  cancelTo: '/',
  emphasis: false,
  focused: false,
  inModal: false,
})

const emit = defineEmits<{
  cancel: []
  started: [result: { scanId: string, site: string }]
}>()

type ScanPreviewResult = Awaited<ReturnType<UnlighthouseClient['scan.preview']>>
type ReadyPreview = Extract<ScanPreviewResult, { status: 'ready' }>
type BlockedPreview = Extract<ScanPreviewResult, { status: 'blocked' }>
type PreviewState
  = | { _tag: 'Idle' }
    | { _tag: 'Checking' }
    | { _tag: 'Ready', result: ReadyPreview }
    | { _tag: 'Blocked', result: BlockedPreview }
    | { _tag: 'Unavailable' }

const router = useRouter()
const api = useApi()
const store = useScanStore()
const isStatic = useIsStatic()
const UiCardC = resolveComponent('UiCard')

const { data: sitesData } = useApiQuery(
  'sites.list',
  () => ({}),
  {
    enabled: computed(() => !props.initialUrl && !isStatic),
  },
)
const knownSites = computed(() => sitesData.value?.sites ?? [])

const siteUrl = ref(props.initialUrl)
const siteUrlError = ref('')
const device = ref<Device | 'both'>('both')
const scanMode = ref<'site' | 'page'>('site')
const loading = ref(false)
const submitError = ref('')
const preview = ref<PreviewState>({ _tag: 'Idle' })
const pageLimit = ref<PageLimitPreference>({ _tag: 'Automatic', value: null })
let previewRequestId = 0
let activePreviewUrl: string | null = null

const scanModeOptions: Array<{
  value: 'site' | 'page'
  label: string
  icon: string
}> = [
  { value: 'site', label: 'Whole site', icon: 'globe' },
  { value: 'page', label: 'One page', icon: 'file' },
]

const deviceOptions: Array<{ label: string, value: Device | 'both', icon: string }> = [
  { label: 'Mobile', value: 'mobile', icon: 'smartphone' },
  { label: 'Desktop', value: 'desktop', icon: 'monitor' },
  { label: 'Both', value: 'both', icon: 'layers' },
]

const pageLimitPillOptions: Array<{ label: string, value: string }> = [
  { label: '10', value: '10' },
  { label: '50', value: '50' },
  { label: '100', value: '100' },
  { label: 'All', value: 'all' },
  { label: 'Custom', value: 'custom' },
]
const customPageLimitMode = ref(false)

const advancedOpen = ref(false)
const sampleSize = ref<number>(1)
const sampleSizePillOptions: Array<{ label: string, value: number }> = [
  { label: '1×', value: 1 },
  { label: '3×', value: 3 },
  { label: '5×', value: 5 },
]

const categoryOptions = [
  { value: 'performance', label: 'Performance', icon: 'gauge' },
  { value: 'accessibility', label: 'Accessibility', icon: 'accessibility' },
  { value: 'seo', label: 'SEO', icon: 'search' },
  { value: 'best-practices', label: 'Best practices', icon: 'shield-check' },
  { value: 'agentic-browsing', label: 'Agentic browsing', icon: 'bot' },
] as const satisfies readonly { value: Category, label: string, icon: string }[]
const allCategories = categoryOptions.map(category => category.value)
const selectedCategories = ref<Category[]>([...allCategories])
const ciBranch = ref('')
const ciHash = ref('')
const ciMessage = ref('')

const normalizedUrl = computed(() => normalizeSiteUrl(siteUrl.value))
const normalizedDomain = computed(() => normalizedUrl.value
  ? siteSlug(normalizedUrl.value)
  : '')
const showsHttpsPrefix = computed(() => {
  const trimmed = siteUrl.value.trim()
  if (!trimmed || !normalizedUrl.value)
    return false
  if (/^[a-z][a-z\d+.-]*:\/\//i.test(trimmed))
    return false
  if (/^https?(?::\/{0,2})?$/i.test(trimmed))
    return false
  return trimmed.includes('.') || trimmed.includes(':') || trimmed.toLowerCase().startsWith('localhost')
})

const estimatedUrlCount = computed(() => {
  if (!normalizedUrl.value)
    return null
  if (scanMode.value === 'page')
    return 1
  return preview.value._tag === 'Ready'
    ? preview.value.result.urlCount
    : null
})
const effectiveUrlCount = computed(() => {
  if (!estimatedUrlCount.value)
    return null
  if (scanMode.value === 'page')
    return 1
  return effectivePageCount(estimatedUrlCount.value, pageLimit.value)
})
const pageLimitValue = computed(() => pageLimit.value.value)
const pageLimitPresetModel = computed<string>({
  get() {
    if (customPageLimitMode.value)
      return 'custom'
    if (pageLimitValue.value === null)
      return 'all'
    if (pageLimitValue.value === 10 || pageLimitValue.value === 50 || pageLimitValue.value === 100)
      return String(pageLimitValue.value)
    return 'custom'
  },
  set(value: string) {
    if (value === 'custom') {
      customPageLimitMode.value = true
      void nextTick(focusCustomPageLimit)
      return
    }
    customPageLimitMode.value = false
    if (value === 'all') {
      selectPageLimitPreset(null)
      return
    }
    const parsed = Number(value)
    if (Number.isFinite(parsed) && parsed > 0)
      selectPageLimitPreset(parsed)
  },
})
const showCustomPageLimitInput = computed(() => pageLimitPresetModel.value === 'custom')

const DEVICE_SUMMARY_LABELS: Record<Device | 'both', string> = {
  both: 'Both',
  mobile: 'Mobile',
  desktop: 'Desktop',
}

const scanOptionsSummary = computed(() => {
  const parts = [
    scanMode.value === 'site'
      ? 'Whole site'
      : 'One page',
    DEVICE_SUMMARY_LABELS[device.value],
  ]
  if (scanMode.value === 'site' && pageLimitValue.value != null)
    parts.push(`${pageLimitValue.value} max`)
  if (sampleSize.value > 1)
    parts.push(`${sampleSize.value}×`)
  if (selectedCategories.value.length < allCategories.length)
    parts.push(`${selectedCategories.value.length}/${allCategories.length} checks`)
  if (ciBranch.value || ciHash.value || ciMessage.value)
    parts.push(ciBranch.value.trim() || 'CI')
  return parts.join(' · ')
})

const scanEstimate = computed(() => {
  if (scanMode.value === 'page') {
    return estimateScanDuration({
      urlCount: 1,
      device: device.value,
      sampleSize: sampleSize.value,
      categories: selectedCategories.value,
    })
  }
  if (!effectiveUrlCount.value)
    return null
  return estimateScanDuration({
    urlCount: effectiveUrlCount.value,
    device: device.value,
    sampleSize: sampleSize.value,
    categories: selectedCategories.value,
  })
})

function formatInlineDuration(minSeconds: number, maxSeconds: number): string {
  const midSeconds = Math.round((minSeconds + maxSeconds) / 2)
  if (midSeconds < 60)
    return '<1 min'
  const minutes = Math.max(1, Math.round(midSeconds / 60))
  if (minutes < 60)
    return `~${minutes} min`
  const hours = Math.floor(minutes / 60)
  const remainder = minutes % 60
  return remainder
    ? `~${hours}h ${remainder}m`
    : `~${hours}h`
}

const inlineEstimateLabel = computed(() => {
  if (!scanEstimate.value)
    return ''
  return formatInlineDuration(scanEstimate.value.minSeconds, scanEstimate.value.maxSeconds)
})

const deviceInlineSummary = computed(() => {
  const label = device.value === 'both'
    ? 'Mobile & desktop'
    : device.value === 'mobile'
      ? 'Mobile'
      : 'Desktop'
  return sampleSize.value > 1
    ? `${label} · ${sampleSize.value}×`
    : label
})

const scopeChecking = computed(() => preview.value._tag === 'Checking')
const canRunScan = computed(() => Boolean(normalizedUrl.value) && !loading.value)

const cancelTarget = computed(() => {
  if (props.cancelTo && props.cancelTo !== '/')
    return props.cancelTo
  const normalizedInitial = normalizeSiteUrl(props.initialUrl)
  if (normalizedInitial)
    return `/sites/${encodeURIComponent(siteSlug(normalizedInitial))}`
  return '/'
})

function validateSiteUrl(requireValue = false): boolean {
  if (!siteUrl.value.trim()) {
    siteUrlError.value = requireValue ? 'Enter a site URL to scan.' : ''
    return !requireValue
  }
  if (!normalizedUrl.value) {
    siteUrlError.value = 'Enter a valid web address, such as example.com.'
    return false
  }
  siteUrlError.value = ''
  return true
}

function focusUrlInput() {
  const el = document.getElementById('site-url')
  if (el instanceof HTMLInputElement)
    el.focus()
  else
    el?.querySelector<HTMLInputElement>('input')?.focus()
}

function clearSiteUrl() {
  siteUrl.value = ''
  siteUrlError.value = ''
  submitError.value = ''
  void nextTick(focusUrlInput)
}

async function runPreview(url: string | null) {
  if (!url || scanMode.value !== 'site')
    return
  if (preview.value._tag === 'Ready' && preview.value.result.site === url)
    return
  if (preview.value._tag === 'Checking' && activePreviewUrl === url)
    return

  const requestId = ++previewRequestId
  activePreviewUrl = url
  preview.value = { _tag: 'Checking' }
  const result = await api['scan.preview']({ site: url, mode: 'site' }).catch((error: unknown) => {
    logOperationalWarn('ui.optional_api_read_failed', error, {
      command: 'scan.preview',
      feature: 'new-scan-form',
    }, console)
    return null
  })
  if (requestId !== previewRequestId)
    return
  activePreviewUrl = null
  if (result?.status === 'ready') {
    preview.value = { _tag: 'Ready', result }
    pageLimit.value = recommendPageLimit(result.urlCount, pageLimit.value)
  }
  else if (result?.status === 'blocked') {
    preview.value = { _tag: 'Blocked', result }
  }
  else {
    preview.value = { _tag: 'Unavailable' }
  }
}

const debouncedPreview = useDebounceFn((url: string) => {
  void runPreview(url)
}, 350)

watch(() => props.initialUrl, (value) => {
  siteUrl.value = value
})

watch(siteUrl, () => {
  siteUrlError.value = ''
  submitError.value = ''
})

watch([normalizedUrl, scanMode], ([url, mode]) => {
  previewRequestId += 1
  activePreviewUrl = null
  preview.value = { _tag: 'Idle' }
  siteUrlError.value = ''
  submitError.value = ''
  if (pageLimit.value._tag === 'Automatic')
    pageLimit.value = { _tag: 'Automatic', value: null }
  if (url && mode === 'site')
    debouncedPreview(url)
})

onMounted(() => {
  if (props.focused)
    void nextTick(focusUrlInput)
  if (normalizedUrl.value && scanMode.value === 'site')
    void runPreview(normalizedUrl.value)
})

function selectKnownSite(url: string) {
  siteUrl.value = url
  siteUrlError.value = ''
  submitError.value = ''
  const target = normalizeSiteUrl(url)
  if (target && scanMode.value === 'site')
    void runPreview(target)
}

function focusCustomPageLimit() {
  const el = document.getElementById('max-routes')
  if (el instanceof HTMLInputElement)
    el.focus()
  else
    el?.querySelector<HTMLInputElement>('input')?.focus()
}

function selectPageLimitPreset(value: number | null) {
  pageLimit.value = { _tag: 'User', value }
}

function onCustomPageLimitInput(value: string | number) {
  if (value === '' || value == null) {
    pageLimit.value = { _tag: 'User', value: null }
    return
  }
  const parsed = Number(value)
  if (!Number.isFinite(parsed) || parsed < 1)
    return
  pageLimit.value = {
    _tag: 'User',
    value: Math.floor(parsed),
  }
}

function onCustomPageLimitBlur() {
  if (customPageLimitMode.value && pageLimitValue.value == null)
    customPageLimitMode.value = false
}

function handleSiteUrlBlur() {
  const url = normalizedUrl.value
  if (!validateSiteUrl() || !url || scanMode.value !== 'site' || preview.value._tag !== 'Idle')
    return
  void runPreview(url)
}

function handleCancel() {
  if (props.inModal)
    emit('cancel')
  else
    router.push(cancelTarget.value)
}

async function handleSubmit() {
  submitError.value = ''
  if (!validateSiteUrl(true)) {
    await nextTick()
    focusUrlInput()
    return
  }
  if (!canRunScan.value)
    return

  const url = normalizedUrl.value!
  const deviceValue: Device | [Device, ...Device[]] = device.value === 'both'
    ? ['mobile', 'desktop']
    : device.value
  const ciBuild = (ciBranch.value || ciHash.value || ciMessage.value)
    ? {
        branch: ciBranch.value || undefined,
        hash: ciHash.value || undefined,
        message: ciMessage.value || undefined,
      }
    : undefined
  const categories = selectedCategories.value.length === allCategories.length
    ? undefined
    : selectedCategories.value

  loading.value = true
  try {
    const result = await store.startScan(url, {
      device: deviceValue,
      mode: scanMode.value,
      sampleSize: sampleSize.value > 1
        ? sampleSize.value
        : undefined,
      maxRoutes: scanMode.value === 'site'
        ? pageLimitValue.value ?? undefined
        : undefined,
      categories,
      ciBuild,
    })
    toast.success('Scan started', { description: url })
    emit('started', { scanId: result.scanId, site: url })
    router.push(scanLinkPath(encodeURIComponent(siteSlug(url)), result.scanId))
  }
  catch (error) {
    if (error instanceof Error && error.name === 'ACTIVE_SCAN_CONFLICT') {
      toast.error('Scan already running', { description: 'Open the active scan or cancel it before starting another.' })
      if (store.scanId) {
        emit('started', { scanId: store.scanId, site: store.site || url })
        router.push(scanLinkPath(encodeURIComponent(siteSlug(store.site || url)), store.scanId))
      }
    }
    else {
      const message = normalizeApiError(error).message.replace(/[.\s]+$/, '')
      submitError.value = `${message}. Check the URL and retry.`
    }
  }
  finally {
    loading.value = false
  }
}
</script>

<template>
  <UiEmptyState
    v-if="isStatic"
    icon="archive"
    title="Scanning is unavailable in an offline report."
    description="Open a live Unlighthouse dashboard to start another scan."
  >
    <UiButton purpose="secondary" to="/">
      View report
    </UiButton>
  </UiEmptyState>

  <component :is="inModal ? 'div' : UiCardC" v-else v-bind="inModal ? {} : { size: 'sm', emphasis }">
    <form class="space-y-4" @submit.prevent="handleSubmit">
      <div class="space-y-2">
        <UFormField
          name="site-url"
          :label="scanMode === 'site' ? 'Site URL' : 'Page URL'"
          required
          :error="siteUrlError || undefined"
        >
          <UiInput
            id="site-url"
            v-model="siteUrl"
            name="site-url"
            type="text"
            :autofocus="focused"
            :placeholder="scanMode === 'site' ? 'example.com' : 'example.com/pricing'"
            autocomplete="url"
            inputmode="url"
            enterkeyhint="go"
            autocapitalize="none"
            :spellcheck="false"
            aria-required="true"
            :aria-invalid="Boolean(siteUrlError)"
            class="w-full font-mono"
            :ui="{
              leading: 'ps-3 gap-1.5 pointer-events-none',
              trailing: 'pe-2',
              base: [
                'min-h-11 lg:min-h-9 font-mono',
                showsHttpsPrefix ? 'ps-[calc(2.375rem+8ch)]' : 'ps-9',
                siteUrl ? 'pe-9' : 'pe-3',
              ],
            }"
            @blur="handleSiteUrlBlur"
          >
            <template #leading>
              <UiFavicon
                v-if="normalizedDomain"
                :domain="normalizedDomain"
                :size="16"
                decorative
                class="shrink-0"
              />
              <UiIcon
                v-else
                name="globe"
                class="size-4 shrink-0 text-dimmed"
                aria-hidden="true"
              />
              <span
                v-if="showsHttpsPrefix"
                class="font-mono text-base/5 text-dimmed select-none md:text-sm"
                aria-hidden="true"
              >https://</span>
            </template>
            <template #trailing>
              <button
                v-if="siteUrl"
                type="button"
                aria-label="Clear URL"
                class="relative inline-flex size-6 items-center justify-center rounded-md text-dimmed transition-colors hover:text-highlighted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented after:absolute after:-inset-2 after:content-['']"
                @click="clearSiteUrl"
              >
                <UiIcon name="close" class="size-3.5" aria-hidden="true" />
              </button>
            </template>
          </UiInput>
        </UFormField>

        <div v-if="!initialUrl && knownSites.length" class="flex flex-wrap items-center gap-2">
          <button
            v-for="site in knownSites"
            :key="site.id"
            type="button"
            class="inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-md border px-2 py-1 text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accented"
            :class="normalizedUrl === normalizeSiteUrl(site.url)
              ? 'border-accented bg-elevated text-highlighted font-medium'
              : 'border-default text-muted hover:bg-elevated/50 hover:text-default'"
            @click="selectKnownSite(site.url)"
          >
            <UiFavicon :domain="siteSlug(site.url)" :size="12" alt="" />
            <span>{{ site.name || siteSlug(site.url) }}</span>
          </button>
        </div>

        <p
          id="site-scope-status"
          class="flex min-h-5 items-center gap-2 text-xs text-muted"
          role="status"
          aria-live="polite"
        >
          <template v-if="scopeChecking">
            <span class="size-1.5 shrink-0 rounded-full bg-dimmed motion-safe:animate-pulse" aria-hidden="true" />
            <span>Checking…</span>
          </template>

          <template v-else-if="scanMode === 'page' && normalizedUrl && scanEstimate">
            <span class="truncate">
              <span class="font-medium text-default tabular-nums">1</span>
              target URL ·
              <span class="tabular-nums">{{ inlineEstimateLabel }}</span>
            </span>
          </template>

          <template v-else-if="scanMode === 'page'">
            <span class="truncate">One page · {{ deviceInlineSummary }}</span>
          </template>

          <template v-else-if="preview._tag === 'Ready'">
            <span class="truncate">
              <template v-if="effectiveUrlCount && effectiveUrlCount < preview.result.urlCount">
                <span class="font-medium text-default tabular-nums">{{ effectiveUrlCount }}</span>
                of
                <span class="tabular-nums">{{ preview.result.urlCount }}</span>
                {{ preview.result.source === 'sitemap' ? 'indexable' : 'linked' }} URLs
              </template>
              <template v-else>
                <span class="font-medium text-default tabular-nums">{{ preview.result.urlCount }}</span>
                {{ preview.result.source === 'sitemap' ? 'indexable' : 'linked' }}
                {{ preview.result.urlCount === 1 ? 'URL' : 'URLs' }}
              </template>
              <template v-if="inlineEstimateLabel">
                · <span class="tabular-nums">{{ inlineEstimateLabel }}</span>
              </template>
              <span v-if="preview.result.warnings.includes('cloudflare-trap-links')" class="text-warning">
                · trap links skipped
              </span>
            </span>
          </template>

          <template v-else-if="preview._tag === 'Blocked'">
            <span class="truncate">
              <span class="text-warning">{{ preview.result.reason === 'rate-limited' ? 'Rate limit active' : 'Cloudflare protection active' }}</span>
              · discovery runs at scan start
            </span>
          </template>

          <template v-else-if="preview._tag === 'Unavailable'">
            <span class="truncate">URL count unavailable · discovery runs at scan start</span>
          </template>

          <template v-else>
            <span class="truncate">Whole site · {{ deviceInlineSummary }}</span>
          </template>
        </p>
      </div>

      <UiDisclosure v-model:open="advancedOpen" label="Scan options">
        <template #actions>
          <UiChip v-if="!advancedOpen" purpose="count" size="xs" tabular class="ml-auto max-w-full">
            <span class="truncate">{{ scanOptionsSummary }}</span>
          </UiChip>
        </template>

        <div id="scan-advanced-options" class="space-y-4 rounded-lg border border-default bg-default/60 p-3">
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <UFormField name="scan-mode" label="Scope">
              <UiTogglePill
                v-model="scanMode"
                size="xs"
                :options="scanModeOptions"
                label="Audit scope"
                class="w-fit max-w-full"
              />
            </UFormField>

            <UFormField name="device" label="Device">
              <UiTogglePill
                v-model="device"
                size="xs"
                :options="deviceOptions"
                label="Audit device"
                class="w-fit max-w-full"
              />
            </UFormField>
          </div>

          <div class="flex flex-wrap items-start gap-x-6 gap-y-3">
            <UFormField v-if="scanMode === 'site'" name="max-routes" label="Page limit">
              <div class="flex flex-wrap items-center gap-2">
                <UiTogglePill
                  v-model="pageLimitPresetModel"
                  size="xs"
                  :options="pageLimitPillOptions"
                  label="Page limit"
                  class="w-fit max-w-full"
                />
                <UiInput
                  v-if="showCustomPageLimitInput"
                  id="max-routes"
                  :model-value="pageLimitValue ?? ''"
                  name="max-routes"
                  type="number"
                  inputmode="numeric"
                  aria-label="Custom page limit"
                  placeholder="25"
                  size="xs"
                  :min="1"
                  :max="estimatedUrlCount || undefined"
                  class="w-24 font-mono"
                  :ui="{ base: 'min-h-11 sm:min-h-6 sm:h-[26px] font-mono' }"
                  @update:model-value="onCustomPageLimitInput"
                  @blur="onCustomPageLimitBlur"
                />
              </div>
            </UFormField>

            <UFormField name="sample-size" label="Repeat runs">
              <UiTogglePill
                v-model="sampleSize"
                size="xs"
                :options="sampleSizePillOptions"
                label="Repeat runs"
                class="w-fit max-w-full"
              />
            </UFormField>
          </div>

          <fieldset class="space-y-2">
            <legend class="text-sm font-medium">
              Categories
            </legend>
            <div class="flex flex-wrap gap-2">
              <label
                v-for="cat in categoryOptions"
                :key="cat.value"
                class="cursor-pointer"
                :class="selectedCategories.length === 1 && selectedCategories.includes(cat.value) ? 'cursor-not-allowed opacity-70' : ''"
              >
                <input
                  v-model="selectedCategories"
                  class="peer sr-only"
                  type="checkbox"
                  name="categories"
                  :value="cat.value"
                  :disabled="selectedCategories.length === 1 && selectedCategories.includes(cat.value)"
                >
                <span
                  class="inline-flex min-h-11 sm:min-h-8 items-center gap-1.5 rounded-md border border-default px-2.5 py-1 text-xs text-muted opacity-75 transition-colors hover:bg-elevated/50 peer-checked:opacity-100 peer-checked:border-accented peer-checked:bg-elevated peer-checked:text-highlighted peer-checked:font-medium peer-focus-visible:ring-2 peer-focus-visible:ring-accented"
                >
                  <UiIcon :name="selectedCategories.includes(cat.value) ? 'check' : cat.icon" class="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ cat.label }}</span>
                </span>
              </label>
            </div>
          </fieldset>

          <UiDisclosure label="CI build metadata">
            <div class="space-y-3">
              <p class="text-xs text-muted">
                Leave blank to auto-fill from local git.
              </p>
              <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
                <UFormField name="ci-branch" label="Branch">
                  <UiInput id="ci-branch" v-model="ciBranch" name="ci-branch" placeholder="main" autocomplete="off" autocapitalize="none" :spellcheck="false" class="w-full font-mono text-sm" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
                </UFormField>
                <UFormField name="ci-hash" label="Commit hash">
                  <UiInput id="ci-hash" v-model="ciHash" name="ci-hash" placeholder="a1b2c3d" autocomplete="off" autocapitalize="none" :spellcheck="false" class="w-full font-mono text-sm" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
                </UFormField>
              </div>
              <UFormField name="ci-message" label="Commit message" hint="optional">
                <UiInput id="ci-message" v-model="ciMessage" name="ci-message" placeholder="Improve scan reporting" autocomplete="off" class="w-full text-sm" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
              </UFormField>
            </div>
          </UiDisclosure>
        </div>
      </UiDisclosure>

      <UiAlert
        v-if="submitError"
        class="onboarding-scan-alert"
        status="error"
        title="Scan could not start"
        :description="submitError"
        dismissible
        @dismiss="submitError = ''"
      />

      <div
        class="flex items-center gap-2 border-t border-default pt-3"
        :class="hideCancel ? '' : 'justify-end'"
      >
        <UiButton
          v-if="!hideCancel"
          type="button"
          purpose="secondary"
          size="md"
          class="min-h-11 sm:min-h-8"
          @click="handleCancel"
        >
          Cancel
        </UiButton>
        <UiButton
          type="submit"
          purpose="cta"
          size="md"
          class="min-h-11 sm:min-h-8"
          :loading="loading"
          :disabled="!canRunScan"
          :aria-busy="loading"
          :aria-describedby="normalizedUrl ? 'site-scope-status' : undefined"
          :block="hideCancel"
        >
          {{ loading ? 'Starting scan…' : 'Run scan' }}
        </UiButton>
      </div>
    </form>
  </component>
</template>
