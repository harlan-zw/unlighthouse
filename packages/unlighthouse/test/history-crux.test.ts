import { mkdtemp, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { createLogger } from '@unlighthouse/core/logger'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createLocalRuntime } from '../src/local-runtime'

const tempDirs: string[] = []
const realFetch = globalThis.fetch

async function makeTempDir(prefix: string): Promise<string> {
  const dir = await mkdtemp(path.join(tmpdir(), prefix))
  tempDirs.push(dir)
  return dir
}

afterEach(async () => {
  globalThis.fetch = realFetch
  while (tempDirs.length) {
    const dir = tempDirs.pop()!
    await rm(dir, { recursive: true, force: true })
  }
})

describe('createLocalRuntime scan_crux history persistence', () => {
  it('awaits zero-config proxy CrUX persistence on scan:complete so query.sql reads scan_crux', async () => {
    const outputPath = await makeTempDir('unlighthouse-crux-history-')
    const fetchSpy = vi.fn(async (input: string | URL | Request) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      if (url.includes('/api/example.com/crux/history')) {
        return new Response(JSON.stringify({
          dates: [1796083200000, 1796688000000],
          lcp: [
            { value: 1900, time: 1796083200000 },
            { value: 2100, time: 1796688000000 },
          ],
          cls: [
            { value: 0.02, time: 1796083200000 },
            { value: 0.04, time: 1796688000000 },
          ],
          inp: [
            { value: 110, time: 1796083200000 },
            { value: 130, time: 1796688000000 },
          ],
        }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        })
      }
      return new Response('<html><head><title>Example</title></head><body><h1>Hi</h1></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    })
    globalThis.fetch = fetchSpy as never

    const runtime = await createLocalRuntime({
      config: {
        site: 'https://example.com',
        auditor: { name: 'mock' },
        urls: ['https://example.com/'],
        scanner: { sitemap: false, robotsTxt: false, crawler: false },
      },
      output: { path: outputPath, mode: 'reset' },
      logger: createLogger({ level: 0 }),
      env: {},
    })

    try {
      const session = await runtime.core.run()
      await session.done

      const handlers = createHandlers()
      const sqlResult = await handlers['query.sql'].run({
        sql: 'SELECT scan_id, hostname, form_factor, series_json FROM scan_crux',
      }, runtime.handlerCtx)

      expect(sqlResult.rows).toHaveLength(1)
      expect(sqlResult.rows[0]).toMatchObject({
        scan_id: session.scanId,
        hostname: 'example.com',
        form_factor: 'PHONE',
      })
      const series = JSON.parse(String(sqlResult.rows[0]?.series_json)) as { lcp: Array<{ value: number }> }
      expect(series.lcp.at(-1)?.value).toBe(2100)
    }
    finally {
      await runtime.handlerCtx.auditor.close?.()
      const db = runtime.storage.db as { close?: () => Promise<void> | void } | undefined
      await db?.close?.()
    }
  })
})
