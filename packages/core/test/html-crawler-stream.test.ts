import type { CrawlEvent, SeedSource } from '@unlighthouse/contracts'
import { createServer } from 'node:http'
import { htmlCrawler } from '@unlighthouse/core/crawlers'
import { describe, expect, it } from 'vitest'

function seedsFor(urls: string[]): SeedSource {
  return {
    async* seeds() {
      for (const url of urls)
        yield { url, source: 'test' }
    },
  }
}

async function fixture(pages: Record<string, string | { status: number, headers?: Record<string, string>, body?: string }>) {
  const requests: string[] = []
  const server = createServer((req, res) => {
    requests.push(req.url!)
    const page = pages[req.url!] ?? { status: 404 }
    if (typeof page === 'string') {
      res.setHeader('content-type', 'text/html')
      res.end(page)
    }
    else {
      res.writeHead(page.status, page.headers)
      res.end(page.body)
    }
  })
  await new Promise<void>(resolve => server.listen(0, '127.0.0.1', resolve))
  const address = server.address()
  if (!address || typeof address === 'string')
    throw new Error('Fixture has no address')
  return {
    origin: `http://127.0.0.1:${address.port}`,
    requests,
    close: () => new Promise<void>((resolve, reject) => {
      server.close(error => error
        ? reject(error)
        : resolve())
      server.closeAllConnections()
    }),
  }
}

