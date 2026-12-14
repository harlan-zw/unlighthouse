import type { WsEnvelope } from '~/types/scan-events'
import { logOperationalWarn } from '@unlighthouse/contracts/logging'

const ROUTE_INVALIDATE_THROTTLE_MS = 1500

// Bridges the live scan WebSocket bus (`$ws`, owned by the ws.client plugin)
// into the query cache via nuxt-use-query's `useNuxtSubscription`. On a
// terminal scan event it invalidates the read queries that hold scan data, so
// every mounted `useApiQuery` for them refetches — replacing the per-page
// `useScanWebsocket({ 'scan:complete': refreshX })` manual-refresh wiring.
//
// Connection ownership stays with `$ws` (reconnect/backoff already live there);
// this standardises only the message -> data-freshness wiring, which is exactly
// the seam `useNuxtSubscription` covers. Mounted once in the scan layout, so it
// auto-disposes (and unhooks the `*` listener) when leaving the scan views.
//
// Refetch the queries that hold persisted scan data. Prefix match hits every
// active scanId's query.
async function invalidateScanReads(): Promise<void> {
  await Promise.all([
    invalidateNuxtQueries('scan.summary'),
    invalidateNuxtQueries('scan.results'),
    invalidateNuxtQueries('scan.meta'),
  ])
}

export function useScanSubscription() {
  const nuxtApp = useNuxtApp()
  let resultsTimer: ReturnType<typeof setTimeout> | null = null
  let lastResultsInvalidate = 0

  function clearResultsTimer() {
    if (resultsTimer) {
      clearTimeout(resultsTimer)
      resultsTimer = null
    }
  }

  function scheduleResultsInvalidation() {
    const now = Date.now()
    const elapsed = now - lastResultsInvalidate
    if (elapsed >= ROUTE_INVALIDATE_THROTTLE_MS && !resultsTimer) {
      lastResultsInvalidate = now
      void invalidateNuxtQueries('scan.results')
      return
    }
    if (!resultsTimer) {
      const waitMs = Math.max(0, ROUTE_INVALIDATE_THROTTLE_MS - elapsed)
      resultsTimer = setTimeout(() => {
        resultsTimer = null
        lastResultsInvalidate = Date.now()
        void invalidateNuxtQueries('scan.results')
      }, waitMs)
    }
  }

  return useNuxtSubscription<WsEnvelope>({
    enabled: () => !!nuxtApp.$ws,
    source: (ctx) => {
      const ws = nuxtApp.$ws
      if (!ws)
        return
      const handler = (msg: WsEnvelope) => {
        void ctx.push(msg).catch((error) => {
          // The bridge already routed this rejection through `onError`.
          void error
        })
      }
      ws.on('*', handler)
      // A socket reconnect means we may have missed events during the gap —
      // tell the bridge to run `onResync` and recover.
      const offReconnect = ws.onReconnect(() => {
        void ctx.resync().catch((error) => {
          // The bridge already routed this rejection through `onError`.
          void error
        })
      })
      return () => {
        clearResultsTimer()
        ws.off('*', handler)
        offReconnect()
      }
    },
    onMessage: (envelope) => {
      if (envelope?.event === 'scan:route-complete') {
        scheduleResultsInvalidation()
        return
      }
      // A scan finishing (or being cancelled) makes its persisted results
      // available — refetch summary, per-route results, and meta (which now
      // carries the summary).
      if (envelope?.event === 'scan:complete' || envelope?.event === 'scan:cancelled' || envelope?.event === 'scan:error') {
        clearResultsTimer()
        return invalidateScanReads()
      }
    },
    // After a socket drop, conservatively refetch — a `scan:complete` that
    // fired while we were disconnected would otherwise be lost.
    onResync: () => {
      clearResultsTimer()
      return invalidateScanReads()
    },
    onError: error => logOperationalWarn('ui.websocket_message_failed', error, undefined, console),
  })
}
