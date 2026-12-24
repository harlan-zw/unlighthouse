import type { Device } from '@unlighthouse/contracts'

export interface RunScanPreset {
  device: Device | 'both'
  /** False scans every route. */
  maxRoutes: number | false
}

export function useRunScanModal() {
  const isOpen = useState<boolean>('run-scan-modal:open', () => false)
  const prefilledUrl = useState<string>('run-scan-modal:url', () => '')

  const preset = useState<RunScanPreset | null>('run-scan-modal:preset', () => null)

  function openRunScan(url?: string, options?: RunScanPreset) {
    prefilledUrl.value = url?.trim() ?? ''
    preset.value = options ?? null
    isOpen.value = true
  }

  function closeRunScan() {
    isOpen.value = false
  }

  return {
    isOpen,
    prefilledUrl,
    preset,
    openRunScan,
    closeRunScan,
  }
}
