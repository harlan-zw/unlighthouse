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
  RECOMMENDED_PAGE_LIMIT,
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
}> = [
  { value: 'site', label: 'Whole site' },
  { value: 'page', label: 'One page' },
]

const deviceOptions: Array<{ label: string, value: Device | 'both', icon: string }> = [
  { label: 'Mobile', value: 'mobile', icon: 'smartphone' },
  { label: 'Desktop', value: 'desktop', icon: 'monitor' },
  { label: 'Both', value: 'both', icon: 'layers' },
]

const pageLimitPresets: ReadonlyArray<{ label: string, value: number | null }> = [
  { label: '10', value: 10 },
  { label: '50', value: 50 },
  { label: '100', value: 100 },
  { label: 'All', value: null },
]

const advancedOpen = ref(false)
const sampleSize = ref<number>(1)
const sampleSizeOptions = [
  { label: '1 run (fastest)', value: '1' },
  { label: '3 runs (median)', value: '3' },
  { label: '5 runs (most stable)', value: '5' },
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
const recommendedPageLimitApplied = computed(() => pageLimit.value._tag === 'Automatic' && pageLimit.value.value === RECOMMENDED_PAGE_LIMIT)
const pageScopeSummary = computed(() => {
  if (!effectiveUrlCount.value)
    return ''
  if (scanMode.value === 'page')
    return '1 page'
  if (estimatedUrlCount.value && effectiveUrlCount.value < estimatedUrlCount.value)
    return `${effectiveUrlCount.value} of ${estimatedUrlCount.value} pages`
  return `${effectiveUrlCount.value} ${effectiveUrlCount.value === 1
    ? 'page'
    : 'pages'}`
})
const scanEstimate = computed(() => {
  if (scanMode.value === 'page' || !effectiveUrlCount.value)
    return null
  return estimateScanDuration({
    urlCount: effectiveUrlCount.value,
    device: device.value,
    sampleSize: sampleSize.value,
    categories: selectedCategories.value,
  })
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

function selectPageLimitPreset(value: number | null) {
  pageLimit.value = { _tag: 'User', value }
}

function updatePageLimit(value: number | null | undefined) {
  if (value == null || !Number.isFinite(value)) {
    pageLimit.value = { _tag: 'User', value: null }
    return
  }
  pageLimit.value = {
    _tag: 'User',
    value: Math.max(1, Math.floor(value)),
  }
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
          <UInput
            id="site-url"
            v-model="siteUrl"
            name="site-url"
            type="text"
            :autofocus="focused"
            :placeholder="scanMode === 'site' ? 'example.com…' : 'example.com/pricing…'"
            autocomplete="url"
            inputmode="url"
            enterkeyhint="go"
            autocapitalize="none"
            :spellcheck="false"
            aria-required="true"
            :aria-invalid="Boolean(siteUrlError)"
            class="w-full font-mono"
            :ui="{ base: 'min-h-11 lg:min-h-8' }"
            @blur="handleSiteUrlBlur"
          />
        </UFormField>

        <div v-if="!initialUrl && knownSites.length" class="flex flex-wrap items-center gap-1.5">
          <button
            v-for="site in knownSites"
            :key="site.id"
            type="button"
            class="inline-flex min-h-7 items-center gap-1.5 rounded-md border px-2 py-0.5 text-xs transition-colors"
            :class="normalizedUrl === normalizeSiteUrl(site.url)
              ? 'border-accented bg-elevated text-highlighted font-medium'
              : 'border-default text-muted hover:bg-elevated/50 hover:text-default'"
            @click="selectKnownSite(site.url)"
          >
            <UiFavicon :domain="siteSlug(site.url)" :size="12" alt="" />
            <span>{{ site.name || siteSlug(site.url) }}</span>
          </button>
        </div>
      </div>

      <!-- Inline compact Scope + Device row -->
      <div class="flex flex-wrap items-end gap-3">
        <UFormField name="scan-mode" label="Scope">
          <UiTogglePill
            v-model="scanMode"
            size="xs"
            :options="scanModeOptions"
            label="Audit scope"
            class="w-fit"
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

      <!-- Unified compact inline scope + estimate summary -->
      <div
        v-if="scopeChecking || preview._tag !== 'Idle' || scanEstimate"
        id="site-scope-status"
        class="flex flex-wrap items-center gap-x-2 gap-y-1 text-xs text-muted"
        role="status"
        aria-live="polite"
      >
        <template v-if="scopeChecking">
          <UiIcon name="loading" class="size-3.5 animate-spin shrink-0" aria-hidden="true" />
          <span>Checking site scope…</span>
        </template>
        <template v-else-if="preview._tag === 'Ready'">
          <span class="font-medium text-highlighted tabular-nums">
            {{ preview.result.urlCount }} {{ preview.result.source === 'sitemap' ? 'indexable' : 'linked' }} {{ preview.result.urlCount === 1 ? 'URL' : 'URLs' }}
          </span>
          <span>{{ preview.result.source === 'sitemap' ? 'from sitemap' : 'from homepage' }}</span>
          <span v-if="recommendedPageLimitApplied" class="tabular-nums">· capped at {{ RECOMMENDED_PAGE_LIMIT }}</span>
          <template v-if="scanEstimate">
            <span>·</span>
            <span class="font-medium text-highlighted tabular-nums">{{ scanEstimate.label }}</span>
            <UiHelpLabel
              text="Estimate"
              :tooltip="`${scanEstimate.factors.join(' · ')}. Actual time varies by page weight and machine capacity.`"
            />
          </template>
          <span v-if="preview.result.warnings.includes('cloudflare-trap-links')" class="text-warning">
            · Cloudflare trap links ignored
          </span>
        </template>
        <template v-else-if="preview._tag === 'Blocked'">
          <span class="font-medium text-highlighted">
            {{ preview.result.reason === 'rate-limited' ? 'Rate limit detected' : 'Cloudflare protection detected' }}
          </span>
          <span v-if="preview.result.reason === 'rate-limited' && preview.result.retryAfterSeconds">
            (retry in ~{{ preview.result.retryAfterSeconds }}s)
          </span>
          <span>· URL count unavailable; scan settings still work.</span>
        </template>
        <template v-else-if="preview._tag === 'Unavailable'">
          <span>URL estimate unavailable. Discovery runs at scan start.</span>
        </template>
        <template v-else-if="scanEstimate">
          <span class="font-medium text-highlighted tabular-nums">{{ scanEstimate.label }}</span>
          <span>· {{ pageScopeSummary }}</span>
          <UiHelpLabel
            text="Estimate"
            :tooltip="`${scanEstimate.factors.join(' · ')}. Actual time varies by page weight and machine capacity.`"
          />
        </template>
      </div>

      <div>
        <button
          type="button"
          class="group flex min-h-11 lg:min-h-8 w-full items-center gap-2 text-sm font-medium text-muted hover:text-default"
          :aria-expanded="advancedOpen"
          aria-controls="scan-advanced-options"
          @click="advancedOpen = !advancedOpen"
        >
          <UiIcon name="chevron-right" class="size-4 transition-transform motion-reduce:transition-none" :class="{ 'rotate-90': advancedOpen }" aria-hidden="true" />
          Advanced
          <span v-if="pageLimit._tag === 'User' || sampleSize > 1 || selectedCategories.length < allCategories.length || ciBranch || ciHash" class="ml-auto text-xs text-highlighted">customized</span>
          <span v-else-if="recommendedPageLimitApplied" class="ml-auto text-xs text-highlighted">{{ RECOMMENDED_PAGE_LIMIT }} page limit</span>
        </button>

        <div
          v-show="advancedOpen"
          id="scan-advanced-options"
          class="space-y-4 pt-3"
          :class="focused ? '' : 'pl-5'"
        >
          <div class="grid grid-cols-1 gap-3 sm:grid-cols-2">
            <UFormField v-if="scanMode === 'site'" name="max-routes" label="Page limit" :hint="pageScopeSummary || (pageLimitValue == null ? 'All' : undefined)">
              <div class="space-y-2">
                <div class="flex flex-wrap gap-1.5" role="group" aria-label="Page limit presets">
                  <button
                    v-for="preset in pageLimitPresets"
                    :key="preset.label"
                    type="button"
                    class="inline-flex min-h-7 items-center rounded-md border px-2 py-0.5 text-xs tabular-nums transition-colors"
                    :class="pageLimitValue === preset.value
                      ? 'border-accented bg-elevated text-highlighted font-medium'
                      : 'border-default text-muted hover:bg-elevated/50 hover:text-default'"
                    @click="selectPageLimitPreset(preset.value)"
                  >
                    {{ preset.label }}
                  </button>
                </div>
                <UInputNumber
                  id="max-routes"
                  :model-value="pageLimitValue ?? undefined"
                  name="max-routes"
                  aria-label="Maximum pages to audit"
                  placeholder="All"
                  :min="1"
                  :max="estimatedUrlCount || undefined"
                  :step="10"
                  :step-snapping="false"
                  class="w-full"
                  :ui="{ base: 'min-h-11 lg:min-h-8 font-mono' }"
                  @update:model-value="updatePageLimit"
                />
              </div>
            </UFormField>

            <UFormField name="sample-size" label="Repeat runs" :class="scanMode !== 'site' ? 'sm:col-span-2' : ''">
              <USelect
                :model-value="String(sampleSize)"
                name="sample-size"
                aria-label="Repeat runs"
                :items="sampleSizeOptions"
                class="w-full"
                :ui="{ base: 'min-h-11 lg:min-h-8' }"
                @update:model-value="(value) => sampleSize = Number(value)"
              />
            </UFormField>
          </div>

          <fieldset class="space-y-2">
            <legend class="text-sm font-medium">
              Categories
            </legend>
            <div class="flex flex-wrap gap-1.5">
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
                  class="inline-flex min-h-11 lg:min-h-7 items-center gap-1.5 rounded-md border border-default px-2.5 py-1 text-xs text-muted transition-colors hover:bg-elevated/50 peer-checked:border-accented peer-checked:bg-elevated peer-checked:text-highlighted peer-checked:ring-1 peer-checked:ring-default peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-primary"
                >
                  <UiIcon :name="cat.icon" class="size-3.5 shrink-0" aria-hidden="true" />
                  <span>{{ cat.label }}</span>
                </span>
              </label>
            </div>
          </fieldset>

          <div class="space-y-2">
            <div>
              <div class="text-sm font-medium">
                CI build metadata
              </div>
              <p class="text-xs text-muted">
                Leave blank to auto-fill from local git.
              </p>
            </div>
            <div class="grid grid-cols-1 gap-2 sm:grid-cols-2">
              <UFormField name="ci-branch" label="Branch">
                <UInput id="ci-branch" v-model="ciBranch" name="ci-branch" placeholder="main" autocomplete="off" autocapitalize="none" :spellcheck="false" class="w-full font-mono text-sm" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
              </UFormField>
              <UFormField name="ci-hash" label="Commit hash">
                <UInput id="ci-hash" v-model="ciHash" name="ci-hash" placeholder="a1b2c3d" autocomplete="off" autocapitalize="none" :spellcheck="false" class="w-full font-mono text-sm" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
              </UFormField>
            </div>
            <UFormField name="ci-message" label="Commit message" hint="optional">
              <UInput id="ci-message" v-model="ciMessage" name="ci-message" placeholder="Improve scan reporting" autocomplete="off" class="w-full text-sm" :ui="{ base: 'min-h-11 lg:min-h-8' }" />
            </UFormField>
          </div>
        </div>
      </div>

      <UiAlert
        v-if="submitError"
        class="onboarding-scan-alert"
        status="error"
        title="Scan could not start"
        :description="submitError"
        dismissible
        @dismiss="submitError = ''"
      />

      <div class="flex flex-col gap-2.5 pt-1 sm:flex-row sm:items-center">
        <UiButton
          type="submit"
          purpose="cta"
          class="min-h-11! lg:min-h-9!"
          :loading="loading"
          :disabled="!canRunScan"
          :aria-busy="loading"
          :aria-describedby="scanMode === 'site' && normalizedUrl ? 'site-scope-status' : undefined"
          :block="hideCancel"
        >
          {{ loading ? 'Starting scan…' : 'Run scan' }}
        </UiButton>
        <UiButton v-if="!hideCancel" type="button" purpose="secondary" size="sm" @click="handleCancel">
          Cancel
        </UiButton>
      </div>
    </form>
  </component>
</template>