describe('hTML crawler', () => {
  it('audits the first seed while later seeds are still being discovered', async () => {
    const site = await fixture({ '/': '<h1>Home</h1>', '/later': '<h1>Later</h1>' })
    const release = Promise.withResolvers<void>()
    const started = Promise.withResolvers<void>()
    const seeds: SeedSource = {
      async* seeds() {
        yield { url: site.origin, source: 'test' }
        await release.promise
        yield { url: `${site.origin}/later`, source: 'test' }
      },
    }
    const audits: string[] = []
    const consume = (async () => {
      for await (const _event of htmlCrawler().run({
        seeds,
        audit: async (url) => { audits.push(url); started.resolve() },
      })) { /* Drain the public event stream. */ }
    })()
    try {
      const result = await Promise.race([
        started.promise.then(() => 'started'),
        new Promise<string>(resolve => setTimeout(resolve, 300, 'blocked')),
      ])
      expect(result).toBe('started')
    }
    finally {
      release.resolve()
      await consume
      await site.close()
    }
    expect(audits.map(url => new URL(url).pathname)).toEqual(['/', '/later'])
  })

  it('resolves redirected links, deduplicates URLs, and applies the route policy before fetching', async () => {
    const site = await fixture({
      '/': '<a href="/old">Old</a><a href="/blocked">Blocked</a><a href="/old#again">Again</a><a href="mailto:test@example.com">Mail</a>',
      '/old': {
        status: 302,
        headers: { location: '/nested/page' },
      },
      '/nested/page': '<a href="child?x=1&amp;y=2">Child</a><a href="https://offsite.test/">Offsite</a>',
      '/nested/child?x=1&y=2': '<p>Done</p>',
    })
    const audits: string[] = []
    try {
      for await (const _event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        allows: url => !url.endsWith('/blocked'),
        audit: async (url) => { audits.push(url) },
      })) { /* Drain. */ }
      expect(audits.map(url => new URL(url).pathname + new URL(url).search)).toEqual(['/', '/nested/page', '/nested/child?x=1&y=2'])
      expect(site.requests).not.toContain('/blocked')
      expect(site.requests.filter(url => url === '/old')).toHaveLength(1)
    }
    finally { await site.close() }
  })

  it('reads links from a start page outside the route policy without using up maxRoutes', async () => {
    const site = await fixture({
      '/': '<a href="/docs">Docs</a><a href="/blog">Blog</a>',
      '/docs': '<a href="/docs/intro">Intro</a><a href="/">Home</a>',
      '/docs/intro': '<p>Intro</p>',
    })
    const allows = (url: string) => new URL(url).pathname.startsWith('/docs')
    const run = async (noFollow: boolean) => {
      const audits: string[] = []
      for await (const _event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        startUrl: site.origin,
        allows,
        noFollow,
        maxRoutes: 2,
        audit: async (url) => {
          if (allows(url))
            audits.push(new URL(url).pathname)
        },
      })) { /* Drain. */ }
      return audits
    }
    try {
      expect(await run(false)).toEqual(['/docs', '/docs/intro'])
      expect(site.requests).toEqual(['/', '/docs', '/docs/intro'])
      expect(await run(true)).toEqual([])
      expect(site.requests).toHaveLength(3)
    }
    finally { await site.close() }
  })

  it.each([
    {
      name: 'counts an allowed redirect target toward maxRoutes',
      home: {
        status: 302,
        headers: { location: '/docs' },
      },
      audits: ['/docs'],
      skipped: [],
    },
    {
      name: 'skips a start page that fails',
      home: { status: 404 },
      audits: [],
      skipped: ['/'],
    },
  ])('$name', async ({ home, audits, skipped }) => {
    const site = await fixture({
      '/': home,
      '/docs': '<a href="/docs/intro">Intro</a>',
      '/docs/intro': '<p>Intro</p>',
    })
    const audited: string[] = []
    const events: Array<{ type: string, path: string }> = []
    try {
      for await (const event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        startUrl: site.origin,
        allows: url => new URL(url).pathname.startsWith('/docs'),
        maxRoutes: 1,
        audit: async (url) => { audited.push(new URL(url).pathname) },
      })) {
        if (event.type === 'url-skipped' || event.type === 'url-failed')
          events.push({ type: event.type, path: new URL(event.url).pathname })
      }
      expect(audited).toEqual(audits)
      expect(events).toEqual(skipped.map(path => ({ type: 'url-skipped', path })))
    }
    finally { await site.close() }
  })

  it('discovers canonical and x-default targets while skipping localized duplicate audits', async () => {
    const site = await fixture({
      '/': '<a href="/fr">French</a>',
      '/fr': '<link rel="alternate" hreflang="x-default" href="/en"><link rel="canonical" href="/canonical">',
      '/en': '<p>English</p>',
      '/canonical': '<p>Canonical</p>',
    })
    const audits: string[] = []
    const skipped: Array<{ url: string, reason: string }> = []
    try {
      for await (const event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        ignoreI18nPages: true,
        audit: async (url) => { audits.push(new URL(url).pathname) },
      })) {
        if (event.type === 'url-skipped')
          skipped.push({ url: new URL(event.url).pathname, reason: event.reason })
      }
      expect(audits.sort()).toEqual(['/', '/canonical', '/en'])
      expect(skipped).toEqual([
        { url: '/fr', reason: 'i18n-alternate' },
      ])
    }
    finally { await site.close() }
  })

  it('audits geo-redirected x-default homepages and follows links after canonical www host redirects', async () => {
    // 1. Geo-redirected homepage: / -> /au where /au points x-default back at /
    const geoSite = await fixture({
      '/': {
        status: 302,
        headers: { location: '/au' },
      },
      '/au': '<link rel="alternate" hreflang="x-default" href="/"><a href="/au/pricing">Pricing</a>',
      '/au/pricing': '<p>Pricing</p>',
    })
    const geoAudits: string[] = []
    try {
      for await (const _event of htmlCrawler().run({
        seeds: seedsFor([geoSite.origin]),
        ignoreI18nPages: true,
        audit: async (url) => { geoAudits.push(new URL(url).pathname) },
      })) { /* Drain. */ }
      expect(geoAudits.sort()).toEqual(['/au', '/au/pricing'])
    }
    finally { await geoSite.close() }

    // 2. Canonical host redirect: www.rust-lang.org/ -> rust-lang.org/
    const hostAudits: string[] = []
    const hostCrawler = htmlCrawler({
      site: 'https://www.rust-lang.org',
      fetch: async (input) => {
        const url = String(input)
        if (url === 'https://www.rust-lang.org/') {
          return new Response(null, {
            status: 301,
            headers: { location: 'https://rust-lang.org/' },
          })
        }
        if (url === 'https://rust-lang.org/') {
          return new Response('<link rel="alternate" hreflang="x-default" href="https://www.rust-lang.org/"><a href="https://rust-lang.org/learn">Learn</a>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          })
        }
        if (url === 'https://rust-lang.org/learn') {
          return new Response('<p>Learn Rust</p>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          })
        }
        return new Response('Not found', { status: 404 })
      },
    })
    for await (const _event of hostCrawler.run({
      seeds: seedsFor(['https://www.rust-lang.org/']),
      ignoreI18nPages: true,
      audit: async (url) => { hostAudits.push(url) },
    })) { /* Drain. */ }
    expect(hostAudits.sort()).toEqual(['https://rust-lang.org/', 'https://rust-lang.org/learn'])

    // 3. Combined www -> apex + geo redirect: www.example.test/ -> example.test/au with x-default="/"
    const combinedAudits: string[] = []
    const combinedCrawler = htmlCrawler({
      site: 'https://www.example.test',
      fetch: async (input) => {
        const url = String(input)
        if (url === 'https://www.example.test/') {
          return new Response(null, {
            status: 302,
            headers: { location: 'https://example.test/au' },
          })
        }
        if (url === 'https://example.test/au') {
          return new Response('<link rel="alternate" hreflang="x-default" href="/"><a href="/au/pricing">Pricing</a>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          })
        }
        if (url === 'https://example.test/au/pricing') {
          return new Response('<p>Pricing</p>', {
            status: 200,
            headers: { 'content-type': 'text/html' },
          })
        }
        return new Response('Not found', { status: 404 })
      },
    })
    for await (const _event of combinedCrawler.run({
      seeds: seedsFor(['https://www.example.test/']),
      ignoreI18nPages: true,
      audit: async (url) => { combinedAudits.push(url) },
    })) { /* Drain. */ }
    expect(combinedAudits.sort()).toEqual(['https://example.test/au', 'https://example.test/au/pricing'])
  })

  it('limits discovered routes and does not follow links in page mode', async () => {
    const site = await fixture({ '/': '<a href="/one">One</a><a href="/two">Two</a>', '/one': '<p>One</p>', '/two': '<p>Two</p>' })
    try {
      const audits: string[] = []
      for await (const _event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        maxRoutes: 2,
        audit: async (url) => { audits.push(new URL(url).pathname) },
      })) { /* Drain. */ }
      expect(audits).toEqual(['/', '/one'])
      const pageAudits: string[] = []
      for await (const _event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        noFollow: true,
        audit: async (url) => { pageAudits.push(new URL(url).pathname) },
      })) { /* Drain. */ }
      expect(pageAudits).toEqual(['/'])
    }
    finally { await site.close() }
  })

  it.each([undefined, 4])('checks downloads and excluded redirects with a route limit of %s', async (maxRoutes) => {
    const site = await fixture({
      '/': '<a href="/download">PDF</a><a href="/old">Old</a>',
      '/download': {
        status: 200,
        headers: { 'content-type': 'application/pdf' },
      },
      '/old': {
        status: 302,
        headers: { location: '/excluded' },
      },
      '/specified': {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
    })
    try {
      const failed: string[] = []
      const audits: string[] = []
      for await (const event of htmlCrawler().run({
        seeds: seedsFor([site.origin, `${site.origin}/specified`]),
        maxRoutes,
        ignoreI18nPages: false,
        allows: url => !url.endsWith('/excluded'),
        audit: async (url) => { audits.push(new URL(url).pathname) },
      })) {
        if (event.type === 'url-failed')
          failed.push(new URL(event.url).pathname)
      }
      expect(failed.sort()).toEqual(['/specified'])
      expect(audits).toEqual(['/'])
      expect(site.requests).not.toContain('/excluded')
    }
    finally { await site.close() }
  })

  it.each(['before', 'after'])('reports a non-HTML seed once when it arrives %s link discovery', async (order) => {
    const site = await fixture({
      '/': '<a href="/data">Data</a><a href="/end">End</a>',
      '/data': {
        status: 200,
        headers: { 'content-type': 'application/json' },
      },
      '/end': '<p>Done</p>',
    })
    const end = Promise.withResolvers<void>()
    const data = `${site.origin}/data`
    const seeds: SeedSource = {
      async* seeds() {
        yield { url: site.origin, source: 'test' }
        if (order === 'after')
          await end.promise
        yield { url: data, source: 'sitemap' }
        yield { url: data, source: 'sitemap' }
      },
    }
    try {
      const failed: string[] = []
      for await (const event of htmlCrawler({ concurrency: 1 }).run({
        seeds,
        audit: async (url) => {
          if (url.endsWith('/end'))
            end.resolve()
        },
      })) {
        if (event.type === 'url-failed')
          failed.push(event.url)
      }
      expect(failed).toEqual([data])
      expect(site.requests.filter(path => path === '/data')).toHaveLength(1)
    }
    finally { await site.close() }
  })

  it.each([204, 205])('rejects HTTP %i even with HTML headers', async (status) => {
    const site = await fixture({
      '/': '<a href="/empty">Empty</a>',
      '/empty': {
        status,
        headers: { 'content-type': 'text/html' },
      },
    })
    try {
      const events: CrawlEvent[] = []
      for await (const event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        audit: async () => {},
      })) events.push(event)
      expect(events).toContainEqual(expect.objectContaining({ type: 'url-failed', url: `${site.origin}/empty` }))
    }
    finally { await site.close() }
  })

  it('reports HTTP and audit failures without losing successful routes', async () => {
    const site = await fixture({ '/': '<a href="/missing">Missing</a><a href="/bad-audit">Bad</a>', '/bad-audit': '<p>Bad</p>' })
    const events: CrawlEvent[] = []
    try {
      for await (const event of htmlCrawler().run({
        seeds: seedsFor([site.origin]),
        audit: async (url) => {
          if (url.endsWith('/bad-audit'))
            throw new Error('Audit failed')
        },
      })) events.push(event)
      expect(events.filter(e => e.type === 'url-failed').map(e => new URL(e.url).pathname).sort()).toEqual(['/bad-audit', '/missing'])
      expect(events).toContainEqual({ type: 'url-completed', url: `${site.origin}/` })
    }
    finally { await site.close() }
  })
})

