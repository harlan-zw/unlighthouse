export function useRunScanModal() {
  const isOpen = useState<boolean>('run-scan-modal:open', () => false)
  const prefilledUrl = useState<string>('run-scan-modal:url', () => '')

  function openRunScan(url?: string) {
    prefilledUrl.value = url?.trim() ?? ''
    isOpen.value = true
  }

  function closeRunScan() {
    isOpen.value = false
  }

  return {
    isOpen,
    prefilledUrl,
    openRunScan,
    closeRunScan,
  }
}
