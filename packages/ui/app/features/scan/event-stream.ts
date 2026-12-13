import type { ScanId } from '@unlighthouse/contracts'
import type { Ref } from 'vue'
import type { SemanticStatus } from '#layers/design-system/app/composables/semanticColors'
import { computed, onUnmounted, ref } from 'vue'
import { createFormatters } from '../../composables/useFormat'
import { formatActiveAuditLayer, formatAuditDuration, shortRoutePath } from './riplh'

export interface StreamEvent {
  id: number
  event: string
  payload: unknown
  timestamp: number
  json: string
  summary: string
}

interface TailEvent {
  event?: string
  payload?: unknown
  data?: unknown
  timestamp?: string
}

type TailEvents = (scanId: ScanId) => AsyncIterable<TailEvent>

export type EventSeverityFilter = 'all' | 'errors' | 'audits' | 'lifecycle'

const TERMINAL_EVENTS = new Set([
  'scan:complete',
  'scan:cancelled',
  'scan:error',
  'scan:failed',
])
const DEFAULT_MAX_EVENTS = 1000

function asRecord(value: unknown): Record<string, unknown> | null {
  return value !== null && typeof value === 'object'
    ? value as Record<string, unknown>
    : null
}

function isAuditAfterFailure(event: string, payload: unknown): boolean {
  if (event.toLowerCase() !== 'audit:after')
    return false
  const rec = asRecord(payload)
  return rec?.ok === false
}

function isLogErrorOrWarn(event: string, payload: unknown): 'error' | 'warning' | null {
  if (event.toLowerCase() !== 'log')
    return null
  const level = asRecord(payload)?.level
  if (level === 'error' || level === 'fatal')
    return 'error'
  if (level === 'warn')
    return 'warning'
  return null
}

export function formatEventSummary(event: string, payload: unknown): string {
  const rec = asRecord(payload)
  if (!rec) {
    return payload == null
      ? event
      : String(payload)
  }

  const url = typeof rec.url === 'string'
    ? shortRoutePath(rec.url)
    : null
  const layer = formatActiveAuditLayer(typeof rec.layer === 'string'
    ? rec.layer
    : null)
  const auditor = typeof rec.auditor === 'string'
    ? rec.auditor
    : null

  switch (event) {
    case 'scan:created':
      return typeof rec.site === 'string'
        ? rec.site
        : 'Scan created'
    case 'scan:started':
      return 'Scan started'
    case 'scan:discovering':
      return 'Discovering routes'
    case 'scan:scanning': {
      const discovered = typeof rec.discovered === 'number'
        ? rec.discovered
        : 0
      return `${discovered} routes discovered`
    }
    case 'scan:progress': {
      const scanned = typeof rec.scanned === 'number'
        ? rec.scanned
        : 0
      const total = typeof rec.total === 'number'
        ? rec.total
        : 0
      const failed = typeof rec.failed === 'number'
        ? rec.failed
        : 0
      const skipped = typeof rec.skipped === 'number'
        ? rec.skipped
        : 0
      const parts = [`${scanned}/${total} audited`]
      if (failed > 0)
        parts.push(`${failed} failed`)
      if (skipped > 0)
        parts.push(`${skipped} skipped`)
      return parts.join(' · ')
    }
    case 'audit:before': {
      const parts = [url ?? 'route']
      if (typeof rec.device === 'string')
        parts.push(rec.device)
      if (layer || auditor)
        parts.push((layer || auditor)!)
      return parts.join(' · ')
    }
    case 'audit:after': {
      const parts = [url ?? 'route']
      if (layer || auditor)
        parts.push((layer || auditor)!)
      if (typeof rec.durationMs === 'number')
        parts.push(formatAuditDuration(rec.durationMs))
      if (rec.ok === false) {
        const err = asRecord(rec.error)
        const errMsg = typeof rec.error === 'string'
          ? rec.error
          : typeof err?.message === 'string'
            ? err.message
            : 'failed'
        parts.push(errMsg)
      }
      else {
        parts.push('ok')
      }
      return parts.join(' · ')
    }
    case 'scan:route-complete': {
      const metrics = asRecord(rec.metrics)
      const perf = typeof metrics?.scorePerformance === 'number'
        ? `perf ${Math.round(metrics.scorePerformance * 100)}`
        : null
      const metricLayer = formatActiveAuditLayer(
        typeof metrics?.executionLayer === 'string'
          ? metrics.executionLayer
          : typeof rec.layer === 'string'
            ? rec.layer
            : null,
      )
      const dur = typeof metrics?.timingMs === 'number'
        ? formatAuditDuration(metrics.timingMs)
        : typeof rec.durationMs === 'number'
          ? formatAuditDuration(rec.durationMs)
          : null
      return [url ?? 'route', perf, metricLayer, dur].filter(Boolean).join(' · ')
    }
    case 'scan:route-failed': {
      const err = asRecord(rec.error)
      const code = typeof err?.code === 'string'
        ? err.code
        : 'FAILED'
      const msg = typeof err?.message === 'string'
        ? err.message
        : ''
      return [url ?? 'route', code, msg].filter(Boolean).join(' · ')
    }
    case 'scan:paused':
      return 'Scan paused'
    case 'scan:resumed':
      return 'Scan resumed'
    case 'scan:cancelled':
      return typeof rec.reason === 'string' && rec.reason
        ? `Cancelled: ${rec.reason}`
        : 'Scan cancelled'
    case 'scan:complete': {
      const sum = asRecord(rec.summary)
      if (!sum)
        return 'Scan complete'
      const completed = typeof sum.completed === 'number'
        ? sum.completed
        : 0
      const routes = typeof sum.routes === 'number'
        ? sum.routes
        : 0
      const parts = [`${completed}/${routes} entries`]
      if (typeof sum.durationMs === 'number')
        parts.push(formatAuditDuration(sum.durationMs))
      return parts.join(' · ')
    }
    case 'scan:error': {
      const err = asRecord(rec.error)
      const code = typeof err?.code === 'string'
        ? `[${err.code}] `
        : ''
      const msg = typeof err?.message === 'string'
        ? err.message
        : 'Scan error'
      return `${code}${msg}`
    }
    case 'log': {
      const level = typeof rec.level === 'string'
        ? rec.level
        : 'info'
      const message = typeof rec.message === 'string'
        ? rec.message
        : ''
      return `[${level}] ${message}`.trim()
    }
    default: {
      if (url)
        return url
      const preview = JSON.stringify(payload)
      return preview.length > 120
        ? `${preview.slice(0, 117)}...`
        : preview
    }
  }
}

