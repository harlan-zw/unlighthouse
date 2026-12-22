import { describe, expect, it } from 'vitest'
import { groupRoutesByFamily, hasRouteFamilies } from '../app/features/scan/route-families'

describe('route families', () => {
  it('groups routes by family, with unmatched routes last', () => {
    const groups = groupRoutesByFamily([
      { path: '/other', routeName: null },
      { path: '/docs/b', routeName: 'docs-slug' },
      { path: '/blog/a', routeName: 'blog-slug' },
      { path: '/docs/a', routeName: 'docs-slug' },
    ])
    expect(groups.map(group => [
      group.family,
      group.rows.map(row => row.path),
    ])).toEqual([
      [
        'blog-slug',
        ['/blog/a'],
      ],
      [
        'docs-slug',
        ['/docs/b', '/docs/a'],
      ],
      [
        null,
        ['/other'],
      ],
    ])
  })

  it('collects every kind of missing family in one group', () => {
    const rows = [
      { path: '/a', routeName: null },
      { path: '/b', routeName: '' },
      { path: '/c' },
    ]
    expect(groupRoutesByFamily(rows)).toEqual([
      { family: null, rows },
    ])
  })

  it('reports families only when at least one route has one', () => {
    expect(hasRouteFamilies([])).toBe(false)
    expect(hasRouteFamilies([
      { routeName: null },
      { routeName: '' },
      {},
    ])).toBe(false)
    expect(hasRouteFamilies([
      { routeName: null },
      { routeName: 'blog-slug' },
    ])).toBe(true)
  })
})
