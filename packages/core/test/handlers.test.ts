// Unit tests for the handler set: each handler runs against a fixture ctx
// (memory storage + mock auditor + stub core). We verify output shape via
// the command's Zod `output.safeParse` rather than strict equality.

import type { CrawlSession, UnlighthouseCore, UnlighthouseCoreRunOptions } from '@unlighthouse/contracts'
import type { CommandInput, CommandName, CommandRegistry } from '@unlighthouse/contracts/commands'
import type { UnlighthouseConfig } from '@unlighthouse/contracts/config'
import type { Pack } from '@unlighthouse/contracts/packs'
import type { Scan, ScanId, ScanRoute } from '@unlighthouse/contracts/types/atoms'
import type { HandlerCtx } from '@unlighthouse/core/api/handlers'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { gzipSync } from 'node:zlib'
import { commands } from '@unlighthouse/contracts/commands'
import { UnlighthouseError } from '@unlighthouse/contracts/errors'
import { createDashboardApi } from '@unlighthouse/core/api/dashboard'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { createMockAuditor } from '@unlighthouse/core/auditors/mock'
import { builtInPacks, createPackRegistry, extractTopIssuesFromReports } from '@unlighthouse/core/packs'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { unstorageBlobs } from '@unlighthouse/core/storage/unstorage-blobs'
import { createApp, toWebHandler } from 'h3'
import fsDriver from 'unstorage/drivers/fs'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { z } from 'zod'
import { testConfig, testScanId, testUrl } from '../../../test/helpers/contracts'

// ── fixtures ────────────────────────────────────────────────────────────────

const SCAN_ID = testScanId('scan-fixture-0001')
const OTHER_SCAN_ID = testScanId('scan-fixture-0002')
const NEW_SCAN_ID = testScanId('newscan')
const CLONED_SCAN_ID = testScanId('cloned')
const MISSING_SCAN_ID = testScanId('missing')
const FIXTURE_URL = testUrl('https://example.com/')

function makeScan(id: ScanId = SCAN_ID): Scan {
  return {
    scanId: id,
    siteId: 'https://example.com',
    site: testUrl('https://example.com'),
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt: '2025-01-01T00:00:00.000Z',
    completedAt: '2025-01-01T00:05:00.000Z',
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 1,
      completed: 1,
      failed: 0,
      scoreAverage: 0.9,
      scoresByCategory: { performance: 0.9 },
      durationMs: 1234,
    },
  }
}

function makeRoute(): ScanRoute {
  return {
    url: FIXTURE_URL,
    path: '/',
    routeName: null,
    scorePerformance: 0.9,
    scoreAccessibility: 0.8,
    scoreSeo: 1,
    scoreBestPractices: 0.95,
    lcp: 1200,
    cls: 0.01,
    inp: null,
    fcp: 1000,
    ttfb: null,
    tbt: 100,
    si: 1500,
    lighthouseVersion: '11.0.0',
    capturedAt: '2025-01-01T00:01:00.000Z',
    scanId: SCAN_ID,
    device: 'mobile',
    lhrBlobKey: `scans/${SCAN_ID}/lhr/abc.json.gz`,
  }
}

function makeCore(overrides: Partial<UnlighthouseCore> = {}): UnlighthouseCore {
  return {
    run: () => { throw new Error('core.run not exercised in this test') },
    session: () => null,
    hooks: undefined,
    ...overrides,
  }
}

function makeStubCore(): UnlighthouseCore {
  // The handlers we exercise here never call `core.run()`; if any does, throw.
  return makeCore()
}

function makeConfig(): UnlighthouseConfig {
  return testConfig({
    site: 'https://example.com',
    scanner: {
      device: 'mobile',
      throttle: true,
      samples: 1,
      maxRoutes: 200,
    },
    auditor: { name: 'mock' },
  })
}

async function seed(ctx: HandlerCtx): Promise<void> {
  await ctx.storage.scans.create(makeScan())
  await ctx.storage.routes.putBatch(SCAN_ID, 'mobile', [
    makeRoute(),
  ])
}

function makeCtx(): HandlerCtx {
  return {
    core: makeStubCore(),
    auditor: createMockAuditor(),
    storage: memoryStorage(),
    config: makeConfig(),
    version: '0.0.0-test',
    auditors: {
      list: () => [
        { name: 'mock', ok: true },
      ],
      test: async (name: string) => ({ name, ok: true }),
    },
  }
}

// Stub session for handlers that need an in-flight session.
function stubSession(overrides: Partial<CrawlSession> = {}): CrawlSession {
  return {
    scanId: SCAN_ID,
    events: (async function* () {})(),
    replay: () => [],
    capabilities: { pausable: true },
    pause: async () => {},
    resume: async () => {},
    cancel: async () => {},
    state: () => 'scanning',
    stats: () => ({
      discovered: 1,
      scanned: 1,
      failed: 0,
      total: 1,
    }),
    done: Promise.resolve({ scanId: SCAN_ID, summary: makeScan().summary! }),
    ...overrides,
  } as CrawlSession
}

// ── per-handler smoke inputs ────────────────────────────────────────────────
// Map name → { input, preseed?, expectSession? }. `preseed=false` means run
// against an empty store so we can assert the SCAN_NOT_FOUND throw separately.

interface Case {
  input: CommandInput<CommandRegistry[CommandName]>
  /** When true (default), seed storage with the fixture scan + route. */
  preseed?: boolean
  /** When set, override ctx.core.session() to return this stub. */
  session?: CrawlSession
  /** Skip the smoke test for this command (handled elsewhere). */
  smokeSkip?: boolean
}

const cases: Partial<Record<CommandName, Case>> = {
  'scan.start': {
    input: { site: FIXTURE_URL },
    preseed: false,
    smokeSkip: true,
  },
  'scan.status': {
    input: { scanId: SCAN_ID },
  },
  'scan.cancel': {
    input: { scanId: SCAN_ID, reason: 'test' },
    session: stubSession(),
  },
  'scan.pause': {
    input: { scanId: SCAN_ID },
    session: stubSession(),
  },
  'scan.preview': {
    input: { site: FIXTURE_URL, mode: 'site' },
    smokeSkip: true,
  },
  'scan.resume': {
    input: { scanId: SCAN_ID },
    session: stubSession(),
  },
  'scan.delete': {
    input: { scanId: SCAN_ID },
  },
  'scan.results': {
    input: { scanId: SCAN_ID, page: 1, pageSize: 50 },
  },
  'scan.summary': {
    input: { scanId: SCAN_ID },
  },
  'scan.meta': {
    input: { scanId: SCAN_ID },
  },
  'scan.current': { input: {} },
  'scan.rescanAll': {
    input: { scanId: SCAN_ID },
    smokeSkip: true,
  },
  'route.rescan': {
    input: { scanId: SCAN_ID, url: FIXTURE_URL },
  },
  'history.list': {
    input: { page: 1, pageSize: 50 },
  },
  'history.rescan': {
    input: { scanId: SCAN_ID },
    smokeSkip: true,
  },
  'compare.run': {
    input: { baseScanId: SCAN_ID, currentScanId: SCAN_ID },
  },
  'compare.markdown': {
    input: { baseScanId: SCAN_ID, currentScanId: SCAN_ID },
  },
  'compare.findPrevious': {
    input: { site: 'https://example.com', device: 'mobile' },
  },
  'assert.evaluate': {
    input: {
      scanId: SCAN_ID,
      assertions: [
        { type: 'minScore', category: 'performance', value: 0.5 },
      ],
    },
  },
  'pack.issueCounts': {
    input: {
      scans: [
        { scanId: SCAN_ID },
      ],
    },
  },
  'pack.summaries': {
    input: { scanId: SCAN_ID },
  },
  'query.routes': {
    input: { scanId: SCAN_ID, page: 1, pageSize: 50 },
  },
  'events.subscribe': { input: {}, smokeSkip: true },
  'events.tail': {
    input: { scanId: SCAN_ID },
    smokeSkip: true,
  },
  'manifest': { input: {} },
  'health': { input: {} },
  'auditors.list': { input: {} },
}