it('aborts a hanging HTML response and restores idle state', async () => {
  const controller = new AbortController()
  const crawler = htmlCrawler({
    fetch: async (_input, init) => {
      controller.abort()
      init?.signal?.throwIfAborted()
      throw new Error('Abort did not propagate')
    },
  })
  const events: CrawlEvent[] = []
  for await (const event of crawler.run({
    seeds: seedsFor(['http://localhost/']),
    signal: controller.signal,
    audit: async () => { throw new Error('Must not audit') },
  })) events.push(event)
  expect(events.filter(event => event.type === 'url-failed')).toEqual([])
  expect(crawler.state?.()).toBe('idle')
})

it('caps HTML bytes, retries transport failures once, and isolates credentials across redirects', async () => {
  const requests: Array<{ url: string, headers: Headers }> = []
  let failed = false
  const crawler = htmlCrawler({
    site: 'https://example.test',
    maxHtmlBytes: 16,
    fetchConfig: {
      auth: { username: 'test', password: 'secret' },
      extraHeaders: { 'x-private': 'secret' },
    },
    fetch: async (input, init) => {
      requests.push({
        url: String(input),
        headers: new Headers(init?.headers),
      })
      if (!failed) {
        failed = true
        throw new Error('Connection reset')
      }
      if (String(input) === 'https://example.test/') {
        return new Response(null, {
          status: 302,
          headers: { location: 'https://other.test/' },
        })
      }
      return new Response('a'.repeat(17), {
        headers: { 'content-type': 'text/html' },
      })
    },
  })
  const events: CrawlEvent[] = []
  for await (const event of crawler.run({
    seeds: seedsFor(['https://example.test/']),
    audit: async () => { throw new Error('Must not audit') },
  })) events.push(event)
  expect(requests).toHaveLength(3)
  expect(requests[0]!.headers.get('authorization')).toMatch(/^Basic /)
  expect(requests[2]!.headers.get('authorization')).toBeNull()
  expect(requests[2]!.headers.get('x-private')).toBeNull()
  expect(events.find(event => event.type === 'url-failed')).toMatchObject({
    error: { message: 'HTML exceeds 16 bytes: https://other.test/' },
  })
})

