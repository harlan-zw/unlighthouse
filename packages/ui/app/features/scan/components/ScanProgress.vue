<script setup lang="ts">
import ScanField from '~/features/scan/components/ScanField.vue'
import { shortRoutePath } from '~/features/scan/riplh'
import { useScanStore } from '~/stores/scan'

const store = useScanStore()

const now = ref<number | null>(null)
let tickHandle: ReturnType<typeof setInterval> | null = null

function startTick() {
  if (tickHandle)
    return
  now.value = Date.now()
  tickHandle = setInterval(() => {
    now.value = Date.now()
  }, 1000)
}

function stopTick() {
  if (tickHandle) {
    clearInterval(tickHandle)
    tickHandle = null
  }
}

watch(() => store.status, (status) => {
  if (status === 'paused' || [
    'complete',
    'cancelled',
    'error',
    'idle',
  ].includes(status)) {
    stopTick()
  }
  else {
    startTick()
  }
}, { immediate: true })

onMounted(() => {
  now.value = Date.now()
  if (store.isActive)
    startTick()
})
onUnmounted(stopTick)

const { fmtDuration: formatDurationHelper } = createFormatters()

const elapsedLabel = computed(() => {
  const ms = store.getElapsedMs(now.value ?? undefined)
  if (ms == null)
    return store.startedAt ? '0s' : '—'
  return formatDurationHelper(ms)
})

const etaLabel = computed(() => {
  if (now.value == null)
    return '—'
  const ms = store.etaMs
  if (ms == null)
    return '—'
  if (ms < 1000)
    return '<1s'
  return formatDurationHelper(ms)
})

const headline = computed(() => {
  switch (store.status) {
    case 'starting': return 'Starting the scan'
    case 'discovering': return 'Finding routes'
    case 'paused': return 'Paused'
    case 'error': return 'Scan stopped'
    default: return store.total > 0
      ? `of ${store.total} audits`
      : 'Finding routes'
  }
})
// A failed audit is finished too, so the count and the field agree.
const finished = computed(() => store.scanned + store.failed)
const counting = computed(() => store.total > 0 && !['starting', 'discovering', 'error'].includes(store.status))
const timeLeft = computed(() => {
  if (store.status === 'paused' || store.etaMs == null || !counting.value)
    return null
  return `About ${etaLabel.value} left`
})

const running = computed(() => [
  ...new Set(store.activeAudits.map(audit => shortRoutePath(audit.url))),
])
</script>

<template>
  <section aria-label="Scan progress" class="rounded-(--ui-card-radius) border border-default bg-(--ui-card-bg) p-5 sm:p-8">
    <UiAlert v-if="store.error" class="mb-6" status="error" title="Scan error" :description="store.error" />

    <div class="flex flex-wrap items-end justify-between gap-x-8 gap-y-3">
      <p class="flex items-baseline gap-3">
        <span v-if="counting" class="text-count text-highlighted">{{ finished }}</span>
        <span :class="counting ? 'text-base text-muted' : 'text-site text-highlighted'">{{ headline }}</span>
      </p>
      <p class="flex flex-wrap items-baseline gap-x-5 gap-y-1 text-sm text-muted">
        <span v-if="store.failed" class="text-error">{{ store.failed }} failed</span>
        <span v-if="store.skipped">{{ store.skipped }} skipped</span>
        <span>{{ elapsedLabel }} elapsed</span>
        <span v-if="timeLeft" class="text-default">{{ timeLeft }}</span>
      </p>
    </div>

    <ScanField
      v-if="store.total > 0"
      class="mt-7"
      :scanned="store.scanned"
      :failed="store.failed"
      :running="store.status === 'paused' ? 0 : store.activeAudits.length"
      :total="store.total"
    />
    <div
      role="progressbar"
      aria-label="Scan progress"
      aria-valuemin="0"
      aria-valuemax="100"
      :aria-valuenow="store.percent"
      :aria-valuetext="`${finished} of ${store.total} audits, ${store.failed} failed`"
      class="sr-only"
    />

    <!-- Holds one line, so the card does not jump as audits come and go. -->
    <div class="mt-6 h-5 overflow-hidden font-mono text-xs leading-5 text-muted">
      <span class="block truncate">{{ running.join(', ') }}</span>
    </div>
  </section>
</template>
