<script setup lang="ts">
import type { SiteHomeRow } from '~/features/sites/home'

// The one line under a site name: what is happening now, or when it last ran.
const { row, livePercent, issues = null } = defineProps<{
  row: SiteHomeRow
  livePercent: number | null
  /** Issue text to lead with, when there is something to say. */
  issues?: string | null
}>()

const running = computed(() => row.pending === 'running' || row.pending === 'paused' || livePercent != null)
const label = computed(() => row.pending === 'paused'
  ? 'Paused'
  : 'Scanning')
</script>

<template>
  <div v-if="running" class="flex items-center gap-3 text-sm text-muted">
    <template v-if="livePercent != null">
      <UiMeter
        :value="livePercent"
        :max="100"
        size="xs"
        tone="neutral"
        progress
        :label="`${label} ${row.name}`"
        :value-text="`${livePercent}%`"
        class="min-w-12 flex-1"
      />
      <span>{{ row.pending === 'paused' ? 'Paused ' : '' }}{{ livePercent }}%</span>
    </template>
    <template v-else>
      {{ label }}
    </template>
  </div>
  <p v-else class="truncate text-sm text-muted first-letter:uppercase">
    <span v-if="row.name !== row.slug" class="mr-1">{{ row.slug }} ·</span>
    <span v-if="row.pending === 'failed'" class="text-error">Scan failed </span>
    <span v-else-if="row.pending === 'empty'" class="text-error">No routes audited </span>
    <span v-if="issues && !row.pending" class="mr-1 text-default">{{ issues }} ·</span>
    <UiRelativeTime v-if="row.lastAt" :date="row.lastAt" format="long" />
    <template v-else>
      Not scanned
    </template>
  </p>
</template>
