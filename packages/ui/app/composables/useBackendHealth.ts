import { useIntervalFn } from '@vueuse/core'

// Owns the backend health-pulse that the sidebar chrome and the compare layout
// both render. Exposes optional root/site hints when provided by the host.
const HEALTH_POLL_MS = 5_000

export function useBackendHealth() {
  const api = useApi()
  // null = not yet probed (callers hide the pulse until the first result).
  const healthy = ref<boolean | null>(null)
  const root = ref<string | null>(null)
  const site = ref<string | null>(null)

  if (useIsStatic())
    return { healthy, root, site }

  async function check() {
    try {
      const data = await api.health({})
      healthy.value = true
      root.value = typeof data?.root === 'string' && data.root.trim()
        ? data.root.trim()
        : null
      site.value = typeof data?.site === 'string' && data.site.trim()
        ? data.site.trim()
        : null
    }
    catch (_err) {
      // Health failures are represented by the returned reactive state.
      healthy.value = false
    }
  }

  useIntervalFn(check, HEALTH_POLL_MS, { immediateCallback: true })

  return { healthy, root, site }
}