describe('handlers — smoke', () => {
  const handlers = createHandlers()

  // Streaming + run-spawning commands are covered by dedicated tests in
  // core.test.ts / e2e-scan.test.ts / e2e-http.test.ts; no smoke variant.
  const smokeCases = Object.entries(cases).filter(([, c]) => !c.smokeSkip) as Array<[CommandName, Case]>
  describe.each(smokeCases)('%s', (name, c) => {
    it('returns output matching the command output schema', async () => {
      const ctx = makeCtx()
      if (c.preseed !== false)
        await seed(ctx)
      if (c.session !== undefined) {
        ctx.core = makeCore({
          session: () => c.session,
          run: () => { throw new Error('not exercised') },
        })
      }
      const cmd = commands[name]
      const handler = handlers[name]
      const result = await handler.run(c.input as CommandInput<CommandRegistry[typeof name]>, ctx)
      const parsed = cmd.output.safeParse(result)
      if (!parsed.success) {
        // surface the failure for debugging
        throw new Error(`${name} output failed schema:\n${JSON.stringify(parsed.error.issues, null, 2)}\n\nOutput: ${JSON.stringify(result, null, 2)}`)
      }
      expect(parsed.success).toBe(true)
    })
  })
})

describe('handlers — live scan capabilities', () => {
  it('exposes whether the active crawler can pause', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    ctx.core = makeCore({
      session: () => stubSession({
        capabilities: { pausable: false },
      }),
    })

    const result = await createHandlers()['scan.status'].run({ scanId: SCAN_ID }, ctx)
    expect(result.pausable).toBe(false)
  })

  it('reports cancellation immediately after accepting the request', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    ctx.core = makeCore({
      session: () => stubSession({
        cancel: async () => {},
        state: () => 'scanning',
      }),
    })

    const result = await createHandlers()['scan.cancel'].run({ scanId: SCAN_ID, reason: 'user' }, ctx)
    expect(result.status).toBe('cancelled')
  })

  it('keeps persisted active status in scan metadata even when a partial summary exists', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.update(SCAN_ID, { status: 'scanning' })

    const result = await createHandlers()['scan.meta'].run({ scanId: SCAN_ID }, ctx)
    expect(result.status).toBe('scanning')
    expect(result.summary).not.toBeNull()
  })
})

describe('handlers — terminal history summary', () => {
  it('projects actual audited rows and scores while retaining the discovered total', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.update(SCAN_ID, {
      status: 'cancelled',
      summary: {
        routes: 214,
        completed: 13,
        failed: 0,
        scoreAverage: null,
        scoresByCategory: {},
        durationMs: 60_000,
        devices: ['mobile'],
      },
    })

    const result = await createHandlers()['history.list'].run({ page: 1, pageSize: 50 }, ctx)
    expect(result.items[0]).toMatchObject({
      status: 'cancelled',
      summary: {
        routes: 214,
        completed: 1,
        scoresByCategory: {
          'performance': 0.9,
          'accessibility': 0.8,
          'seo': 1,
          'best-practices': 0.95,
        },
      },
    })
    expect(result.items[0]?.summary?.scoreAverage).toBeCloseTo(0.9125)
  })

  it('projects actual audited rows for completed scans with stale completion counters', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.update(SCAN_ID, {
      summary: {
        routes: 44,
        completed: 20,
        failed: 0,
        scoreAverage: null,
        scoresByCategory: {},
        durationMs: 60_000,
        devices: ['mobile'],
      },
    })

    const result = await createHandlers()['history.list'].run({ page: 1, pageSize: 50 }, ctx)
    expect(result.items[0]).toMatchObject({
      status: 'complete',
      summary: {
        routes: 44,
        completed: 1,
        scoresByCategory: { performance: 0.9 },
      },
    })
  })
})

describe('handlers — SCAN_NOT_FOUND', () => {
  const handlers = createHandlers()

  // Commands that should throw SCAN_NOT_FOUND when invoked against an empty
  // store with an unknown scanId.
  const notFoundCmds: Array<{ name: CommandName, input: unknown }> = [
    {
      name: 'scan.status',
      input: { scanId: MISSING_SCAN_ID },
    },
    {
      name: 'scan.delete',
      input: { scanId: MISSING_SCAN_ID },
    },
    {
      name: 'scan.results',
      input: { scanId: MISSING_SCAN_ID, page: 1, pageSize: 50 },
    },
    {
      name: 'scan.meta',
      input: { scanId: MISSING_SCAN_ID },
    },
    {
      name: 'scan.rescanAll',
      input: { scanId: MISSING_SCAN_ID },
    },
    {
      name: 'route.rescan',
      input: { scanId: MISSING_SCAN_ID, url: FIXTURE_URL },
    },
    {
      name: 'history.rescan',
      input: { scanId: MISSING_SCAN_ID },
    },
    {
      name: 'pack.summaries',
      input: { scanId: MISSING_SCAN_ID },
    },
    {
      name: 'compare.run',
      input: { baseScanId: MISSING_SCAN_ID, currentScanId: MISSING_SCAN_ID },
    },
    {
      name: 'assert.evaluate',
      input: {
        scanId: MISSING_SCAN_ID,
        assertions: [
          { type: 'minScore', category: 'performance', value: 0.5 },
        ],
      },
    },
  ]

  it.each(notFoundCmds)('$name throws SCAN_NOT_FOUND', async ({ name, input }) => {
    const ctx = makeCtx() // empty store
    const handler = createHandlers()[name]
    void handlers // satisfy linter
    await expect(handler.run(input as CommandInput<CommandRegistry[typeof name]>, ctx)).rejects.toMatchObject({
      code: 'SCAN_NOT_FOUND',
    })
    // Also assert it's an UnlighthouseError instance.
    await handler.run(input as CommandInput<CommandRegistry[typeof name]>, ctx).catch((err: unknown) => {
      expect(err).toBeInstanceOf(UnlighthouseError)
    })
  })
})

