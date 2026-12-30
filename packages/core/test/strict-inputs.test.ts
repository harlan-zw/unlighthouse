// Every command input is closed: a key that no field declares is an error at
// every depth, on every transport, and never a silent default.

import type { Storage } from '@unlighthouse/contracts/ports'
import type { ScanId } from '@unlighthouse/contracts/types/atoms'
import { commandEntries } from '@unlighthouse/contracts/commands'
import { createCommandExecutor, createHandlers } from '@unlighthouse/core/api/handlers'
import { createHttpRouter } from '@unlighthouse/core/api/http'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { beforeEach, describe, expect, it } from 'vitest'
import { z } from 'zod'
import { testHandlerCtx } from '../../../test/helpers/contracts'

const UNKNOWN = 'notAField'

/** One input for each object inside the schema, with an unknown key in that object only. */
function inputsWithUnknownKey(schema: z.ZodType): { path: string, input: unknown }[] {
  if (schema instanceof z.ZodOptional || schema instanceof z.ZodNullable || schema instanceof z.ZodDefault)
    return inputsWithUnknownKey(schema.unwrap() as z.ZodType)
  if (schema instanceof z.ZodArray) {
    return inputsWithUnknownKey(schema.element as z.ZodType).map(({ path, input }) => ({
      path: `[]${path}`,
      input: [input],
    }))
  }
  if (schema instanceof z.ZodUnion)
    return schema.options.flatMap(option => inputsWithUnknownKey(option as z.ZodType))
  if (!(schema instanceof z.ZodObject))
    return []
  const literals = Object.fromEntries(Object.entries(schema.shape)
    .flatMap(([key, field]) => field instanceof z.ZodLiteral
      ? [
          [key, field.value],
        ]
      : []))
  return [
    {
      path: '',
      input: { ...literals, [UNKNOWN]: 1 },
    },
    ...Object.entries(schema.shape).flatMap(([key, field]) =>
      inputsWithUnknownKey(field as z.ZodType).map(({ path, input }) => ({
        path: `.${key}${path}`,
        input: { ...literals, [key]: input },
      }))),
  ]
}

const objects = commandEntries().flatMap(([name, cmd]) =>
  inputsWithUnknownKey(cmd.input).map(({ path, input }) => ({ name, path: path || '(root)', input })))

describe('command inputs', () => {
  const executor = createCommandExecutor({
    handlers: createHandlers(),
  })

  it.each(objects)('$name rejects an unknown key in $path', async ({ name, input }) => {
    await expect(executor.execute(name, input, () => {
      throw new Error('the input reached the handler')
    })).rejects.toMatchObject({
      code: 'INPUT_INVALID',
      message: expect.stringContaining(UNKNOWN),
    })
  })

  it('names the rejected field and the reason', async () => {
    const ctx = testHandlerCtx(memoryStorage())
    await expect(executor.execute('scan.results', { scanId: 'scan_1', pageSize: 'many' }, ctx))
      .rejects
      .toThrow(/pageSize.*expected number/)
    await expect(executor.execute('scan.start', {
      site: 'https://example.com',
      device: ['tablet'],
    }, ctx))
      .rejects
      .toThrow(/device.*"mobile"\|"desktop"/)
  })

  it('rejects an auditor on scan.start, which the running core cannot change', async () => {
    const ctx = testHandlerCtx(memoryStorage())
    await expect(executor.execute('scan.start', { site: 'https://example.com', auditor: 'local' }, ctx))
      .rejects
      .toMatchObject({ code: 'INPUT_INVALID' })
  })
})

describe('events.tail', () => {
  const executor = createCommandExecutor({
    handlers: createHandlers(),
  })

  it('rejects an unknown scan before the stream starts', async () => {
    const ctx = testHandlerCtx(memoryStorage())
    await expect(executor.execute('events.tail', { scanId: 'missing' }, ctx))
      .rejects
      .toMatchObject({ code: 'SCAN_NOT_FOUND' })
    const router = createHttpRouter({
      handlers: createHandlers(),
      ctx,
    })
    const response = await router.fetch(new Request('http://host/events/tail?scanId=missing'))
    expect(response.status).toBe(404)
  })
})

