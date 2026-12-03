import { describe, expect, it } from 'vitest'
import { formatRouteCount } from '../app/features/scan/pack-presentation'

describe('pack presentation', () => {
  it('formats singular and plural route counts', () => {
    expect(formatRouteCount(0)).toBe('0 routes')
    expect(formatRouteCount(1)).toBe('1 route')
    expect(formatRouteCount(2)).toBe('2 routes')
  })
})