describe('handlers — streaming', () => {
  const handlers = createHandlers()

  it('events.subscribe returns an AsyncIterable that closes cleanly with no session', async () => {
    const ctx = makeCtx()
    const result = handlers['events.subscribe'].run({}, ctx) as AsyncIterable<unknown>
    expect(typeof result[Symbol.asyncIterator]).toBe('function')
    const collected: unknown[] = []
    for await (const item of result)
      collected.push(item)
    expect(collected).toEqual([])
  })

  it('events.tail with no persisted blob iterates empty cleanly', async () => {
    const ctx = makeCtx()
    const result = handlers['events.tail'].run({ scanId: SCAN_ID }, ctx) as AsyncIterable<unknown>
    expect(typeof result[Symbol.asyncIterator]).toBe('function')
    const collected: unknown[] = []
    for await (const item of result)
      collected.push(item)
    expect(collected).toEqual([])
  })

  it('events.tail yields persisted events from a gzipped blob', async () => {
    const ctx = makeCtx()
    const lines = [
      JSON.stringify({
        event: 'scan:started',
        payload: { scanId: SCAN_ID },
        timestamp: '2025-01-01T00:00:01.000Z',
      }),
      JSON.stringify({
        event: 'scan:complete',
        payload: { scanId: SCAN_ID, summary: makeScan().summary },
        timestamp: '2025-01-01T00:05:00.000Z',
      }),
    ].join('\n')
    const gz = gzipSync(Buffer.from(lines, 'utf-8'))
    await ctx.storage.blobs.put(`scans/${SCAN_ID}/events.jsonl.gz`, new Uint8Array(gz))
    const iter = handlers['events.tail'].run({ scanId: SCAN_ID }, ctx) as AsyncIterable<{ event: string, timestamp: string }>
    const out: Array<{ event: string, timestamp: string }> = []
    for await (const item of iter)
      out.push(item)
    expect(out.length).toBe(2)
    expect(out[0].event).toBe('scan:started')
    expect(out.map(event => event.timestamp)).toEqual([
      '2025-01-01T00:00:01.000Z',
      '2025-01-01T00:05:00.000Z',
    ])
  })

  it('events.tail replays buffered session events before streaming live events when blob is absent', async () => {
    const ctx = makeCtx()
    const buffered = [
      {
        event: 'scan:created' as const,
        payload: { scanId: SCAN_ID, site: FIXTURE_URL, startedAt: '2025-01-01T00:00:00.000Z' },
        timestamp: '2025-01-01T00:00:00.000Z',
      },
      {
        event: 'scan:started' as const,
        payload: { scanId: SCAN_ID },
        timestamp: '2025-01-01T00:00:01.000Z',
      },
    ]
    const liveEvent = {
      event: 'scan:complete' as const,
      payload: { scanId: SCAN_ID, summary: makeScan().summary! },
      timestamp: '2025-01-01T00:00:02.000Z',
    }
    let replayArg = 0
    ctx.core = makeCore({
      session: () => stubSession({
        replay: (n: number) => {
          replayArg = n
          return buffered
        },
        events: (async function* () {
          yield liveEvent
        })(),
      }),
    })

    const iter = handlers['events.tail'].run({ scanId: SCAN_ID, follow: true }, ctx) as AsyncIterable<{ event: string }>
    const out: string[] = []
    for await (const item of iter)
      out.push(item.event)

    expect(replayArg).toBe(10_000)
    expect(out).toEqual(['scan:created', 'scan:started', 'scan:complete'])
  })
})

describe('handlers — scan.start / scan.rescanAll / history.rescan', () => {
  it('scan.delete rejects the active scan without removing its history', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    ctx.core = makeCore({
      session: () => stubSession(),
    })

    await expect(handlers['scan.delete'].run({ scanId: SCAN_ID }, ctx))
      .rejects
      .toMatchObject({ code: 'ACTIVE_SCAN_CONFLICT' })
    expect(await ctx.storage.scans.get(SCAN_ID)).not.toBeNull()
  })

  it('scan.delete deletes all blobs under scans/<scanId>/ while keeping other scans intact', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.create(makeScan(OTHER_SCAN_ID))

    const deletedKey1 = `scans/${SCAN_ID}/lhr/abc.json.gz`
    const deletedKey2 = `scans/${SCAN_ID}/reports/abc.json`
    const siblingPrefixKey = `scans/${SCAN_ID}-extra/lhr/def.json.gz`
    const otherScanKey = `scans/${OTHER_SCAN_ID}/lhr/ghi.json.gz`

    await ctx.storage.blobs.put(deletedKey1, new Uint8Array([1]))
    await ctx.storage.blobs.put(deletedKey2, new Uint8Array([2]))
    await ctx.storage.blobs.put(siblingPrefixKey, new Uint8Array([3]))
    await ctx.storage.blobs.put(otherScanKey, new Uint8Array([4]))

    const res = await handlers['scan.delete'].run({ scanId: SCAN_ID }, ctx)
    expect(res).toEqual({ scanId: SCAN_ID, deleted: true })
    expect(await ctx.storage.scans.get(SCAN_ID)).toBeNull()
    expect(await ctx.storage.blobs.has(deletedKey1)).toBe(false)
    expect(await ctx.storage.blobs.has(deletedKey2)).toBe(false)
    expect(await ctx.storage.blobs.list(`scans/${SCAN_ID}/`)).toEqual([])
    expect(await ctx.storage.blobs.has(siblingPrefixKey)).toBe(true)
    expect(await ctx.storage.blobs.has(otherScanKey)).toBe(true)
  })

  it('scan.start throws ACTIVE_SCAN_CONFLICT when a session is in flight', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    ctx.core = makeCore({
      session: () => stubSession(),
    })
    await expect(handlers['scan.start'].run({ site: FIXTURE_URL }, ctx))
      .rejects
      .toMatchObject({ code: 'ACTIVE_SCAN_CONFLICT' })
  })

  it('scan.start calls core.run() and returns a shape matching the output schema', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    let runCalled = 0
    ctx.core = makeCore({
      session: () => null,
      run: () => {
        runCalled++
        return stubSession({ scanId: NEW_SCAN_ID })
      },
    })
    const result = await handlers['scan.start'].run({ site: FIXTURE_URL }, ctx)
    expect(runCalled).toBe(1)
    const parsed = commands['scan.start'].output.safeParse(result)
    expect(parsed.success).toBe(true)
    expect(commands['scan.start'].output.parse(result).scanId).toBe('newscan')
  })

  it('scan.start threads input (site/device/categories/sampleSize/maxRoutes/auditor/ciBuild) into core.run(overrides)', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    let receivedOpts: UnlighthouseCoreRunOptions | undefined
    ctx.core = makeCore({
      session: () => null,
      run: (opts?: UnlighthouseCoreRunOptions) => {
        receivedOpts = opts
        return stubSession({ scanId: NEW_SCAN_ID })
      },
    })
    await handlers['scan.start'].run({
      site: FIXTURE_URL,
      device: 'desktop',
      sampleSize: 3,
      maxRoutes: 100,
      categories: ['performance', 'seo'],
      auditor: 'psi',
      ciBuild: { branch: 'main', hash: 'abc123', message: 'release' },
    }, ctx)
    expect(receivedOpts?.overrides).toEqual({
      site: FIXTURE_URL,
      device: 'desktop',
      sampleSize: 3,
      maxRoutes: 100,
      categories: ['performance', 'seo'],
      auditor: 'psi',
      ciBuild: { branch: 'main', hash: 'abc123', message: 'release' },
    })
  })

  it('scan.rescanAll throws ACTIVE_SCAN_CONFLICT when a session is in flight', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    ctx.core = makeCore({
      session: () => stubSession(),
    })
    await expect(handlers['scan.rescanAll'].run({ scanId: SCAN_ID }, ctx))
      .rejects
      .toMatchObject({ code: 'ACTIVE_SCAN_CONFLICT' })
  })

  it('scan.rescanAll preserves its source and reuses mode + device matrix', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.update(SCAN_ID, {
      mode: 'page',
      summary: {
        ...makeScan().summary!,
        devices: ['mobile', 'desktop'],
      },
    })
    let runCalled = 0
    let receivedOpts: UnlighthouseCoreRunOptions | undefined
    ctx.core = makeCore({
      session: () => null,
      run: (opts) => {
        runCalled++
        receivedOpts = opts
        return stubSession({ scanId: NEW_SCAN_ID })
      },
    })
    const result = await handlers['scan.rescanAll'].run({ scanId: SCAN_ID }, ctx)
    expect(runCalled).toBe(1)
    expect(receivedOpts?.overrides).toMatchObject({
      site: makeScan().site,
      mode: 'page',
      device: ['mobile', 'desktop'],
    })
    const parsed = commands['scan.rescanAll'].output.safeParse(result)
    expect(parsed.success).toBe(true)
    const remaining = await ctx.storage.routes.listForScan(SCAN_ID, { page: 1, pageSize: 10 })
    expect(remaining.items.length).toBe(1)
  })

  it('history.rescan calls core.run() and returns sourceScanId', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.update(SCAN_ID, {
      mode: 'page',
      summary: {
        ...makeScan().summary!,
        devices: ['mobile', 'desktop'],
      },
    })
    let runCalled = 0
    let receivedOpts: UnlighthouseCoreRunOptions | undefined
    ctx.core = makeCore({
      session: () => null,
      run: (opts) => {
        runCalled++
        receivedOpts = opts
        return stubSession({ scanId: CLONED_SCAN_ID })
      },
    })
    const result = await handlers['history.rescan'].run({ scanId: SCAN_ID }, ctx)
    expect(runCalled).toBe(1)
    expect(receivedOpts?.overrides).toMatchObject({
      site: makeScan().site,
      mode: 'page',
      device: ['mobile', 'desktop'],
    })
    expect(commands['history.rescan'].output.parse(result).sourceScanId).toBe(SCAN_ID)
    const parsed = commands['history.rescan'].output.safeParse(result)
    expect(parsed.success).toBe(true)
  })
})

