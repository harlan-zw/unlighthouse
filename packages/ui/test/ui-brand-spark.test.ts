import type { Category } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import {
  CATEGORY_SPARKS,
  categorySparkForKey,
  categorySparkForTab,
  inSparkOrder,
  scoresLabel,
  scoreSparks,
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

describe('score sparks', () => {
  it('draws the brand mark for a perfect site, in the shared left to right order', () => {
    const sparks = scoreSparks({
      'performance': 1,
      'accessibility': 1,
      'best-practices': 1,
      'seo': 1,
      'agentic-browsing': 1,
    })
    expect(sparks.map(spark => spark.role)).toEqual([
      'anchor',
      'cyan',
      'emerald',
      'amber',
      'coral',
    ])
    expect(sparks[0]!.d).toBe(sparkPath(76, 128, 54, 98))
    expect(sparks[4]!.d).toBe(sparkPath(180, 128, 54, 98))
  })

  it('scales each spark linearly and clamps scores outside 0 to 1', () => {
    expect(scoreSparks({ performance: 0.5 })[0]!.d).toBe(sparkPath(128, 128, 27, 49))
    expect(scoreSparks({ performance: 2 })[0]!.d).toBe(sparkPath(128, 128, 54, 98))
  })

  it('leaves out a category without a score, but keeps a zero score', () => {
    expect(scoreSparks({ performance: null, seo: 0 }).map(spark => spark.category)).toEqual(['seo'])
  })

  it('sorts keyed items into spark order and keeps unknown ones last', () => {
    expect(inSparkOrder([
      { id: 'pwa' },
      { id: 'seo' },
      { id: 'performance' },
      { id: 'agentic-browsing' },
    ]).map(item => item.id))
      .toEqual([
        'agentic-browsing',
        'performance',
        'seo',
        'pwa',
      ])
  })

  it('describes the scores in text', () => {
    expect(scoresLabel({ performance: 0.44, seo: 0.86, accessibility: null })).toBe('Performance 44, SEO 86')
    expect(scoresLabel({})).toBe('No scores yet')
  })
})
