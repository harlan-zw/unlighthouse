import { computed, ref } from 'vue'

export interface RouteInspectSibling {
  path: string
  url?: string
  device?: string
}

export interface RouteInspectTarget {
  scanId: string
  path: string
  url?: string
  device?: string
  siblings?: RouteInspectSibling[]
}

const isOpen = ref(false)
const current = ref<RouteInspectTarget | null>(null)

function normalizePath(path: string): string {
  return path || '/'
}

function sameRouteIdentity(a: RouteInspectSibling, b: RouteInspectSibling): boolean {
  if (a.url && b.url)
    return a.url === b.url
  return normalizePath(a.path) === normalizePath(b.path)
}

export function findInspectSiblingIndex(target: RouteInspectTarget | null): number {
  const siblings = target?.siblings
  if (!target || !siblings?.length)
    return -1

  const exact = siblings.findIndex((sibling) => {
    if (!sameRouteIdentity(sibling, target))
      return false
    if (sibling.device && target.device)
      return sibling.device === target.device
    return sibling.device === target.device
  })
  if (exact !== -1)
    return exact

  return siblings.findIndex((sibling) => {
    if (!sameRouteIdentity(sibling, target))
      return false
    return !sibling.device || !target.device || sibling.device === target.device
  })
}

export function shouldOpenInSlideover(event: Pick<MouseEvent, 'button' | 'metaKey' | 'ctrlKey' | 'shiftKey' | 'altKey'>): boolean {
  return event.button === 0 && !event.metaKey && !event.ctrlKey && !event.shiftKey && !event.altKey
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value)
  }
  catch {
    return value
  }
}

export function targetFromScanRouteLink(link: string, fallbackScanId?: string): RouteInspectTarget | null {
  const [pathnamePart = '', queryPart = ''] = link.split('?')
  const match = pathnamePart.match(/\/scans\/([^/]+)\/route\/(.+)$/)
  if (!match?.[2])
    return null

  const scanId = match[1]
    ? safeDecode(match[1])
    : fallbackScanId
  if (!scanId)
    return null

  const params = new URLSearchParams(queryPart)
  return {
    scanId,
    path: safeDecode(match[2]),
    url: params.get('url') || undefined,
    device: params.get('device') || undefined,
  }
}

export function useRouteInspector() {
  const currentIndex = computed(() => findInspectSiblingIndex(current.value))
  const hasPrev = computed(() => currentIndex.value > 0)
  const hasNext = computed(() => {
    const len = current.value?.siblings?.length ?? 0
    return currentIndex.value >= 0 && currentIndex.value < len - 1
  })

  function openInspect(target: RouteInspectTarget) {
    current.value = target
    isOpen.value = true
  }

  function closeInspect() {
    isOpen.value = false
  }

  function stepInspect(dir: -1 | 1) {
    const active = current.value
    if (!active?.siblings?.length || currentIndex.value < 0)
      return
    const nextIdx = currentIndex.value + dir
    if (nextIdx < 0 || nextIdx >= active.siblings.length)
      return
    const sibling = active.siblings[nextIdx]
    if (!sibling)
      return
    current.value = {
      scanId: active.scanId,
      path: sibling.path,
      url: sibling.url,
      device: sibling.device,
      siblings: active.siblings,
    }
  }

  return {
    isOpen,
    current,
    hasPrev,
    hasNext,
    openInspect,
    closeInspect,
    stepInspect,
  }
}
