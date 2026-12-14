import { afterEach, describe, expect, it } from 'vitest'
import {
  findInspectSiblingIndex,
  shouldOpenInSlideover,
  targetFromScanRouteLink,
  useRouteInspector,
} from '../app/composables/useRouteInspector'

describe('useRouteInspector', () => {
  afterEach(() => {
    const inspector = useRouteInspector()
    inspector.closeInspect()
    inspector.current.value = null
  })

  it('opens, steps across siblings with device disambiguation, and closes', () => {
    const inspector = useRouteInspector()
    const siblings = [
      { path: '/', url: 'https://example.com/', device: 'mobile' },
      { path: '/', url: 'https://example.com/', device: 'desktop' },
      { path: '/pricing', url: 'https://example.com/pricing', device: 'mobile' },
    ]

    inspector.openInspect({
      scanId: 'scan-1',
      path: '/',
      url: 'https://example.com/',
      device: 'desktop',
      siblings,
    })

    expect(inspector.isOpen.value).toBe(true)
    expect(inspector.hasPrev.value).toBe(true)
    expect(inspector.hasNext.value).toBe(true)

    inspector.stepInspect(-1)
    expect(inspector.current.value?.device).toBe('mobile')
    expect(inspector.current.value?.path).toBe('/')
    expect(inspector.hasPrev.value).toBe(false)
    expect(inspector.hasNext.value).toBe(true)

    // No-op when already at start.
    inspector.stepInspect(-1)
    expect(inspector.current.value?.device).toBe('mobile')

    inspector.stepInspect(1)
    inspector.stepInspect(1)
    expect(inspector.current.value?.path).toBe('/pricing')
    expect(inspector.current.value?.scanId).toBe('scan-1')
    expect(inspector.hasPrev.value).toBe(true)
    expect(inspector.hasNext.value).toBe(false)

    // No-op when already at end.
    inspector.stepInspect(1)
    expect(inspector.current.value?.path).toBe('/pricing')

    inspector.closeInspect()
    expect(inspector.isOpen.value).toBe(false)
  })

  it('matches sibling path fallback when url is absent and handles missing/unmatched siblings', () => {
    expect(findInspectSiblingIndex(null)).toBe(-1)
    expect(findInspectSiblingIndex({ scanId: 's1', path: '/' })).toBe(-1)
    expect(findInspectSiblingIndex({
      scanId: 's1',
      path: '/missing',
      siblings: [
        { path: '/about' },
        { path: '/' },
      ],
    })).toBe(-1)

    const idx = findInspectSiblingIndex({
      scanId: 's1',
      path: '',
      siblings: [
        { path: '/about' },
        { path: '/' },
      ],
    })
    expect(idx).toBe(1)

    expect(findInspectSiblingIndex({
      scanId: 's1',
      path: '/',
      siblings: [
        { path: '/', url: 'https://example.com/', device: 'mobile' },
        { path: '/', url: 'https://example.com/', device: 'desktop' },
      ],
    })).toBe(0)
  })

  it('ignores stepInspect when current target is outside siblings', () => {
    const inspector = useRouteInspector()
    inspector.openInspect({
      scanId: 'scan-1',
      path: '/unknown',
      siblings: [
        { path: '/' },
        { path: '/pricing' },
      ],
    })

    expect(inspector.hasPrev.value).toBe(false)
    expect(inspector.hasNext.value).toBe(false)
    inspector.stepInspect(1)
    expect(inspector.current.value?.path).toBe('/unknown')
  })

  it('keeps modifier-clicks and non-primary mouse buttons for native tab opening', () => {
    expect(shouldOpenInSlideover({
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    })).toBe(true)
    expect(shouldOpenInSlideover({
      button: 1,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    })).toBe(false)
    expect(shouldOpenInSlideover({
      button: 0,
      metaKey: true,
      ctrlKey: false,
      shiftKey: false,
      altKey: false,
    })).toBe(false)
    expect(shouldOpenInSlideover({
      button: 0,
      metaKey: false,
      ctrlKey: true,
      shiftKey: false,
      altKey: false,
    })).toBe(false)
    expect(shouldOpenInSlideover({
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: true,
      altKey: false,
    })).toBe(false)
    expect(shouldOpenInSlideover({
      button: 0,
      metaKey: false,
      ctrlKey: false,
      shiftKey: false,
      altKey: true,
    })).toBe(false)
  })

  it('parses scan route links into slide-over targets and handles malformed encoding', () => {
    expect(targetFromScanRouteLink('/sites/demo/overview')).toBeNull()

    expect(
      targetFromScanRouteLink('/sites/demo/scans/scan%2D1/route/%2Fpricing?url=https%3A%2F%2Fexample.com%2Fpricing&device=desktop'),
    ).toEqual({
      scanId: 'scan-1',
      path: '/pricing',
      url: 'https://example.com/pricing',
      device: 'desktop',
    })

    expect(targetFromScanRouteLink('/sites/demo/scans/scan-2/route/%ZZbad')).toEqual({
      scanId: 'scan-2',
      path: '%ZZbad',
      url: undefined,
      device: undefined,
    })
  })
})
