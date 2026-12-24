import { toast } from 'vue-sonner'
import { scanLinkPath } from '~/features/scan/scan-links'
import { useScanStore } from '~/stores/scan'
import { siteSlug } from '~/utils/site'
import { formatDisplayUrl } from '~/utils/site-url'

type StartScanOptions = Parameters<ReturnType<typeof useScanStore>['startScan']>[1]

/** Start a scan and open it. Every scan form shares one conflict and error path. */
export function useStartScan(onStarted?: (result: { scanId: string, site: string }) => void) {
  const router = useRouter()
  const store = useScanStore()
  const loading = ref(false)
  const submitError = ref('')

  function openScan(scanId: string, site: string) {
    onStarted?.({ scanId, site })
    void router.push(scanLinkPath(encodeURIComponent(siteSlug(site)), scanId))
  }

  async function start(url: string, options: StartScanOptions) {
    submitError.value = ''
    loading.value = true
    try {
      const result = await store.startScan(url, options)
      toast.success('Scan started', {
        description: formatDisplayUrl(url),
      })
      openScan(result.scanId, url)
    }
    catch (error) {
      if (error instanceof Error && error.name === 'ACTIVE_SCAN_CONFLICT') {
        toast.error('Scan already running', { description: 'Open the active scan or cancel it before starting another.' })
        if (store.scanId)
          openScan(store.scanId, store.site || url)
        return
      }
      const message = normalizeApiError(error).message.replace(/[.\s]+$/, '')
      submitError.value = `${message}. Check the URL and retry.`
    }
    finally {
      loading.value = false
    }
  }

  return { loading, submitError, start }
}
