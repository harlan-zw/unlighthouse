import { resolve } from 'node:path'
import { runInNewContext } from 'node:vm'
import { commandEntries } from '@unlighthouse/contracts/commands'
import { build } from 'rolldown'
import { expect, it } from 'vitest'

type Client = Record<string, (input: unknown) => Promise<unknown>>

const scanId = '5f1c1c43-2b1f-4a37-9c4c-1d1a0c1d1a0c'
const site = 'https://example.com'
const startedAt = '2025-01-01T00:00:00.000Z'

const snapshot = {
  scans: [
    {
      scanId,
      siteId: site,
      site,
      mode: 'site',
      device: 'mobile',
      status: 'complete',
      startedAt,
      completedAt: '2025-01-01T00:05:00.000Z',
      ciBranch: null,
      ciCommit: null,
      ciCommitMessage: null,
      summary: {
        routes: 0,
        completed: 0,
        failed: 0,
        scoreAverage: 0.9,
        scoresByCategory: { performance: 0.9 },
        durationMs: 1234,
      },
    },
  ],
  routes: [],
  blobs: {},
  packRuns: [],
  sites: [],
  config: { site },
  version: 'browser-fixture',
}

// One value for each input that a read command requires.
const inputs: Record<string, unknown> = {
  scanId,
  scans: [
    { scanId },
  ],
  baseScanId: scanId,
  currentScanId: scanId,
  url: `${site}/`,
  site,
  device: 'mobile',
  pack: 'cwv',
  assertions: [
    { type: 'minScore', category: 'performance', value: 0.5 },
  ],
  sql: 'SELECT 1',
}

function inputFor(schema: object): Record<string, unknown> {
  const keys = 'shape' in schema
    ? Object.keys(schema.shape as object)
    : []
  return Object.fromEntries(keys.filter(key => key in inputs).map(key => [key, inputs[key]]))
}

async function loadPublishedClient(): Promise<Client> {
  const entry = resolve('packages/ui/browser-client-fixture.ts')
  const result = await build({
    input: entry,
    platform: 'browser',
    plugins: [
      {
        name: 'browser-client-fixture',
        resolveId(id) {
          return id === entry
            ? id
            : undefined
        },
        load(id) {
          if (id !== entry)
            return undefined
          return 'export { createStaticClient } from "@unlighthouse/core/api/static-client"'
        },
      },
    ],
    external: ['node:module', 'module'],
    output: {
      format: 'iife',
      name: 'BrowserClient',
      globals: { 'node:module': 'nodeModule', 'module': 'nodeModule' },
    },
    write: false,
  })
  const chunk = result.output.find(output => output.type === 'chunk')
  if (!chunk || chunk.type !== 'chunk')
    throw new Error('Browser client bundle is missing.')
  // Browser globals only.
  const context = {
    nodeModule: {},
    AbortController,
    AbortSignal,
    TextDecoder,
    TextEncoder,
    URL,
    console,
    crypto,
    performance,
    setTimeout,
    structuredClone,
  }
  runInNewContext(chunk.code, context)
  return (context as typeof context & { BrowserClient: { createStaticClient: (value: unknown) => Client } }).BrowserClient.createStaticClient(snapshot)
}

it('runs every command of the published offline client without Node globals', async () => {
  const client = await loadPublishedClient()
  const failures: string[] = []
  for (const [name, command] of commandEntries()) {
    if (command.streaming)
      continue
    await client[name]!(inputFor(command.input)).catch((error: Error & { code?: string }) => {
      if (error.name === 'ReferenceError' || error.name === 'TypeError' || error.code === 'INPUT_INVALID')
        failures.push(`${name}: ${error.message}`)
    })
  }
  expect(failures).toEqual([])
  await expect(client['history.list']!({})).resolves.toMatchObject({ total: 1 })
  await expect(client.health!({})).resolves.toMatchObject({ ok: true })
})
