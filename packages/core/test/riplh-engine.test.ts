import type { ResolvedUserConfig } from '../src/types'
import { describe, expect, it } from 'vitest'
import { generateReportArtifacts } from '../src/puppeteer/tasks/lighthouse'
import { createScopedRiplhFetch, toLighthouseResult } from '../src/puppeteer/tasks/riplh'

const baseConfig = {
  site: 'https://example.com',
  auth: { username: 'admin', password: 'secret' },
  cookies: [{ name: 'sid', value: 'abc123' }],
  extraHeaders: { 'X-Custom': '1' },
  userAgent: 'UnlighthouseTest/1.0',
  lighthouseOptions: {
    formFactor: 'mobile',
    throttlingMethod: 'simulate',
    screenEmulation: { mobile: true, width: 412, height: 823, deviceScaleFactor: 1.75, disabled: false },
    emulatedUserAgent: 'MobileUA',
  },
} as unknown as ResolvedUserConfig

describe('riplh engine helpers', () => {
  it('attaches auth, cookies, and extraHeaders only to same-origin requests', async () => {
    const seen: Array<{ url: string, headers: Headers }> = []
    const stubFetch: typeof fetch = async (input, init) => {
      seen.push({ url: String(input), headers: new Headers(init?.headers) })
      return new Response('ok', { status: 200 })
    }

    const scoped = createScopedRiplhFetch(baseConfig, stubFetch)
    await scoped('https://example.com/about')
    await scoped('https://cdn.other.test/app.js')

    expect(seen[0].headers.get('authorization')).toMatch(/^Basic /)
    expect(seen[0].headers.get('cookie')).toBe('sid=abc123')
    expect(seen[0].headers.get('x-custom')).toBe('1')
    expect(seen[0].headers.get('user-agent')).toBe('UnlighthouseTest/1.0')

    expect(seen[1].headers.get('authorization')).toBeNull()
    expect(seen[1].headers.get('cookie')).toBeNull()
    expect(seen[1].headers.get('x-custom')).toBeNull()
    expect(seen[1].headers.get('user-agent')).toBe('UnlighthouseTest/1.0')
  })

  it('converts riplh LHR into a Lighthouse Result that ReportGenerator renders to HTML and JSON', () => {
    const rawLhr = {
      lighthouseVersion: '13.7.0',
      requestedUrl: 'https://example.com/',
      finalDisplayedUrl: 'https://example.com/',
      fetchTime: '2026-12-11T00:00:00.000Z',
      audits: {
        'document-title': {
          id: 'document-title',
          title: 'Document has a `<title>` element',
          description: 'Title',
          score: 1,
          scoreDisplayMode: 'binary',
        },
        'first-contentful-paint': {
          id: 'first-contentful-paint',
          title: 'First Contentful Paint',
          description: 'FCP',
          score: 0.98,
          scoreDisplayMode: 'numeric',
          numericValue: 1200,
          numericUnit: 'millisecond',
          displayValue: '1.2 s',
        },
      },
      categories: {
        performance: {
          id: 'performance',
          title: 'Performance',
          score: 0.98,
          auditRefs: [{ id: 'first-contentful-paint', weight: 10 }],
        },
        seo: {
          id: 'seo',
          title: 'SEO',
          score: 1,
          auditRefs: [{ id: 'document-title', weight: 1 }],
        },
      },
    }

    const result = toLighthouseResult(rawLhr, 'https://example.com/', baseConfig)
    expect(result.configSettings.channel).toBe('riplh')
    expect(result.configSettings.formFactor).toBe('mobile')

    const { html, json } = generateReportArtifacts(result)
    expect(html).toContain('<!doctype html>')
    expect(JSON.parse(json).categories.seo.score).toBe(1)
  })
})