export function createScanEventStream(deps: {
  scanId: ScanId
  tailEvents: TailEvents
  requestFrame?: (cb: () => void) => void
  maxEvents?: number
  initialFollow?: boolean
}) {
  const events = ref<StreamEvent[]>([])
  let eventSeq = 0

  const listening = ref(false)
  const connected = ref(false)
  const streamError = ref<string | null>(null)
  const reconnectAttempts = ref(0)
  const follow = ref(deps.initialFollow ?? false)
  const scrollRef = ref<HTMLElement>()

  const MAX_EVENTS = deps.maxEvents ?? DEFAULT_MAX_EVENTS
  let reconnectTimer: ReturnType<typeof setTimeout> | null = null
  let resolveReconnectDelay: (() => void) | null = null
  let stopping = false
  let sawTerminal = false
  let droppedCount = 0
  const dropped = ref(0)

  const requestFrame = deps.requestFrame ?? ((cb: () => void) => {
    if (import.meta.client)
      requestAnimationFrame(cb)
    else setTimeout(cb, 0)
  })

  let scrollQueued = false
  function scheduleScroll() {
    if (!follow.value || scrollQueued)
      return
    scrollQueued = true
    requestFrame(() => {
      scrollQueued = false
      if (follow.value && scrollRef.value)
        scrollRef.value.scrollTop = scrollRef.value.scrollHeight
    })
  }

  function resetEvents() {
    events.value = []
    eventSeq = 0
    droppedCount = 0
    dropped.value = 0
  }

  async function connectOnce(): Promise<void> {
    const stream = deps.tailEvents(deps.scanId)
    // Each (re)connection replays the scan's full event log from the start, so
    // reset the buffer on attach; otherwise reconnects stack duplicate history.
    resetEvents()
    connected.value = true
    for await (const evt of stream) {
      if (stopping)
        break

      const name = evt.event ?? 'event'
      const payload = evt.payload ?? evt.data ?? evt
      let json = ''
      try {
        json = JSON.stringify(payload, null, 2)
      }
      catch (_err) {
        // Non-serializable payloads still render through String().
        json = String(payload)
      }

      events.value.push({
        id: eventSeq++,
        event: name,
        payload,
        timestamp: evt.timestamp
          ? Date.parse(evt.timestamp)
          : Date.now(),
        json,
        summary: formatEventSummary(name, payload),
      })

      if (events.value.length > MAX_EVENTS) {
        events.value.shift()
        dropped.value = ++droppedCount
      }

      streamError.value = null
      reconnectAttempts.value = 0
      if (TERMINAL_EVENTS.has(name))
        sawTerminal = true
      scheduleScroll()
    }
  }

  async function runListenLoop() {
    while (listening.value) {
      if (stopping)
        break

      try {
        await connectOnce()
      }
      catch (err: unknown) {
        if (stopping)
          break
        streamError.value = err instanceof Error
          ? err.message
          : 'The event stream disconnected.'
      }
      finally {
        connected.value = false
      }

      if (sawTerminal) {
        listening.value = false
        break
      }
      if (!listening.value || stopping)
        break

      reconnectAttempts.value++
      const delay = Math.min(5000, 2 ** Math.min(reconnectAttempts.value - 1, 3) * 1000)
      await new Promise<void>((resolve) => {
        resolveReconnectDelay = resolve
        reconnectTimer = setTimeout(() => {
          reconnectTimer = null
          resolveReconnectDelay = null
          resolve()
        }, delay)
      })
    }
  }

  function startStream() {
    if (listening.value)
      return
    listening.value = true
    stopping = false
    sawTerminal = false
    streamError.value = null
    reconnectAttempts.value = 0
    resetEvents()
    void runListenLoop()
  }

  function stopStream() {
    stopping = true
    listening.value = false
    connected.value = false
    if (reconnectTimer) {
      clearTimeout(reconnectTimer)
      reconnectTimer = null
    }
    if (resolveReconnectDelay) {
      resolveReconnectDelay()
      resolveReconnectDelay = null
    }
  }

  const textFilter = ref('')
  const severityFilter = ref<EventSeverityFilter>('all')

  const filteredEvents = computed(() => {
    const q = textFilter.value.trim().toLowerCase()
    const sev = severityFilter.value
    return events.value.filter((e) => {
      if (sev !== 'all') {
        const name = e.event.toLowerCase()
        if (sev === 'errors') {
          const isErr = name.includes('error')
            || name.includes('failed')
            || isAuditAfterFailure(e.event, e.payload)
            || isLogErrorOrWarn(e.event, e.payload) === 'error'
          if (!isErr)
            return false
        }
        else if (sev === 'audits') {
          const isAudit = name.startsWith('audit:')
            || name.startsWith('route:')
            || name.includes('route-')
          if (!isAudit)
            return false
        }
        else if (sev === 'lifecycle') {
          const isLifecycle = (name.startsWith('scan:') && !name.includes('route-'))
            || name.startsWith('assert:')
            || name.startsWith('quota:')
            || name.startsWith('compare:')
          if (!isLifecycle)
            return false
        }
      }
      if (!q)
        return true
      if (e.event.toLowerCase().includes(q) || e.summary.toLowerCase().includes(q))
        return true
      return e.json.toLowerCase().includes(q)
    })
  })

  return {
    MAX_EVENTS,
    events,
    listening,
    connected,
    streamError,
    follow,
    scrollRef: scrollRef as Ref<HTMLElement | undefined>,
    dropped,
    textFilter,
    severityFilter,
    filteredEvents,
    startStream,
    stopStream,
  }
}

export function useScanEventStream(scanId: ScanId, active = false) {
  const api = useApi()
  const stream = createScanEventStream({
    scanId,
    initialFollow: active,
    tailEvents: scanId => api['events.tail']({ scanId, follow: true }),
  })
  onUnmounted(() => stream.stopStream())
  return stream
}

export function eventColor(event: string, payload?: unknown): SemanticStatus {
  const name = event.toLowerCase()
  if (isAuditAfterFailure(event, payload))
    return 'error'
  const logLevel = isLogErrorOrWarn(event, payload)
  if (logLevel)
    return logLevel
  if (name.includes('error') || name.includes('failed'))
    return 'error'
  if (name.includes('paused') || name.includes('cancelled') || name.includes('warning') || name.includes('quota'))
    return 'warning'
  if (name.includes('complete') || name.includes('passed') || name === 'audit:after')
    return 'success'
  if (name.includes('progress') || name.includes('scanning') || name.includes('discovering') || name === 'audit:before' || name.includes('started') || name.includes('resumed'))
    return 'info'
  return 'neutral'
}

export function formatEventTime(ts: number) {
  const { fmtClockTime } = createFormatters()
  return fmtClockTime(ts, true)
}