describe('handlers — scan.import recovery', () => {
  it('removes the scan and partial rows when a later import write fails', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    const putBatch = ctx.storage.routes.putBatch.bind(ctx.storage.routes)
    ctx.storage.routes.putBatch = async (scanId, device, rows) => {
      await putBatch(scanId, device, rows.slice(0, 1))
      throw new Error('simulated route batch failure')
    }
    const importedScan = makeScan(NEW_SCAN_ID)
    const { scanId: _scanId, lhrBlobKey: _lhrBlobKey, reportBlobKey: _reportBlobKey, screenshotBlobKey: _screenshotBlobKey, ...route } = makeRoute()

    await expect(handlers['scan.import'].run({
      scan: importedScan,
      routes: [
        { ...route, device: 'mobile' },
      ],
    }, ctx)).rejects.toThrow('simulated route batch failure')

    expect(await ctx.storage.scans.get(NEW_SCAN_ID)).toBeNull()
    expect((await ctx.storage.routes.listForScan(NEW_SCAN_ID)).items).toEqual([])
    expect(await ctx.storage.packRuns.listForScan(NEW_SCAN_ID)).toEqual([])
  })

  it('rejects imported packRuns whose scanId does not match the imported scan', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await ctx.storage.scans.create(makeScan(OTHER_SCAN_ID))
    await ctx.storage.packRuns.put({
      scanId: OTHER_SCAN_ID,
      packName: 'overview',
      packVersion: '1.0.0',
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: { original: true },
      reportBlobKey: null,
    })

    await expect(handlers['scan.import'].run({
      scan: makeScan(NEW_SCAN_ID),
      routes: [],
      packRuns: [
        {
          scanId: OTHER_SCAN_ID,
          packName: 'overview',
          packVersion: '1.0.0',
          startedAt: '2025-01-01T00:02:00.000Z',
          completedAt: '2025-01-01T00:02:01.000Z',
          report: { overwritten: true },
          reportBlobKey: null,
        },
      ],
    }, ctx)).rejects.toMatchObject({ code: 'INPUT_INVALID' })

    expect(await ctx.storage.scans.get(NEW_SCAN_ID)).toBeNull()
    const intact = await ctx.storage.packRuns.get(OTHER_SCAN_ID, 'overview', '1.0.0')
    expect(intact?.report).toEqual({ original: true })
  })

  it('rejects imported packRuns that reference external reportBlobKey', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()

    await expect(handlers['scan.import'].run({
      scan: makeScan(NEW_SCAN_ID),
      routes: [],
      packRuns: [
        {
          scanId: NEW_SCAN_ID,
          packName: 'overview',
          packVersion: '1.0.0',
          startedAt: '2025-01-01T00:02:00.000Z',
          completedAt: '2025-01-01T00:02:01.000Z',
          report: null,
          reportBlobKey: `scans/${OTHER_SCAN_ID}/packs/overview-1.0.0.json`,
        },
      ],
    }, ctx)).rejects.toMatchObject({ code: 'INPUT_INVALID' })

    expect(await ctx.storage.scans.get(NEW_SCAN_ID)).toBeNull()
    expect(await ctx.storage.packRuns.listForScan(NEW_SCAN_ID)).toEqual([])
  })
})

describe('handlers — pack blob-key ownership', () => {
  it('refuses to read or delete packRun blobs outside scans/<scanId>/', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    const foreignKey = `scans/${OTHER_SCAN_ID}/packs/overview-1.0.0.json`
    const traversalKey = `scans/${SCAN_ID}/../${OTHER_SCAN_ID}/packs/overview-1.0.0.json`
    const foreignPayload = new TextEncoder().encode(JSON.stringify({ secret: true }))
    await ctx.storage.blobs.put(foreignKey, foreignPayload)
    await ctx.storage.blobs.put(traversalKey, foreignPayload)

    const getSpy = vi.spyOn(ctx.storage.blobs, 'get')
    const deleteSpy = vi.spyOn(ctx.storage.blobs, 'delete')

    const packVersion = builtInPacks.overview!.version
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'overview',
      packVersion,
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: null,
      reportBlobKey: foreignKey,
    })

    // pack.summaries must not read blobs outside scans/${SCAN_ID}/
    await handlers['pack.summaries'].run({ scanId: SCAN_ID }, ctx)
    expect(getSpy).not.toHaveBeenCalledWith(foreignKey)

    // pack.run must not read the foreign blob on lookup AND must not delete it when replacing with inline report
    const runResult = await handlers['pack.run'].run({ scanId: SCAN_ID, pack: 'overview' }, ctx)
    expect(runResult.cache).toBe('miss')
    expect(getSpy).not.toHaveBeenCalledWith(foreignKey)
    expect(deleteSpy).not.toHaveBeenCalledWith(foreignKey)
    expect(await ctx.storage.blobs.get(foreignKey)).not.toBeNull()

    // Traversal keys must also be rejected without calling blobs.get / blobs.delete
    getSpy.mockClear()
    deleteSpy.mockClear()
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'overview',
      packVersion,
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: null,
      reportBlobKey: traversalKey,
    })
    const traversalRun = await handlers['pack.run'].run({ scanId: SCAN_ID, pack: 'overview' }, ctx)
    expect(traversalRun.cache).toBe('miss')
    expect(getSpy).not.toHaveBeenCalledWith(traversalKey)
    expect(deleteSpy).not.toHaveBeenCalledWith(traversalKey)
    expect(await ctx.storage.blobs.get(traversalKey)).not.toBeNull()
  })
})

