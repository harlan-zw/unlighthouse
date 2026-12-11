import { describe, expect, it } from 'vitest'
import { extractPageDiscovery } from '../src/util/html-discovery'

describe('extractPageDiscovery', () => {
  it('uses parsed HTML attributes and keeps unique same-origin page links', () => {
    const result = extractPageDiscovery({
      html: `
        <meta name="robots" content="index,follow">
        <a href=/about#team>About</a>
        <a href="/about">Duplicate</a>
        <a href="/private" rel="nofollow">Private</a>
        <a href="https://other.example/path">Elsewhere</a>
        <a href="/asset.js">Asset</a>
        <a href="/cdn-cgi/content?id=trap-token">Cloudflare trap</a>
      `,
      pageUrl: 'https://example.com/',
      siteUrl: 'https://example.com/',
    })

    expect(result.pageIndexable).toBe(true)
    expect(result.links).toEqual(['https://example.com/about'])
    expect(result.cloudflareTrapLinks).toBe(1)
    expect(result.malformedLinks).toEqual([])
  })

  it('honours page-level noindex and nofollow', () => {
    const result = extractPageDiscovery({
      html: '<meta name="robots" content="none"><a href="/about">About</a>',
      pageUrl: 'https://example.com/',
      siteUrl: 'https://example.com/',
    })

    expect(result.pageIndexable).toBe(false)
    expect(result.links).toEqual([])
  })

  it('filters feed, archive, office, and binary asset extensions', () => {
    const result = extractPageDiscovery({
      html: `
        <a href="/feed.rss">RSS</a>
        <a href="/posts.atom">Atom</a>
        <a href="/backup.tar">Tar</a>
        <a href="/pkg.tgz">Tgz</a>
        <a href="/data.bz2">Bz2</a>
        <a href="/pkg.xz">Xz</a>
        <a href="/pack.7z">7z</a>
        <a href="/pack.rar">Rar</a>
        <a href="/app.dmg">Dmg</a>
        <a href="/app.exe">Exe</a>
        <a href="/export.csv">Csv</a>
        <a href="/report.docx">Docx</a>
        <a href="/sheet.xlsx">Xlsx</a>
        <a href="/deck.pptx">Pptx</a>
        <a href="/book.epub">Epub</a>
        <a href="/doc.ps">Ps</a>
        <a href="/module.wasm">Wasm</a>
        <a href="/event.ics">Ics</a>
        <a href="/code.arc">Arc</a>
        <a href="/code.lisp">Lisp</a>
        <a href="/docs/guide">Docs</a>
      `,
      pageUrl: 'https://example.com/',
      siteUrl: 'https://example.com/',
    })

    expect(result.links).toEqual(['https://example.com/docs/guide'])
  })
})
