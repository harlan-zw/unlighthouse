<script setup lang="ts">
// Extracted from the deleted `/events` page (D-049): Overview's Events drawer
// mounts this with `v-if="open"` so `useScanEventStream` connects only while
// the drawer is open and stops (via its own `onUnmounted`) on close.
import type { ScanId } from '@unlighthouse/contracts'
import type { EventSeverityFilter } from '~/features/scan/event-stream'
import { eventColor, formatEventTime, useScanEventStream } from '~/features/scan/event-stream'

const props = defineProps<{
  scanId: ScanId
  scanBase: string
  active?: boolean
}>()

const severityOptions: Array<{ value: EventSeverityFilter, label: string }> = [
  { value: 'all', label: 'All' },
  { value: 'errors', label: 'Errors' },
  { value: 'audits', label: 'Audits' },
  { value: 'lifecycle', label: 'Lifecycle' },
]

const {
  MAX_EVENTS,
  events,
  listening,
  connected,
  streamError,
  follow,
  dropped,
  textFilter,
  severityFilter,
  filteredEvents,
  startStream,
  stopStream,
} = useScanEventStream(props.scanId, Boolean(props.active))

const expandedIds = ref<Record<number, boolean>>({})

function isExpanded(id: number): boolean {
  return Boolean(expandedIds.value[id])
}

function toggleExpanded(id: number) {
  expandedIds.value = {
    ...expandedIds.value,
    [id]: !expandedIds.value[id],
  }
}

function clearFilters() {
  textFilter.value = ''
  severityFilter.value = 'all'
}

onMounted(startStream)
</script>

<template>
  <div class="space-y-3">
    <div class="flex items-center gap-3 flex-wrap">
      <UiButton v-if="!listening" purpose="cta" size="sm" icon="play" @click="startStream">
        Start stream
      </UiButton>
      <UiButton v-else purpose="secondary" size="sm" icon="stop" @click="stopStream">
        Stop stream
      </UiButton>

      <!-- Connected + receiving -->
      <UiChip v-if="listening && connected" purpose="status" status="success" class="motion-safe:animate-pulse">
        <span class="relative flex size-2 mr-1.5">
          <span class="absolute inline-flex size-full motion-safe:animate-ping rounded-full bg-success opacity-75" />
          <span class="relative inline-flex size-2 rounded-full bg-success" />
        </span>
        Live
      </UiChip>
      <!-- Listening, but the tail dropped and we're between reconnects -->
      <UiChip v-else-if="listening" purpose="status" status="warning">
        <UiIcon name="loading" class="size-3 animate-spin" />
        Reconnecting…
      </UiChip>

      <span class="text-sm text-muted ml-auto tabular-nums">
        <template v-if="textFilter || severityFilter !== 'all'">{{ filteredEvents.length }} of {{ events.length }}</template>
        <template v-else>{{ events.length }} events</template>
        <span v-if="dropped > 0" class="text-dimmed"> · {{ dropped }} older event{{ dropped === 1 ? '' : 's' }} trimmed; showing the most recent {{ MAX_EVENTS }}</span>
      </span>
    </div>

    <div class="flex items-center gap-3 flex-wrap">
      <UInput
        v-model="textFilter"
        name="event-filter"
        type="search"
        icon="search"
        placeholder="Filter events…"
        autocomplete="off"
        aria-label="Filter events"
        size="sm"
        class="flex-1 max-w-sm"
        :ui="{ base: 'min-h-11 lg:min-h-8' }"
      />
      <UiTogglePill v-model="severityFilter" size="xs" :options="severityOptions" label="Event category" />
    </div>

    <LogStream
      v-model:auto-scroll="follow"
      title="Events"
      :count="filteredEvents.length"
      height="65dvh"
      :dropped-note="dropped > 0 ? `${dropped} trimmed` : undefined"
    >
      <template #empty>
        <template v-if="listening && !events.length">
          <UiIcon :name="connected ? 'activity' : 'loading'" class="size-8 mx-auto mb-3 text-muted/60" :class="{ 'animate-spin': !connected }" />
          <p class="text-default font-medium">
            Listening for events…
          </p>
          <p class="text-muted mt-1 max-w-md mx-auto">
            <template v-if="connected">
              Connected. Events appear here as the scan runs.
            </template>
            <template v-else>
              Reconnecting to scan host…
            </template>
          </p>
          <p v-if="streamError" class="text-dimmed text-xs mt-2">
            Last issue: {{ streamError }}
          </p>
          <UiButton purpose="quiet" size="sm" icon="list" class="mt-4" :to="`${scanBase}/routes`">
            View completed routes
          </UiButton>
        </template>
        <template v-else-if="!events.length">
          <UiIcon name="activity" class="size-8 mx-auto mb-3 opacity-50" />
          <p class="text-default font-medium">
            Live scan events
          </p>
          <p class="mt-1 max-w-md mx-auto">
            Route lifecycle, progress, completion, and error events stream here.
          </p>
        </template>
        <template v-else>
          <UiIcon name="search-x" class="size-8 mx-auto mb-3 opacity-50" />
          <p>No events match the current filter.</p>
          <UiButton purpose="quiet" size="xs" icon="filter-remove" class="mt-3" @click="clearFilters">
            Clear filter
          </UiButton>
        </template>
      </template>
      <div
        v-for="e in filteredEvents"
        :key="e.id"
        v-memo="[e.id, isExpanded(e.id)]"
        class="border-b border-default last:border-0"
      >
        <button
          type="button"
          class="flex w-full items-center gap-2 px-2 py-1.5 text-left hover:bg-muted/60 rounded transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          :aria-expanded="isExpanded(e.id)"
          @click="toggleExpanded(e.id)"
        >
          <UiIcon
            name="chevron-right"
            class="size-3 shrink-0 text-dimmed transition-transform duration-150"
            :class="{ 'rotate-90': isExpanded(e.id) }"
            aria-hidden="true"
          />
          <span class="text-dimmed shrink-0 tabular-nums">{{ formatEventTime(e.timestamp) }}</span>
          <UiChip purpose="status" :status="eventColor(e.event, e.payload)" class="shrink-0">
            {{ e.event }}
          </UiChip>
          <span class="text-default truncate flex-1 min-w-0 font-mono">
            {{ e.summary }}
          </span>
        </button>
        <div v-if="isExpanded(e.id)" class="px-6 pb-2">
          <CodeBlock :code="e.json" dense max-height="16rem" />
        </div>
      </div>
    </LogStream>
  </div>
</template>