async function seedScans(storage: Storage, count: number): Promise<void> {
  for (let i = 0; i < count; i++) {
    const at = new Date(Date.UTC(2026, 0, i + 1)).toISOString()
    await storage.scans.create({
      scanId: `scan_${i}` as ScanId,
      site: 'https://example.com',
      device: 'mobile',
      status: 'complete',
      startedAt: at,
      completedAt: at,
      ciBranch: null,
      ciCommit: null,
      ciCommitMessage: null,
    })
    await storage.blobs.put(`scans/scan_${i}/events.jsonl.gz`, new Uint8Array([1]))
  }
}

describe('history.prune', () => {
  const handlers = createHandlers()
  let storage: Storage
  beforeEach(async () => {
    storage = memoryStorage()
    await seedScans(storage, 4)
  })

  const total = async () => (await storage.scans.list({})).total
  const prune = (input: Record<string, unknown>) =>
    createCommandExecutor({ handlers }).execute('history.prune', input, testHandlerCtx(storage))

  it('previews by default and deletes nothing', async () => {
    const preview = await prune({ maxScansPerSite: 1 })
    expect(preview).toMatchObject({ dryRun: true, totalScansDeleted: 3 })
    expect(preview).toHaveProperty('confirm', expect.stringMatching(/^delete 3 scans /))
    expect(await total()).toBe(4)
  })

  it('deletes the previewed scans when the caller sends the confirm text back', async () => {
    const preview = await prune({ maxScansPerSite: 1 }) as { confirm: string }
    const result = await prune({ maxScansPerSite: 1, confirm: preview.confirm })
    expect(result).toMatchObject({ dryRun: false, totalScansDeleted: 3, confirm: null })
    expect((await storage.scans.list({})).items.map(scan => scan.scanId)).toEqual(['scan_3'])
    expect(await storage.blobs.has('scans/scan_0/events.jsonl.gz')).toBe(false)
  })

  it('deletes nothing when the policy selects other scans than the preview did', async () => {
    const preview = await prune({ maxScansPerSite: 1 }) as { confirm: string }
    await expect(prune({ maxScansPerSite: 2, confirm: preview.confirm }))
      .rejects
      .toMatchObject({
        code: 'INPUT_INVALID',
        message: expect.stringContaining('confirm'),
      })
    // The same number of scans, but not the same scans.
    await storage.scans.delete('scan_0' as ScanId)
    await seedNewest(storage)
    await expect(prune({ maxScansPerSite: 1, confirm: preview.confirm })).rejects.toMatchObject({ code: 'INPUT_INVALID' })
    expect(await total()).toBe(4)
  })

  it('has nothing to confirm when the policy selects no scan', async () => {
    expect(await prune({ maxScansPerSite: 9 })).toMatchObject({ dryRun: true, totalScansDeleted: 0, confirm: null })
    await expect(prune({ maxScansPerSite: 9, confirm: 'delete 0 scans' })).rejects.toMatchObject({ code: 'INPUT_INVALID' })
  })

  it.each([
    ['a misspelt key', '{"dryrun":true,"maxScansPerSite":1}'],
    ['a body that is not JSON', '{"maxScansPerSite":1,}'],
    ['a body that is not an object', '[{"maxScansPerSite":1}]'],
  ])('answers 400 over HTTP to %s', async (_label, body) => {
    const router = createHttpRouter({
      handlers,
      ctx: testHandlerCtx(storage, {
        config: {
          site: 'https://example.com',
          retention: { maxScansPerSite: 1 },
        },
      }),
    })
    const response = await router.fetch(new Request('http://host/history/prune', { method: 'POST', body }))
    expect(response.status).toBe(400)
    expect(await response.json()).toMatchObject({
      error: { code: 'INPUT_INVALID' },
    })
    expect(await total()).toBe(4)
  })
})

async function seedNewest(storage: Storage): Promise<void> {
  const at = new Date(Date.UTC(2026, 1, 1)).toISOString()
  await storage.scans.create({
    scanId: 'scan_new' as ScanId,
    site: 'https://example.com',
    device: 'mobile',
    status: 'complete',
    startedAt: at,
    completedAt: at,
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
  })
}