describe('handlers — scan.preview credential scoping', () => {
  afterEach(() => {
    vi.unstubAllGlobals()
  })

  it('strips auth, cookies, and extraHeaders for cross-origin or unconfigured targets while keeping them same-origin', async () => {
    const handlers = createHandlers()
    const capturedHeaders = new Map<string, Headers>()
    vi.stubGlobal('fetch', vi.fn(async (input: string | URL | Request, init?: RequestInit) => {
      const url = typeof input === 'string'
        ? input
        : input instanceof URL
          ? input.toString()
          : input.url
      capturedHeaders.set(url, new Headers(init?.headers))
      if (url.endsWith('/robots.txt')) {
        return new Response('User-agent: *\nAllow: /\n', {
          status: 200,
          headers: { 'content-type': 'text/plain' },
        })
      }
      if (url.endsWith('/sitemap.xml'))
        return new Response('Not found', { status: 404 })
      return new Response('<html><body><a href="/about">About</a></body></html>', {
        status: 200,
        headers: { 'content-type': 'text/html' },
      })
    }))

    const ctx = makeCtx()
    ctx.config = testConfig({
      site: 'https://example.com',
      auth: { username: 'alice', password: 'secret' },
      cookies: [
        { name: 'sid', value: 'top-secret' },
      ],
      extraHeaders: { 'x-api-key': 'super-secret' },
    })

    // Cross-origin target: credentials must NOT be sent
    await handlers['scan.preview'].run({
      site: testUrl('https://third-party.test/'),
      mode: 'site',
    }, ctx)
    for (const [url, headers] of capturedHeaders) {
      expect(url.startsWith('https://third-party.test')).toBe(true)
      expect(headers.get('authorization')).toBeNull()
      expect(headers.get('cookie')).toBeNull()
      expect(headers.get('x-api-key')).toBeNull()
    }

    // Missing configured site: credentials must NOT be sent
    capturedHeaders.clear()
    const unconfiguredCtx = makeCtx()
    unconfiguredCtx.config = testConfig({
      site: '',
      auth: { username: 'alice', password: 'secret' },
      cookies: [
        { name: 'sid', value: 'top-secret' },
      ],
      extraHeaders: { 'x-api-key': 'super-secret' },
    })
    await handlers['scan.preview'].run({
      site: testUrl('https://example.com/'),
      mode: 'site',
    }, unconfiguredCtx)
    expect(capturedHeaders.size).toBeGreaterThan(0)
    for (const headers of capturedHeaders.values()) {
      expect(headers.get('authorization')).toBeNull()
      expect(headers.get('cookie')).toBeNull()
      expect(headers.get('x-api-key')).toBeNull()
    }

    // Same-origin target: credentials MUST be preserved
    capturedHeaders.clear()
    await handlers['scan.preview'].run({
      site: testUrl('https://example.com/docs'),
      mode: 'site',
    }, ctx)
    const sameOriginHeaders = capturedHeaders.get('https://example.com/docs')
    expect(sameOriginHeaders?.get('authorization')).toMatch(/^Basic /)
    expect(sameOriginHeaders?.get('cookie')).toBe('sid=top-secret')
    expect(sameOriginHeaders?.get('x-api-key')).toBe('super-secret')
  })
})

describe('handlers — health root and site', () => {
  it('exposes configured root and site when present and omits them when unset', async () => {
    const handlers = createHandlers()
    const localCtx = makeCtx()
    localCtx.config = testConfig({
      root: '/workspace/my-app',
      site: 'https://example.com',
    })
    const localHealth = await handlers.health.run({}, localCtx)
    expect(localHealth.root).toBe('/workspace/my-app')
    expect(localHealth.site).toBe('https://example.com')

    const remoteCtx = makeCtx()
    remoteCtx.config = testConfig({ site: '' })
    const remoteHealth = await handlers.health.run({}, remoteCtx)
    expect(remoteHealth.root).toBeUndefined()
    expect(remoteHealth.site).toBeUndefined()
  })
})

describe('handlers — route.rescan packRuns invalidation', () => {
  it('deletes cached packRuns for the rescanned scanId while preserving other scans', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.create(makeScan(OTHER_SCAN_ID))
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'overview',
      packVersion: '1.0.0',
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: { scanId: SCAN_ID },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'cwv@mobile',
      packVersion: '2.0.0',
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: { scanId: SCAN_ID },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: OTHER_SCAN_ID,
      packName: 'overview',
      packVersion: '1.0.0',
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: { scanId: OTHER_SCAN_ID },
      reportBlobKey: null,
    })

    await handlers['route.rescan'].run({ scanId: SCAN_ID, url: FIXTURE_URL }, ctx)

    expect(await ctx.storage.packRuns.listForScan(SCAN_ID)).toEqual([])
    expect(await ctx.storage.packRuns.listForScan(OTHER_SCAN_ID)).toHaveLength(1)
  })

  it('keeps cached packRuns when route.rescan fails', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    ctx.auditor = {
      capabilities: createMockAuditor().capabilities,
      audit: async () => { throw new Error('audit failed') },
    }
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'overview',
      packVersion: '1.0.0',
      startedAt: '2025-01-01T00:02:00.000Z',
      completedAt: '2025-01-01T00:02:01.000Z',
      report: { scanId: SCAN_ID },
      reportBlobKey: null,
    })

    await expect(handlers['route.rescan'].run({ scanId: SCAN_ID, url: FIXTURE_URL }, ctx)).rejects.toThrow('audit failed')
    expect(await ctx.storage.packRuns.listForScan(SCAN_ID)).toHaveLength(1)
  })
})

