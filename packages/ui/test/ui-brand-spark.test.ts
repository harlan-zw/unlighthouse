import type { Category } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_SPARKS,
  categorySparkForKey,
  categorySparkForTab,
  sparkPath,
} from '../app/utils/brand-spark'

describe('brand spark helpers', () => {
  it('builds a curved diamond SVG path centered at (cx, cy)', () => {
    expect(sparkPath(128, 128, 76, 108)).toBe(
      'M 128 20 Q 139 112 204 128 Q 139 144 128 236 Q 117 144 52 128 Q 117 112 128 20 Z',
    )
    expect(sparkPath(76, 128, 54, 98)).toBe(
      'M 76 30 Q 84 113 130 128 Q 84 143 76 226 Q 68 143 22 128 Q 68 113 76 30 Z',
    )
    expect(sparkPath(50, 60, 20, 30)).toBe(
      'M 50 30 Q 53 55 70 60 Q 53 65 50 90 Q 47 65 30 60 Q 47 55 50 30 Z',
    )
  })

  it('maps all 5 audit categories to 5 unique spark roles', () => {
    const categories: Category[] = [
      'performance',
      'accessibility',
      'best-practices',
      'seo',
      'agentic-browsing',
    ]
    expect(Object.keys(CATEGORY_SPARKS).sort()).toEqual([...categories].sort())
    expect(CATEGORY_SPARKS).toEqual({
      'performance': 'emerald',
      'accessibility': 'cyan',
      'best-practices': 'amber',
      'seo': 'coral',
      'agentic-browsing': 'anchor',
    })
    expect(new Set(Object.values(CATEGORY_SPARKS)).size).toBe(5)
  })

  it('resolves spark roles by category key and returns null for unknown keys', () => {
    expect(categorySparkForKey('performance')).toBe('emerald')
    expect(categorySparkForKey('accessibility')).toBe('cyan')
    expect(categorySparkForKey('best-practices')).toBe('amber')
    expect(categorySparkForKey('seo')).toBe('coral')
    expect(categorySparkForKey('agentic-browsing')).toBe('anchor')
    expect(categorySparkForKey('unknown')).toBeNull()
    expect(categorySparkForKey('toString')).toBeNull()
  })

  it('maps check tab labels and pack paths to audit categories', () => {
    expect(categorySparkForTab('Performance metrics')).toBe('performance')
    expect(categorySparkForTab('cwv')).toBe('performance')
    expect(categorySparkForTab('/sites/example.com/scans/scan-1/packs/cwv?device=mobile')).toBe('performance')

    expect(categorySparkForTab('Accessibility')).toBe('accessibility')
    expect(categorySparkForTab('a11y-quick-wins')).toBe('accessibility')

    expect(categorySparkForTab('SEO')).toBe('seo')
    expect(categorySparkForTab('seo-basics')).toBe('seo')

    expect(categorySparkForTab('Best Practices')).toBe('best-practices')
    expect(categorySparkForTab('best-practices')).toBe('best-practices')

    expect(categorySparkForTab('Agentic Browsing')).toBe('agentic-browsing')
    expect(categorySparkForTab('agentic-browsing')).toBe('agentic-browsing')

    expect(categorySparkForTab('Insights')).toBeNull()
    expect(categorySparkForTab('Images')).toBeNull()
    expect(categorySparkForTab('JS Bundle')).toBeNull()
    expect(categorySparkForTab('CrUX')).toBeNull()
    expect(categorySparkForTab('Nuxt')).toBeNull()
    expect(categorySparkForTab('toString')).toBeNull()
  })
})
