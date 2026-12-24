<script setup lang="ts">
import type { Device } from '@unlighthouse/contracts'
import { useStartScan } from '~/features/scan/start-scan'

// The home screen's one job: a URL, a button, and one folded line of options.
const ROUTE_LIMIT = 50

const url = ref('')
const mobile = ref(true)
const desktop = ref(true)
const limited = ref(true)
const expanded = ref(false)
const optionsId = useId()

const { openRunScan } = useRunScanModal()
const { loading, submitError, start } = useStartScan()

// A scan needs a device, so turning one off turns the other on.
watch(mobile, (on) => {
  if (!on)
    desktop.value = true
})
watch(desktop, (on) => {
  if (!on)
    mobile.value = true
})
watch(url, () => {
  submitError.value = ''
})

const summary = computed(() => {
  const devices = mobile.value && desktop.value
    ? 'Mobile and desktop'
    : mobile.value
      ? 'Mobile'
      : 'Desktop'
  return `${devices}, ${limited.value
    ? `up to ${ROUTE_LIMIT} routes`
    : 'all routes'}`
})

async function expand() {
  expanded.value = true
  await nextTick()
  document.getElementById(optionsId)?.querySelector('button')?.focus()
}

const device = computed<Device | 'both'>(() => mobile.value && desktop.value
  ? 'both'
  : mobile.value
    ? 'mobile'
    : 'desktop')
const maxRoutes = computed(() => limited.value
  ? ROUTE_LIMIT
  : false)

function submit(site: string) {
  void start(site, {
    device: device.value === 'both'
      ? ['mobile', 'desktop']
      : device.value,
    mode: 'site',
    maxRoutes: maxRoutes.value,
  })
}
</script>

<template>
  <section class="max-w-[47.5rem]">
    <h1 class="text-launch text-highlighted">
      Scan a whole site
    </h1>
    <ScanBar v-model="url" class="mt-8" :loading="loading" @submit="submit" />
    <UiAlert
      v-if="submitError"
      class="mt-4"
      status="error"
      title="Scan could not start"
      :description="submitError"
      dismissible
      @dismiss="submitError = ''"
    />
    <div class="mt-3 flex min-h-11 items-center">
      <UiButton
        v-if="!expanded"
        purpose="quiet"
        class="ml-2 min-h-11 text-muted sm:ml-3 sm:min-h-9"
        aria-expanded="false"
        :aria-label="`Scan options: ${summary}`"
        @click="expand"
      >
        {{ summary }}
        <UiIcon name="chevron-down" class="size-4" aria-hidden="true" />
      </UiButton>
      <div v-else :id="optionsId" class="flex flex-wrap items-center gap-2" role="group" aria-label="Scan options">
        <OptionPill v-model="mobile" label="Mobile" />
        <OptionPill v-model="desktop" label="Desktop" />
        <OptionPill v-model="limited" :label="`Up to ${ROUTE_LIMIT} routes`" />
        <UiButton purpose="quiet" class="min-h-11 text-muted sm:min-h-9" @click="openRunScan(url, { device, maxRoutes })">
          All options
        </UiButton>
      </div>
    </div>
  </section>
</template>