it('bounds active audits and resets discovery between runs', async () => {
  const crawler = htmlCrawler({
    concurrency: 2,
    fetch: async () => new Response('<p>Page</p>', {
      headers: { 'content-type': 'text/html' },
    }),
  })
  let active = 0
  let peak = 0
  const audits: string[] = []
  for (let run = 0; run < 2; run++) {
    for await (const _event of crawler.run({
      seeds: seedsFor(['http://localhost/one', 'http://localhost/two', 'http://localhost/three']),
      audit: async (url) => {
        active++
        peak = Math.max(peak, active)
        audits.push(url)
        await new Promise(resolve => setTimeout(resolve, 5))
        active--
      },
    })) { /* Drain. */ }
  }
  expect(peak).toBe(2)
  expect(audits).toHaveLength(6)
})

it('finishes at the route limit without asking for another seed', async () => {
  const seeds: SeedSource = {
    async* seeds() {
      yield { url: 'http://localhost/', source: 'test' }
      throw new Error('Should not request another seed')
    },
  }
  const audits: string[] = []
  for await (const _event of htmlCrawler({
    fetch: async () => new Response('<p>Page</p>', {
      headers: { 'content-type': 'text/html' },
    }),
  }).run({
    seeds,
    maxRoutes: 1,
    audit: async (url) => { audits.push(url) },
  })) { /* Drain. */ }
  expect(audits).toEqual(['http://localhost/'])
})

