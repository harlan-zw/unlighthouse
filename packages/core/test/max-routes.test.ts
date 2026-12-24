import type { CrawlerRunOptions, SeedSource } from '@unlighthouse/contracts'
import { createUnlighthouseCore } from '@unlighthouse/core'
import { htmlCrawler, parallelMapCrawler } from '@unlighthouse/core/crawlers'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { describe, expect, it } from 'vitest'

describe('per-run route limit', () => {
  it('stops dispatching finite seeds at maxRoutes', async () => {
    const seeds: SeedSource = {
      async* seeds() {
        for (const path of ['/a', '/b', '/c'])
          yield { url: `https://example.com${path}`, source: 'test' }
      },
    }
    const audited: string[] = []

    for await (const _event of parallelMapCrawler({ concurrency: 1 }).run({
      seeds,
      maxRoutes: 2,
      audit: async url => audited.push(url),
    })) {
      // Drain the adapter event stream.
    }

    expect(audited).toEqual(['https://example.com/a', 'https://example.com/b'])
  })

  it.each([1001, Number.POSITIVE_INFINITY])('crawls past 1000 routes with maxRoutes %s', async (maxRoutes) => {
    const seeds: SeedSource = {
      async* seeds() {
        for (let index = 0; index < 1001; index++)
          yield { url: `https://example.com/${index}`, source: 'test' }
      },
    }
    let audited = 0

    for await (const _event of htmlCrawler({
      concurrency: 50,
      fetch: async () => new Response('<p>Page</p>', {
        headers: { 'content-type': 'text/html' },
      }),
    }).run({
      seeds,
      maxRoutes,
      noFollow: true,
      audit: async () => { audited++ },
    })) {
      // Drain the adapter event stream.
    }

    expect(audited).toBe(1001)
  })

  it.each([
    { configured: 200 as const, override: 100, expected: 100 },
    { configured: 200 as const, override: false as const, expected: Number.POSITIVE_INFINITY },
    { configured: 200 as const, override: undefined, expected: 200 },
    { configured: false as const, override: undefined, expected: Number.POSITIVE_INFINITY },
  ])('maps maxRoutes $configured with override $override onto the crawler', async ({ configured, override, expected }) => {
    let receivedMaxRoutes: number | undefined
    const core = createUnlighthouseCore({
      config: {
        site: 'https://example.com',
        scanner: { maxRoutes: configured },
      },
      auditor: {
        capabilities: {
          reliablePerfScores: true,
          reliableFieldData: false,
          supportsThrottling: true,
          categories: ['performance'],
        },
        audit: async () => {
          throw new Error('audit should not run without seeds')
        },
      },
      seeds: {
        async* seeds() {},
      },
      crawler: {
        async* run(options: CrawlerRunOptions) {
          receivedMaxRoutes = options.maxRoutes
          yield { type: 'idle' as const }
        },
      },
      storage: memoryStorage(),
    })

    await core.run({
      overrides: { maxRoutes: override },
    }).done

    expect(receivedMaxRoutes).toBe(expected)
  })
})
