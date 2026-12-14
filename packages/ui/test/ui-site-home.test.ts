import { describe, expect, it } from 'vitest'
import { filterSiteRows, siteGroupOptions } from '../app/features/sites/home-filters'
import { originOf, resolveSiteUrl } from '../app/features/sites/site-url'

const rows = [
  {
    name: 'Marketing',
    url: 'https://example.com/',
    slug: 'example.com',
    group: 'Production',
  },
  {
    name: 'Docs',
    url: 'https://docs.example.com/',
    slug: 'docs.example.com',
    group: 'Production',
  },
  {
    name: 'Staging App',
    url: 'https://staging.example.com/',
    slug: 'staging.example.com',
    group: 'Staging',
  },
  {
    name: 'Local Dev',
    url: 'http://localhost:3000/',
    slug: 'localhost:3000',
    group: null,
  },
]

describe('sites home filtering', () => {
  it('collects unique sorted group names', () => {
    expect(siteGroupOptions(rows)).toEqual(['Production', 'Staging'])
  })

  it('filters rows by search query and group', () => {
    expect(filterSiteRows(rows, '', 'all')).toHaveLength(4)
    expect(filterSiteRows(rows, '', 'Production').map(r => r.name)).toEqual(['Marketing', 'Docs'])
    expect(filterSiteRows(rows, 'localhost:3000', 'all').map(r => r.name)).toEqual(['Local Dev'])
    expect(filterSiteRows(rows, 'docs', 'Production').map(r => r.name)).toEqual(['Docs'])
    expect(filterSiteRows(rows, 'docs', 'Staging')).toEqual([])
  })

  it('parses valid site origins without throwing on legacy labels', () => {
    expect(originOf('https://example.com/pricing?q=1')).toBe('https://example.com')
    expect(originOf('http://localhost:3000/about')).toBe('http://localhost:3000')
    expect(originOf('not-a-url')).toBeNull()
    expect(resolveSiteUrl('example.com', [
      { url: 'http://example.com' },
      { url: 'https://example.com' },
    ])).toBe('https://example.com')
    expect(resolveSiteUrl('missing.test', [])).toBe('https://missing.test')
  })
})
