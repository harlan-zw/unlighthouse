import { describe, expect, it } from 'vitest'
import { formatTitleSite } from '../app/composables/usePageTitle'
import { formatDisplayUrl } from '../app/utils/site-url'

describe('formatDisplayUrl', () => {
  it('returns empty string for nullish or blank input', () => {
    expect(formatDisplayUrl(null)).toBe('')
    expect(formatDisplayUrl(undefined)).toBe('')
    expect(formatDisplayUrl('')).toBe('')
    expect(formatDisplayUrl('   ')).toBe('')
  })

  it('strips protocols and trailing slashes on origin-only URLs', () => {
    expect(formatDisplayUrl('https://example.com/')).toBe('example.com')
    expect(formatDisplayUrl('https://example.com')).toBe('example.com')
    expect(formatDisplayUrl('http://example.com///')).toBe('example.com')
    expect(formatDisplayUrl('http://127.0.0.1:4199/')).toBe('127.0.0.1:4199')
    expect(formatDisplayUrl('http://localhost:3000')).toBe('localhost:3000')
    expect(formatDisplayUrl('https://[::1]:4199/')).toBe('[::1]:4199')
    expect(formatDisplayUrl('ws://localhost:5678/')).toBe('localhost:5678')
    expect(formatDisplayUrl('ftp://files.example.com/')).toBe('files.example.com')
  })

  it('strips leading sc-domain: prefix', () => {
    expect(formatDisplayUrl('sc-domain:example.com')).toBe('example.com')
    expect(formatDisplayUrl('sc-domain:example.com/')).toBe('example.com')
    expect(formatDisplayUrl('SC-DOMAIN:www.example.com/')).toBe('www.example.com')
  })

  it('preserves www., ports, paths, queries, and hashes', () => {
    expect(formatDisplayUrl('https://example.com/blog')).toBe('example.com/blog')
    expect(formatDisplayUrl('https://example.com/blog/')).toBe('example.com/blog/')
    expect(formatDisplayUrl('https://www.example.com/')).toBe('www.example.com')
    expect(formatDisplayUrl('https://www.example.com:8443/path/to/page?foo=bar&baz=1#section')).toBe('www.example.com:8443/path/to/page?foo=bar&baz=1#section')
    expect(formatDisplayUrl('https://example.com/?q=hello')).toBe('example.com/?q=hello')
    expect(formatDisplayUrl('https://example.com/#top')).toBe('example.com/#top')
  })

  it('leaves relative paths and non-URL labels intact', () => {
    expect(formatDisplayUrl('/pricing')).toBe('/pricing')
    expect(formatDisplayUrl('/')).toBe('/')
    expect(formatDisplayUrl('Google Tag Manager')).toBe('Google Tag Manager')
    expect(formatDisplayUrl('  https://example.com/docs  ')).toBe('example.com/docs')
  })
})

describe('formatTitleSite', () => {
  it('omits protocol and retains non-default ports', () => {
    expect(formatTitleSite('http://127.0.0.1:4199/')).toBe('127.0.0.1:4199')
    expect(formatTitleSite('https://www.example.com:8443/docs/')).toBe('example.com:8443/docs')
    expect(formatTitleSite('https://www.example.com/')).toBe('example.com')
    expect(formatTitleSite('localhost:3000')).toBe('localhost:3000')
    expect(formatTitleSite('127.0.0.1:4199')).toBe('127.0.0.1:4199')
    expect(formatTitleSite('')).toBe('')
    expect(formatTitleSite(null)).toBe('')
  })
})
