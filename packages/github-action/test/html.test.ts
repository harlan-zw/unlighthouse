import { describe, expect, it } from 'vitest'
import { compareHtml, parsePaths, readBaseline } from '../src/html.ts'
import { passingPage } from './html-fixture'

const good = passingPage
const missing = { ...good, title: false }
const base = {
  version: 1,
  repository: 'test/docs',
  revision: 'a'.repeat(40),
  profile: 'html-mobile-v2',
  pages: [good],
}

describe('hTML comparisons', () => {
  it('names every selected page even when nothing changed', () => {
    const pricing = { ...good, path: '/pricing' }
    const result = compareHtml([good, pricing], {
      pages: [good, pricing],
    }, 'preview')
    expect(result.markdown).toContain('Pages compared · `/`, `/pricing`')
    const unavailable = compareHtml([pricing], null, 'preview')
    expect(unavailable.markdown).toContain('Pages selected · `/pricing`')
    expect(unavailable.markdown).not.toContain('Pages compared')
  })

  it('keeps regressions on other routes when a base page is unavailable', () => {
    const result = compareHtml([
      missing,
      { ...good, path: '/docs' },
    ], {
      pages: [
        good,
        {
          ...good,
          path: '/docs',
          title: null,
          description: null,
        },
      ],
    }, 'preview')
    expect(result).toMatchObject({
      status: 'partial',
      regressions: 1,
      report: { complete: 1, total: 2 },
    })
    expect(result.markdown).toContain('Baseline unavailable')
  })

  it('reports new and resolved checks even when the page score is unchanged', () => {
    const result = compareHtml([
      { ...good, description: false },
    ], {
      ...base,
      pages: [missing],
    })
    expect(result).toMatchObject({ status: 'regressed', regressions: 1, fixes: 1 })
    expect(result.markdown).toContain('Meta description')
    expect(result.markdown).toContain('Page title')
  })

  it('distinguishes an existing issue from a recovery', () => {
    const broken = {
      ...base,
      pages: [missing],
    }
    expect(compareHtml([missing], broken)).toMatchObject({ status: 'unchanged', regressions: 0 })
    expect(compareHtml([good], broken)).toMatchObject({ status: 'recovered', fixes: 1 })
    expect(compareHtml([good], base).status).toBe('clean')
  })

  it('retains known changes on incomplete pages', () => {
    const result = compareHtml([
      { ...missing, description: null },
    ], base)
    expect(result).toMatchObject({ status: 'partial', regressions: 1 })
    expect(result.markdown).toContain('Unavailable')
  })

  it('never treats a different path or missing page as a pass', () => {
    expect(compareHtml([
      { ...good, path: '/docs' },
    ], base).status).toBe('partial')
    expect(compareHtml([
      { ...good, title: null, description: null },
    ], base).status).toBe('partial')
  })

  it('exposes current failures without inventing a comparison', () => {
    expect(compareHtml([missing], undefined).status).toBe('standalone')
    expect(compareHtml([missing], null).status).toBe('unavailable')
    expect(compareHtml([missing], null).markdown).toContain('Page title')
  })

  it('requires compatible, complete baseline evidence', () => {
    expect(readBaseline(JSON.stringify(base), base.repository)).toEqual(base)
    for (const update of [
      { version: 2 },
      { profile: 'other' },
      { repository: 'test/other' },
      {
        pages: [good, good],
      },
      {
        pages: [
          { ...good, title: null },
        ],
      },
      { pages: [] },
    ]) {
      expect(readBaseline(JSON.stringify({
        ...base,
        ...update,
      }), base.repository)).toBeNull()
    }
    expect(readBaseline('invalid', base.repository)).toBeNull()
  })

  it('takes explicit site paths only', () => {
    expect(parsePaths('/, /docs/, /a-b')).toEqual(['/', '/docs/', '/a-b'])
    for (const input of [
      '',
      '//docs',
      '/..',
      '/a/../b',
      '/a//b',
      '/a,/a',
      '/%2e%2e',
      '/a?test',
      '/#foo',
      '/a,',
    ])
      expect(() => parsePaths(input)).toThrow()
  })
})

it('requires comparable outcomes and preserves explicit non-applicability in a baseline', () => {
  const none = { ...good, button: 'notApplicable' } as const
  const snapshot = {
    ...base,
    pages: [none],
  }
  expect(readBaseline(JSON.stringify(snapshot), base.repository)).toEqual(snapshot)
  expect(readBaseline(JSON.stringify({ ...base, profile: 'html-mobile-v1' }), base.repository)).toBeNull()
  expect(readBaseline(JSON.stringify({
    ...base,
    pages: [
      { ...good, main: undefined },
    ],
  }), base.repository)).toBeNull()
  expect(compareHtml([none], snapshot)).toMatchObject({ status: 'clean', regressions: 0, fixes: 0 })
  expect(compareHtml([
    { ...good, button: false },
  ], snapshot).regressions).toBe(0)
  expect(compareHtml([none], {
    pages: [
      { ...good, button: false },
    ],
  }).fixes).toBe(0)
  expect(compareHtml([
    { ...good, button: null, main: false },
  ], base)).toMatchObject({ status: 'partial', regressions: 1 })
})