it('retries a transient HTTP failure before auditing the page', async () => {
  let requests = 0
  const audited: string[] = []
  const crawler = htmlCrawler({
    fetch: async () => {
      requests++
      return requests === 1
        ? new Response('Busy', {
            status: 503,
            headers: { 'retry-after': '0' },
          })
        : new Response('<h1>Recovered</h1>', {
            headers: { 'content-type': 'text/html' },
          })
    },
  })
  for await (const _event of crawler.run({
    seeds: seedsFor(['http://localhost/']),
    audit: async (url) => { audited.push(url) },
  })) { /* Drain. */ }
  expect(requests).toBe(2)
  expect(audited).toEqual(['http://localhost/'])
})

it('decodes links using the response charset', async () => {
  const audited: string[] = []
  const crawler = htmlCrawler({
    fetch: async () => new Response(Buffer.from('<a href="/café">Page</a>', 'latin1'), {
      headers: { 'content-type': 'text/html; charset=iso-8859-1' },
    }),
  })
  for await (const _event of crawler.run({
    seeds: seedsFor(['http://localhost/']),
    audit: async (url) => { audited.push(url) },
  })) { /* Drain. */ }
  expect(audited).toEqual(['http://localhost/', 'http://localhost/caf%C3%A9'])
})

it('exits immediately after maxRoutes are audited while a slow seed source is still pending', async () => {
  const releaseSeed = Promise.withResolvers<void>()
  let seedReturned = false
  const seeds: SeedSource = {
    seeds() {
      let step = 0
      return {
        [Symbol.asyncIterator]() {
          return {
            async next() {
              if (step === 0) {
                step++
                return {
                  value: { url: 'http://localhost/', source: 'manual' },
                  done: false,
                }
              }
              await releaseSeed.promise
              return { value: undefined, done: true }
            },
            async return() {
              seedReturned = true
              releaseSeed.resolve()
              return { value: undefined, done: true }
            },
          }
        },
      }
    },
  }
  const crawler = htmlCrawler({
    fetch: async (input) => {
      const url = String(input)
      if (url === 'http://localhost/') {
        return new Response('<a href="/one">One</a><a href="/two">Two</a>', {
          headers: { 'content-type': 'text/html' },
        })
      }
      return new Response('<p>Page</p>', {
        headers: { 'content-type': 'text/html' },
      })
    },
  })
  const audited: string[] = []
  const consume = (async () => {
    for await (const _event of crawler.run({
      seeds,
      maxRoutes: 2,
      audit: async (url) => { audited.push(url) },
    })) { /* Drain. */ }
    return 'done'
  })()
  try {
    const outcome = await Promise.race([
      consume,
      new Promise<string>(resolve => setTimeout(resolve, 300, 'hung')),
    ])
    expect(outcome).toBe('done')
    expect(audited).toEqual(['http://localhost/', 'http://localhost/one'])
    expect(seedReturned).toBe(true)
  }
  finally {
    releaseSeed.resolve()
    await consume
  }
})

