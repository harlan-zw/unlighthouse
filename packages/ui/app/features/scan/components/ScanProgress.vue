<script setup lang="ts">
import type { UiStatProps } from '#layers/design-system/app/shared/stat'
import { formatActiveAuditLayer, formatAuditDuration, shortRoutePath } from '~/features/scan/riplh'
import { restrainedScoreColor } from '~/features/scan/score-restraint'
import { useScanStore } from '~/stores/scan'

const store = useScanStore()
const { scoreToLabel } = createScoreColorHelpers()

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

const cardEmphasis = computed<'error' | 'warning' | 'neutral' | false>(() => {
  if (store.status === 'error')
    return 'error'
  if (store.status === 'paused')
    return 'warning'
  if (store.isActive)
    return 'neutral'
  return false
})

const meterTone = computed<'neutral' | 'warning' | 'error'>(() => {
  if (store.status === 'error')
    return 'error'
  if (store.status === 'paused')
    return 'warning'
  return 'neutral'
})

const statusHealth = computed<'healthy' | 'attention' | 'issues' | 'unknown'>(() => {
  if (store.status === 'error')
    return 'issues'
  if (store.status === 'paused')
    return 'attention'
  if (store.isActive || store.status === 'complete')
    return 'healthy'
  return 'unknown'
})

const summaryStats = computed<UiStatProps[]>(() => [
  {
    title: 'Audited',
    value: store.total > 0
      ? `${store.scanned}/${store.total}`
      : String(store.scanned),
    size: 'sm',
    animatedValue: false,
  },
  {
    title: 'Failed',
    value: store.failed,
    size: 'sm',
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
    size: 'sm',
    valueClass: restrainedScoreColor(store.avgPerfScore),
    animatedValue: false,
  },
  {
    title: 'Elapsed',
    value: elapsedLabel.value,
    size: 'sm',
    animatedValue: false,
  },
  {
    title: 'ETA',
    value: etaLabel.value,
    size: 'sm',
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
  <UiCard size="sm" :emphasis="cardEmphasis">
    <div class="space-y-3">
      <div class="flex items-center justify-between gap-2">
        <div class="flex items-center gap-2 min-w-0">
          <UiHealthDot
            :health="statusHealth"
            size="sm"
            :pulse="store.isActive"
            :label="`Scan ${store.status}`"
          />
          <h2 class="text-sm font-strong text-default">
            Scan progress
          </h2>
          <UiChip v-if="store.skipped > 0" purpose="count" size="xs" tabular class="shrink-0">
            {{ store.skipped }} skipped
          </UiChip>
        </div>
        <span class="text-sm font-medium tabular-nums shrink-0">{{ store.percent }}%</span>
      </div>

      <UiAlert v-if="store.error" status="error" title="Scan error" :description="store.error" />

      <UiMeter
        :value="store.percent"
        :max="100"
        :tone="meterTone"
        size="sm"
        label="Scan progress"
        :value-text="`${store.percent}%`"
        progress
      />

      <UiStats variant="inline" layout="grid" class="gap-3" :data="summaryStats" />

      <UiTooltip v-if="activeAuditLines.length" :text="runningNowSummary" side="top" size="lg" trigger-as="child">
        <div class="flex items-center gap-2 text-xs text-muted min-w-0 border-t border-default pt-2">
          <UiIcon
            :name="store.status === 'paused' ? 'pause' : 'loading'"
            class="size-3 shrink-0"
            :class="store.status === 'paused' ? 'text-warning' : 'motion-safe:animate-spin text-info'"
            aria-hidden="true"
          />
          <span class="font-medium text-default shrink-0 tabular-nums">
            Running ({{ activeAuditLines.length }}):
          </span>
          <span class="font-mono truncate">{{ runningNowSummary }}</span>
        </div>
      </UiTooltip>
    </div>
  </UiCard>
</template>