describe('dashboard screenshot serving and route.get fallback', () => {
  it('serves derived .webp screenshots via fsDriver + unstorageBlobs when screenshotBlobKey is null', async () => {
    const base = await mkdtemp(join(tmpdir(), 'unlighthouse-shot-fs-'))
    try {
      const ctx = makeCtx()
      const blobs = unstorageBlobs({
        driver: fsDriver({ base }),
        ttlEnabled: false,
      })
      ctx.storage = { ...ctx.storage, blobs }
      await ctx.storage.scans.create(makeScan())
      const lhrBlobKey = `scans/${SCAN_ID}/lhr/deadbeef-mobile.json.gz`
      const derivedShotKey = `scans/${SCAN_ID}/screenshots/deadbeef-mobile.webp`
      await ctx.storage.routes.putBatch(SCAN_ID, 'mobile', [
        {
          ...makeRoute(),
          lhrBlobKey,
          screenshotBlobKey: null,
        },
      ])
      const webpBytes = new Uint8Array([
        82,
        73,
        70,
        70,
        12,
        0,
        0,
        0,
        87,
        69,
        66,
        80,
      ])
      await mkdir(join(base, `scans/${SCAN_ID}/screenshots`), { recursive: true })
      await writeFile(join(base, derivedShotKey), webpBytes)

      const app = createApp()
      app.use(createDashboardApi(ctx.storage).handler)
      const res = await toWebHandler(app)(new Request(`http://localhost/screenshot/${SCAN_ID}/%2F?device=mobile`))
      expect(res.status).toBe(200)
      expect(res.headers.get('content-type')).toBe('image/webp')
      expect(new Uint8Array(await res.arrayBuffer())).toEqual(webpBytes)

      const routeDetail = await createHandlers()['route.get'].run({ scanId: SCAN_ID, url: FIXTURE_URL, device: 'mobile' }, ctx)
      expect(routeDetail.screenshotUrl).toBe(`dashboard/screenshot/${SCAN_ID}/%2F`)
    }
    finally {
      await rm(base, { recursive: true, force: true })
    }
  })

  it('uses the embedded LHR data URL mime type on fallback and returns 404 when lhrBlobKey is empty', async () => {
    const ctx = makeCtx()
    await ctx.storage.scans.create(makeScan())
    const routeWithLhrShot = makeRoute()
    const webpPayload = Buffer.from('fake-webp-bytes').toString('base64')
    await ctx.storage.blobs.put(
      routeWithLhrShot.lhrBlobKey,
      new Uint8Array(gzipSync(JSON.stringify({
        lighthouseVersion: '13.4.0',
        requestedUrl: FIXTURE_URL,
        finalUrl: FIXTURE_URL,
        categories: {},
        audits: {},
        fullPageScreenshot: {
          screenshot: { data: `data:image/webp;base64,${webpPayload}` },
        },
      }))),
    )
    await ctx.storage.routes.putBatch(SCAN_ID, 'mobile', [
      { ...routeWithLhrShot, screenshotBlobKey: null },
      {
        ...routeWithLhrShot,
        url: testUrl('https://example.com/empty'),
        path: '/empty',
        lhrBlobKey: '',
        screenshotBlobKey: null,
      },
    ])

    const app = createApp()
    app.use(createDashboardApi(ctx.storage).handler)
    const handler = toWebHandler(app)

    const fallbackRes = await handler(new Request(`http://localhost/screenshot/${SCAN_ID}/%2F?device=mobile`))
    expect(fallbackRes.status).toBe(200)
    expect(fallbackRes.headers.get('content-type')).toBe('image/webp')
    expect(Buffer.from(await fallbackRes.arrayBuffer()).toString('utf8')).toBe('fake-webp-bytes')

    const missingRes = await handler(new Request(`http://localhost/screenshot/${SCAN_ID}/%2Fempty?device=mobile`))
    expect(missingRes.status).toBe(404)
  })
})

