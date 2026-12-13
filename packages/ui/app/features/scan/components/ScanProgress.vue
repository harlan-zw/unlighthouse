<script setup lang="ts">
import type { UiStatProps } from '#layers/design-system/app/shared/stat'
import { formatActiveAuditLayer, formatAuditDuration, shortRoutePath } from '~/features/scan/riplh'
import { useScanStore } from '~/stores/scan'
import ScanTerminal from './ScanTerminal.vue'

const store = useScanStore()
const { scoreToLabel, scoreToColor } = createScoreColorHelpers()
const expanded = ref(false)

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

const containerClass = computed(() => {
  if (store.status === 'paused')
    return 'border-warning/30 bg-warning/5'
  if (store.status === 'error')
    return 'border-error/30 bg-error/5'
  return 'border-info/30 bg-info/5'
})

const dotColorClass = computed(() => {
  switch (store.status) {
    case 'paused': return 'bg-warning'
    case 'error': return 'bg-error'
    case 'complete': return 'bg-success'
    case 'cancelled': return 'bg-muted'
    default: return 'bg-info'
  }
})

const summaryStats = computed<UiStatProps[]>(() => [
  {
    title: 'Audited',
    value: store.total > 0
      ? `${store.scanned}/${store.total}`
      : String(store.scanned),
    animatedValue: false,
  },
  {
    title: 'Failed',
    value: store.failed,
    valueClass: store.failed > 0
      ? 'text-error'
      : undefined,
    animatedValue: false,
  },
  {
    title: 'Avg Perf',
    value: store.avgPerfScore != null
      ? scoreToLabel(store.avgPerfScore)
      : '—',
    valueClass: scoreToColor(store.avgPerfScore),
    animatedValue: false,
  },
  {
    title: 'Elapsed',
    value: elapsedLabel.value,
    animatedValue: false,
  },
  {
    title: 'ETA',
    value: etaLabel.value,
    animatedValue: false,
  },
])

const activeAuditLines = computed(() => {
  const current = now.value
  if (current == null)
    return []
  return store.activeAudits.map((audit) => {
    const path = shortRoutePath(audit.url)
    const layer = formatActiveAuditLayer(audit.layer) ?? audit.auditor
    const dur = formatAuditDuration(Math.max(0, current - audit.startedAt))
    const parts = [path]
    if (audit.device)
      parts.push(audit.device)
    if (layer)
      parts.push(layer)
    parts.push(dur)
    return parts.join(' · ')
  })
})

const runningNowSummary = computed(() => activeAuditLines.value.join(', '))
</script>

<template>
  <div class="rounded-lg border p-3.5 space-y-3" :class="containerClass">
    <!-- Header -->
    <div class="flex items-center justify-between gap-2">
      <div class="flex items-center gap-2 min-w-0">
        <span class="relative flex size-2 shrink-0">
          <span
            v-if="store.isActive"
            class="absolute inline-flex size-full motion-safe:animate-ping rounded-full bg-info opacity-75"
          />
          <span class="relative inline-flex size-2 rounded-full" :class="dotColorClass" />
        </span>
        <span class="text-sm font-medium capitalize shrink-0">{{ store.status }}</span>
        <span class="text-sm text-muted truncate">{{ store.site }}</span>
        <UiChip v-if="store.skipped > 0" purpose="count" size="xs" tabular class="shrink-0">
          {{ store.skipped }} skipped
        </UiChip>
      </div>
      <div class="flex items-center gap-2 shrink-0">
        <span class="text-sm font-medium tabular-nums">{{ store.percent }}%</span>
        <button
          type="button"
          class="inline-flex size-11 items-center justify-center rounded text-muted hover:text-default transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary lg:size-8"
          :aria-label="expanded ? 'Collapse scan progress' : 'Expand scan progress'"
          :aria-expanded="expanded"
          aria-controls="scan-progress-terminal"
          @click="expanded = !expanded"
        >
          <UiIcon :name="expanded ? 'chevron-up' : 'chevron-down'" class="size-4" />
        </button>
      </div>
    </div>

    <UiAlert v-if="store.error" status="error" title="Scan error" :description="store.error" />

    <UProgress :model-value="store.percent" size="sm" aria-label="Scan progress" />

    <UiStats variant="inline" layout="grid" size="sm" class="gap-3" :data="summaryStats" />

    <UiTooltip v-if="activeAuditLines.length" :text="runningNowSummary" side="top" size="lg" trigger-as="child">
      <div class="flex items-center gap-2 text-xs text-muted min-w-0 border-t border-default pt-2">
        <UiIcon
          :name="store.status === 'paused' ? 'pause' : 'loading'"
          class="size-3 shrink-0"
          :class="store.status === 'paused' ? 'text-warning' : 'animate-spin text-info'"
          aria-hidden="true"
        />
        <span class="font-medium text-default shrink-0 tabular-nums">
          Running ({{ activeAuditLines.length }}):
        </span>
        <span class="font-mono truncate">{{ runningNowSummary }}</span>
      </div>
    </UiTooltip>

    <!-- Terminal -->
    <div v-if="expanded" id="scan-progress-terminal">
      <ScanTerminal />
    </div>
  </div>
</template>