it('validates the last route without discovering more links at maxRoutes', async () => {
  const fetched: string[] = []
  const audited: string[] = []
  const crawler = htmlCrawler({
    fetch: async (input) => {
      const url = String(input)
      fetched.push(url)
      return new Response('<a href="/one">One</a><a href="/two">Two</a>', {
        headers: { 'content-type': 'text/html' },
      })
    },
  })
  for await (const _event of crawler.run({
    seeds: seedsFor(['http://localhost/']),
    maxRoutes: 2,
    ignoreI18nPages: false,
    audit: async (url) => { audited.push(url) },
  })) { /* Drain. */ }
  expect(audited).toEqual(['http://localhost/', 'http://localhost/one'])
  expect(fetched).toEqual(['http://localhost/', 'http://localhost/one'])
})

it('captures prefetched HTML documents with redirectChain, headers, and ttfbMs and sends a Chrome-like default UA', async () => {
  const docs: Array<{ url: string, finalUrl: string, html: string, statusCode: number, headers: Record<string, string>, redirectChain: string[], ttfbMs: number }> = []
  const userAgents: Array<string | null> = []
  const crawler = htmlCrawler({
    onHtmlFetched: doc => docs.push(doc),
    fetch: async (input, init) => {
      userAgents.push(new Headers(init?.headers).get('user-agent'))
      const url = String(input)
      if (url === 'http://localhost/start') {
        return new Response(null, {
          status: 301,
          headers: { location: '/final' },
        })
      }
      return new Response('<h1>Final</h1>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8', 'x-cache': 'HIT' },
      })
    },
  })
  for await (const _event of crawler.run({
    seeds: seedsFor(['http://localhost/start']),
    audit: async () => {},
  })) { /* Drain. */ }
  expect(userAgents[0]).toMatch(/Chrome\//)
  expect(docs).toHaveLength(1)
  expect(docs[0]).toMatchObject({
    url: 'http://localhost/start',
    finalUrl: 'http://localhost/final',
    html: '<h1>Final</h1>',
    statusCode: 200,
    redirectChain: ['http://localhost/start'],
  })
  expect(docs[0]!.headers['x-cache']).toBe('HIT')
  expect(docs[0]!.ttfbMs).toBeGreaterThanOrEqual(0)
})

it('primes the first seed before fanning remaining routes out to full concurrency', async () => {
  let firstAuditDone = false
  let startedBeforeFirstDone = 0
  let inFlight = 0
  let peakAfterPrime = 0
  const audited: string[] = []

  const crawler = htmlCrawler({
    concurrency: 4,
    primeFirstSeed: true,
    fetch: async () => new Response('<p>Page</p>', {
      headers: { 'content-type': 'text/html' },
    }),
  })

  for await (const _event of crawler.run({
    seeds: seedsFor([
      'http://localhost/first',
      'http://localhost/second',
      'http://localhost/third',
      'http://localhost/fourth',
    ]),
    audit: async (url) => {
      if (url !== 'http://localhost/first' && !firstAuditDone)
        startedBeforeFirstDone++
      inFlight++
      if (firstAuditDone)
        peakAfterPrime = Math.max(peakAfterPrime, inFlight)
      await new Promise(resolve => setTimeout(resolve, 20))
      audited.push(url)
      if (url === 'http://localhost/first')
        firstAuditDone = true
      inFlight--
    },
  })) { /* Drain. */ }

  expect(startedBeforeFirstDone).toBe(0)
  expect(peakAfterPrime).toBeGreaterThanOrEqual(2)
  expect(audited).toHaveLength(4)

  // Single-route site exits cleanly with primeFirstSeed enabled.
  const singleAudits: string[] = []
  for await (const _event of crawler.run({
    seeds: seedsFor(['http://localhost/only']),
    audit: async (url) => { singleAudits.push(url) },
  })) { /* Drain. */ }
  expect(singleAudits).toEqual(['http://localhost/only'])
})