describe('handlers — pack.summaries', () => {
  const handlers = createHandlers()

  function makeCwvReport(source: 'lab' | 'unavailable', opts: { topFixes?: number, poor?: boolean } = {}) {
    return {
      scanId: SCAN_ID,
      routesAnalysed: 2,
      metrics: [
        {
          metric: 'lcp',
          coverage: {
            eligible: 2,
            analysed: source === 'unavailable'
              ? 0
              : 2,
            missing: source === 'unavailable'
              ? 2
              : 0,
          },
          source,
          sources: [
            source === 'unavailable'
              ? { _tag: 'unavailable', reason: 'Static riplh audit' }
              : { _tag: 'lab', auditor: 'local', capturedAt: '2025-01-01T00:00:00.000Z' },
          ],
          p75: opts.poor ? 4500 : 1200,
          verdict: opts.poor ? 'poor' : 'good',
          distribution: {
            good: opts.poor ? 1 : 2,
            needsImprovement: 0,
            poor: opts.poor ? 1 : 0,
            unknown: 0,
          },
          worstRoutes: [],
        },
      ],
      topFixes: Array.from({ length: opts.topFixes ?? 0 }, (_, idx) => ({
        insight: `insight-${idx}`,
        title: `Insight ${idx}`,
        maxImpactMs: 600,
        metric: 'lcp',
        routes: [FIXTURE_URL],
        routeCount: 1,
      })),
    }
  }

  function makeAgenticReport(opts: { applicable?: boolean, failing?: boolean } = {}) {
    return {
      scanId: SCAN_ID,
      routesAnalysed: 2,
      avgScore: opts.applicable
        ? (opts.failing ? 0.5 : 1)
        : null,
      passedChecks: opts.applicable
        ? (opts.failing ? 1 : 2)
        : 0,
      totalChecks: opts.applicable ? 2 : 0,
      findings: [
        {
          auditId: 'llms-txt',
          title: 'llms.txt',
          severity: opts.failing ? 'fail' : 'pass',
          routeCount: opts.applicable ? 2 : 0,
          passingRouteCount: opts.applicable
            ? (opts.failing ? 0 : 2)
            : 0,
          failingRoutes: opts.failing
            ? [FIXTURE_URL]
            : [],
        },
        {
          auditId: 'cumulative-layout-shift',
          title: 'CLS',
          severity: 'pass',
          routeCount: 2,
          passingRouteCount: 2,
          failingRoutes: [],
        },
      ],
      webmcp: {
        supported: opts.applicable ? true : null,
        hasRegisteredTools: false,
        formCoverage: null,
        schemaValid: null,
        routesWithTools: 0,
      },
      hasLlmsTxt: Boolean(opts.applicable && !opts.failing),
      llmsTxt: {
        status: opts.applicable
          ? (opts.failing ? 'invalid' : 'present')
          : 'unknown',
        validRoutes: opts.applicable && !opts.failing
          ? 2
          : 0,
        invalidRoutes: opts.applicable && opts.failing
          ? 2
          : 0,
        missingRoutes: 0,
        fetchFailedRoutes: 0,
      },
      stability: { routeCount: 2, passingCount: 2, maxCls: 0 },
      agentA11yTree: {
        routeCount: opts.applicable ? 2 : 0,
        passingCount: opts.applicable ? 2 : 0,
      },
    }
  }

  it('returns no-data for every registered pack when no packRuns are cached without running reconcilers', async () => {
    let reconcilerCalls = 0
    const customPack: Pack<{ ok: boolean }> = {
      name: 'custom-probe',
      description: 'Probe',
      version: '1.0.0',
      reportSchema: z.object({
        ok: z.boolean(),
      }),
      reconciler: async () => {
        reconcilerCalls++
        return { ok: true }
      },
      ui: { tab: 'Probe' },
    }
    const ctx = makeCtx()
    ctx.packs = createPackRegistry([customPack])
    await seed(ctx)

    const out = await handlers['pack.summaries'].run({ scanId: SCAN_ID }, ctx)
    expect(reconcilerCalls).toBe(0)
    expect(out.packs).toHaveLength(Object.keys(builtInPacks).length + 1)
    expect(out.packs.every(p => p.status === 'no-data' && p.issueCount === 0 && p.criticalCount === 0)).toBe(true)
  })

  it('classifies crux, agentic-browsing, static cwv/js-bundle/insights, and spilled reports', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    const now = '2025-01-01T00:02:00.000Z'

    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'cwv',
      packVersion: builtInPacks.cwv!.version,
      startedAt: now,
      completedAt: now,
      report: makeCwvReport('unavailable'),
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'js-bundle',
      packVersion: builtInPacks['js-bundle']!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        totalBytesSavable: 0,
        totalRenderBlockingMs: 0,
        severityCounts: {
          critical: 0,
          serious: 0,
          moderate: 0,
          minor: 0,
        },
        findings: [],
      },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'insights',
      packVersion: builtInPacks.insights!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        insights: [],
        priorityOrderByMetric: {},
      },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'crux',
      packVersion: builtInPacks.crux!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        totalRoutesQueried: 0,
        hasOriginFallback: false,
        severityCounts: {
          good: 0,
          needsImprovement: 0,
          poor: 0,
          unknown: 2,
        },
        findings: [
          {
            url: FIXTURE_URL,
            collectionPeriod: null,
            scopeUrl: null,
            formFactor: 'PHONE',
            lcp_p75: null,
            cls_p75: null,
            inp_p75: null,
            source: 'none',
            severity: 'unknown',
          },
        ],
        gapAnalysis: { goodLabPoorField: [], poorLabGoodField: [], aligned: [] },
      },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'agentic-browsing',
      packVersion: builtInPacks['agentic-browsing']!.version,
      startedAt: now,
      completedAt: now,
      report: makeAgenticReport({ applicable: false }),
      reportBlobKey: null,
    })
    const spilledBlobKey = `scans/${SCAN_ID}/packs/a11y-quick-wins-2.0.0.json`
    const a11yReport = {
      coverage: { eligible: 2, analysed: 2, missing: 0 },
      scanId: SCAN_ID,
      routesAnalysed: 2,
      totalViolations: 3,
      severityCounts: {
        critical: 1,
        serious: 1,
        moderate: 0,
        minor: 0,
      },
      findings: [
        {
          auditId: 'color-contrast',
          title: 'Contrast',
          description: null,
          severity: 'critical',
          weight: 10,
          elementCount: 2,
          routeCount: 1,
          routes: [FIXTURE_URL],
          topElements: [],
          fixHint: null,
        },
        {
          auditId: 'link-name',
          title: 'Link name',
          description: null,
          severity: 'serious',
          weight: 7,
          elementCount: 1,
          routeCount: 1,
          routes: [FIXTURE_URL],
          topElements: [],
          fixHint: null,
        },
      ],
    }
    await ctx.storage.blobs.put(spilledBlobKey, new TextEncoder().encode(JSON.stringify(a11yReport)))
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'a11y-quick-wins',
      packVersion: builtInPacks['a11y-quick-wins']!.version,
      startedAt: now,
      completedAt: now,
      report: null,
      reportBlobKey: spilledBlobKey,
    })

    const out = await handlers['pack.summaries'].run({ scanId: SCAN_ID, device: 'mobile' }, ctx)
    const byName = Object.fromEntries(out.packs.map(p => [p.name, p]))
    expect(byName.cwv).toEqual({
      name: 'cwv',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })
    expect(byName['js-bundle']).toEqual({
      name: 'js-bundle',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })
    expect(byName.insights).toEqual({
      name: 'insights',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })
    expect(byName.crux).toEqual({
      name: 'crux',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })
    expect(byName['agentic-browsing']).toEqual({
      name: 'agentic-browsing',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })
    expect(byName['a11y-quick-wins']).toEqual({
      name: 'a11y-quick-wins',
      status: 'issues',
      issueCount: 2,
      criticalCount: 1,
    })
  })

  it('keeps unavailable static packs as issues when findings or insights exist, and scopes device runs', async () => {
    const handlers = createHandlers()
    const ctx = makeCtx()
    await seed(ctx)
    await ctx.storage.scans.update(SCAN_ID, {
      summary: {
        ...makeScan().summary!,
        devices: ['mobile', 'desktop'],
      },
    })
    const now = '2025-01-01T00:02:00.000Z'

    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'cwv@mobile',
      packVersion: builtInPacks.cwv!.version,
      startedAt: now,
      completedAt: now,
      report: makeCwvReport('unavailable', { topFixes: 2, poor: true }),
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'cwv@desktop',
      packVersion: builtInPacks.cwv!.version,
      startedAt: now,
      completedAt: now,
      report: makeCwvReport('lab', { topFixes: 0, poor: false }),
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'js-bundle@mobile',
      packVersion: builtInPacks['js-bundle']!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        totalBytesSavable: 300_000,
        totalRenderBlockingMs: 0,
        severityCounts: {
          critical: 1,
          serious: 0,
          moderate: 0,
          minor: 0,
        },
        findings: [
          {
            kind: 'unused-js',
            resource: 'https://example.com/app.js',
            severity: 'critical',
            totalBytes: 400_000,
            wastedBytes: 300_000,
            wastedPercent: 75,
            wastedMs: null,
            mainThreadMs: null,
            blockingMs: null,
            fixHint: 'Split bundle',
            routes: [FIXTURE_URL],
            routeCount: 1,
          },
        ],
      },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'crux@desktop',
      packVersion: builtInPacks.crux!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        totalRoutesQueried: 2,
        hasOriginFallback: false,
        severityCounts: {
          good: 0,
          needsImprovement: 1,
          poor: 1,
          unknown: 0,
        },
        findings: [
          {
            url: FIXTURE_URL,
            collectionPeriod: null,
            scopeUrl: null,
            formFactor: 'DESKTOP',
            lcp_p75: 4500,
            cls_p75: 0.05,
            inp_p75: 100,
            source: 'url',
            severity: 'poor',
          },
          {
            url: testUrl('https://example.com/about'),
            collectionPeriod: null,
            scopeUrl: null,
            formFactor: 'DESKTOP',
            lcp_p75: 3000,
            cls_p75: 0.05,
            inp_p75: 100,
            source: 'origin',
            severity: 'needsImprovement',
          },
        ],
        gapAnalysis: { goodLabPoorField: [], poorLabGoodField: [], aligned: [] },
      },
      reportBlobKey: null,
    })
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'agentic-browsing@mobile',
      packVersion: builtInPacks['agentic-browsing']!.version,
      startedAt: now,
      completedAt: now,
      report: makeAgenticReport({ applicable: true, failing: true }),
      reportBlobKey: null,
    })

    const mobileOut = await handlers['pack.summaries'].run({ scanId: SCAN_ID, device: 'mobile' }, ctx)
    const mobileByName = Object.fromEntries(mobileOut.packs.map(p => [p.name, p]))
    expect(mobileByName.cwv).toEqual({
      name: 'cwv',
      status: 'issues',
      issueCount: 2,
      criticalCount: 1,
    })
    expect(mobileByName['js-bundle']).toEqual({
      name: 'js-bundle',
      status: 'issues',
      issueCount: 1,
      criticalCount: 1,
    })
    expect(mobileByName['agentic-browsing']).toEqual({
      name: 'agentic-browsing',
      status: 'issues',
      issueCount: 1,
      criticalCount: 1,
    })
    expect(mobileByName.crux).toEqual({
      name: 'crux',
      status: 'no-data',
      issueCount: 0,
      criticalCount: 0,
    })

    const desktopOut = await handlers['pack.summaries'].run({ scanId: SCAN_ID, device: 'desktop' }, ctx)
    const desktopByName = Object.fromEntries(desktopOut.packs.map(p => [p.name, p]))
    expect(desktopByName.cwv).toEqual({
      name: 'cwv',
      status: 'clean',
      issueCount: 0,
      criticalCount: 0,
    })
    expect(desktopByName.crux).toEqual({
      name: 'crux',
      status: 'issues',
      issueCount: 2,
      criticalCount: 1,
    })
  })

  it('falls back to poor metrics count when cwv has lab data and zero topFixes', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    const now = '2025-01-01T00:02:00.000Z'
    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'cwv',
      packVersion: builtInPacks.cwv!.version,
      startedAt: now,
      completedAt: now,
      report: makeCwvReport('lab', { topFixes: 0, poor: true }),
      reportBlobKey: null,
    })

    const out = await handlers['pack.summaries'].run({ scanId: SCAN_ID }, ctx)
    expect(out.packs.find(p => p.name === 'cwv')).toEqual({
      name: 'cwv',
      status: 'issues',
      issueCount: 1,
      criticalCount: 1,
    })
  })

  it('aggregates and deduplicates topIssues across cached check reports', async () => {
    const ctx = makeCtx()
    await seed(ctx)
    const now = '2025-01-01T00:02:00.000Z'

    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'cwv',
      packVersion: builtInPacks.cwv!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        metrics: [],
        topFixes: [
          {
            insight: 'render-blocking-insight',
            title: 'Render-blocking requests',
            maxImpactMs: 320,
            metric: 'fcp',
            routes: ['https://example.com/', 'https://example.com/about'],
            routeCount: 2,
          },
        ],
      },
      reportBlobKey: null,
    })

    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'insights',
      packVersion: builtInPacks.insights!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        insights: [
          {
            id: 'render-blocking-insight',
            title: 'Render-blocking requests',
            routeCount: 2,
            totalSavings: { FCP: 400 },
            maxSingleRouteSavings: { FCP: 200 },
            worstRoutesByMetric: {
              FCP: [
                { url: 'https://example.com/', savings: 200 },
              ],
            },
          },
        ],
        priorityOrderByMetric: {},
      },
      reportBlobKey: null,
    })

    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'a11y-quick-wins',
      packVersion: builtInPacks['a11y-quick-wins']!.version,
      startedAt: now,
      completedAt: now,
      report: {
        coverage: { eligible: 2, analysed: 2, missing: 0 },
        scanId: SCAN_ID,
        routesAnalysed: 2,
        totalViolations: 2,
        severityCounts: {
          critical: 1,
          serious: 0,
          moderate: 0,
          minor: 0,
        },
        findings: [
          {
            auditId: 'image-alt',
            title: 'Image elements have `[alt]` attributes',
            description: null,
            severity: 'critical',
            weight: 10,
            elementCount: 2,
            routeCount: 2,
            routes: ['https://example.com/'],
            topElements: [],
            fixHint: null,
          },
        ],
      },
      reportBlobKey: null,
    })

    await ctx.storage.packRuns.put({
      scanId: SCAN_ID,
      packName: 'agentic-browsing',
      packVersion: builtInPacks['agentic-browsing']!.version,
      startedAt: now,
      completedAt: now,
      report: {
        scanId: SCAN_ID,
        routesAnalysed: 2,
        avgScore: 0.67,
        findings: [
          {
            auditId: 'llms-txt',
            title: 'llms.txt present',
            severity: 'warn',
            routeCount: 2,
            passingRouteCount: 0,
            failingRoutes: ['https://example.com/'],
          },
        ],
        webmcp: {
          hasRegisteredTools: false,
          formCoverage: null,
          schemaValid: null,
          routesWithTools: 0,
        },
        hasLlmsTxt: false,
        agentA11yTree: { routeCount: 2, passingCount: 2 },
      },
      reportBlobKey: null,
    })

    const out = await handlers['pack.summaries'].run({ scanId: SCAN_ID }, ctx)
    expect(out.topIssues?.map(i => ({ pack: i.pack, id: i.id, impactMs: i.impactMs }))).toEqual([
      { pack: 'a11y-quick-wins', id: 'image-alt', impactMs: undefined },
      { pack: 'cwv', id: 'render-blocking-insight', impactMs: 320 },
      { pack: 'agentic-browsing', id: 'llms-txt', impactMs: undefined },
    ])
  })

  it('breaks cwv/insights dedupe ties deterministically, scales cls impact, and clamps custom routeCount', () => {
    const insightsFirst = new Map<string, unknown>([
      [
        'insights',
        {
          scanId: SCAN_ID,
          routesAnalysed: 2,
          insights: [
            {
              id: 'shared-lcp',
              title: 'LCP breakdown',
              routeCount: 2,
              totalSavings: { LCP: 640 },
              maxSingleRouteSavings: { LCP: 320 },
              worstRoutesByMetric: {
                LCP: [
                  { url: 'https://example.com/', savings: 320 },
                ],
              },
            },
            {
              id: 'cls-culprits',
              title: 'Layout shift culprits',
              routeCount: 1,
              totalSavings: { FCP: 80, CLS: 0.35 },
              maxSingleRouteSavings: { FCP: 80, CLS: 0.35 },
              worstRoutesByMetric: {
                CLS: [
                  { url: 'https://example.com/about', savings: 0.35 },
                ],
              },
            },
          ],
          priorityOrderByMetric: {},
        },
      ],
      [
        'cwv',
        {
          scanId: SCAN_ID,
          routesAnalysed: 2,
          metrics: [],
          topFixes: [
            {
              insight: 'shared-lcp',
              title: 'LCP breakdown',
              maxImpactMs: 320,
              metric: 'lcp',
              routes: ['https://example.com/', 'https://example.com/about'],
              routeCount: 2,
            },
          ],
        },
      ],
      [
        'custom-plugin',
        {
          findings: [
            {
              auditId: 'bad-count',
              title: 'Custom check warning',
              severity: 'warn',
              routeCount: -2.7,
              routes: ['https://example.com/a', 'https://example.com/b'],
            },
          ],
        },
      ],
    ])

    const parsed = commands['pack.summaries'].output.parse({
      packs: [],
      topIssues: extractTopIssuesFromReports(insightsFirst),
    })

    expect(parsed.topIssues).toEqual([
      expect.objectContaining({
        pack: 'insights',
        id: 'cls-culprits',
        metric: 'cls',
        impactMs: 0.35,
        severity: 'critical',
      }),
      expect.objectContaining({
        pack: 'cwv',
        id: 'shared-lcp',
        metric: 'lcp',
        impactMs: 320,
        severity: 'serious',
      }),
      expect.objectContaining({
        pack: 'custom-plugin',
        id: 'bad-count',
        routeCount: 2,
        severity: 'moderate',
      }),
    ])
  })
})

// quiet unused-import warnings if any path drops the import
void OTHER_SCAN_ID
