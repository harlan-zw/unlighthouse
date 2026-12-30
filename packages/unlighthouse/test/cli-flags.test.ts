// The command line is one more spelling of a command input. A token that the
// command does not read is a usage error: exit 2, one envelope on stderr, and
// nothing on stdout in agent mode.

import type { ExtractedMetrics, ScanId, Url } from '@unlighthouse/contracts/types/atoms'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { runCli } from '../src/cli/cli'
import { initStorage } from '../src/cli/storage-init'

const SITE = 'https://example.com'
const SCANS = ['scan-a', 'scan-b', 'scan-c'] as ScanId[]
const LATEST = SCANS[2]!

let root: string
let outputPath: string

function route(path: string, scorePerformance: number): ExtractedMetrics {
  return {
    url: `${SITE}${path}` as Url,
    path,
    routeName: null,
    scorePerformance,
    scoreAccessibility: 1,
    scoreSeo: 1,
    scoreBestPractices: 1,
    lcp: 1200,
    cls: 0.01,
    inp: null,
    fcp: 800,
    ttfb: 100,
    tbt: 50,
    si: 1000,
    lighthouseVersion: '13.0.0',
    capturedAt: '2026-01-01T00:00:00.000Z',
  }
}

async function withStorage<T>(use: (storage: Awaited<ReturnType<typeof initStorage>>['storage']) => Promise<T>): Promise<T> {
  const { storage, sqliteDb } = await initStorage({ outputPath, env: {} })
  try {
    return await use(storage)
  }
  finally {
    sqliteDb?.close()
  }
}

const storedScans = () => withStorage(async storage => (await storage.scans.list({})).total)

/** Run the executable entry with a real scan directory. Resolves at the first `process.exit`. */
async function cli(...argv: string[]): Promise<{ exit: number, stdout: string, stderr: string }> {
  let stdout = ''
  let stderr = ''
  const out = vi.spyOn(process.stdout, 'write').mockImplementation(((chunk: unknown, done?: unknown) => {
    stdout += String(chunk)
    if (typeof done === 'function')
      done()
    return true
  }) as never)
  const err = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
    stderr += String(chunk)
    return true
  }) as never)
  // citty prints a usage page through the console, which Vitest intercepts before stdout.
  const log = vi.spyOn(console, 'log').mockImplementation((...args) => { stdout += `${args.join(' ')}\n` })
  const error = vi.spyOn(console, 'error').mockImplementation((...args) => { stderr += `${args.join(' ')}\n` })
  let first: { exit: number, stdout: string, stderr: string } | undefined
  const exit = vi.spyOn(process, 'exit').mockImplementation(((code = 0) => {
    first ??= {
      exit: Number(code),
      stdout,
      stderr,
    }
    throw new Error('process.exit')
  }) as never)
  try {
    await runCli({
      argv: [...argv, `--root=${root}`],
      env: {},
    }).catch((cause) => {
      if (!first)
        throw cause
    })
  }
  finally {
    for (const spy of [
      out,
      err,
      log,
      error,
      exit,
    ])
      spy.mockRestore()
  }
  if (!first)
    throw new Error('the command did not exit')
  return first
}

beforeEach(async () => {
  root = await mkdtemp(join(tmpdir(), 'unlighthouse-cli-flags-'))
  outputPath = join(root, 'scans', 'example.com', 'seed')
  await mkdir(outputPath, { recursive: true })
  await writeFile(join(root, 'unlighthouse.config.mjs'), `export default ${JSON.stringify({
    outputPath: join(root, 'scans'),
  })}\n`)
  await withStorage(async (storage) => {
    for (const [i, scanId] of SCANS.entries()) {
      const at = new Date(Date.UTC(2026, 0, i + 1)).toISOString()
      await storage.scans.create({
        scanId,
        site: SITE,
        device: 'mobile',
        status: 'complete',
        startedAt: at,
        completedAt: at,
        ciBranch: null,
        ciCommit: null,
        ciCommitMessage: null,
        summary: {
          routes: 2,
          completed: 2,
          failed: 0,
          scoreAverage: 0.55,
          scoresByCategory: {},
          durationMs: 1,
        },
      })
      await storage.routes.putBatch(scanId, 'mobile', [
        route('/', 0.2),
        route('/about', 0.9),
      ])
    }
  })
})

afterEach(async () => {
  vi.restoreAllMocks()
  await rm(root, { recursive: true, force: true })
})

describe('a token that the command does not read', () => {
  it.each([
    ['a misspelt flag', 'history prune --dryrun --maxScansPerSite 1', 'dryrun'],
    ['a misspelt filter', `scan results --scanId=${LATEST} --devise=mobile`, 'devise'],
    ['a left-over word', 'history prune --keepCiBaselines false --maxScansPerSite 1', 'false'],
    ['a repeated flag', `scan results --scanId=${LATEST} --scanId=scan-a`, 'scanId'],
    ['a flag with no value', 'scan results --scanId', 'scanId'],
    ['a missing flag', 'scan status', 'scanId'],
    ['a boolean flag with other text', 'history prune --keepCiBaselines=maybe --maxScansPerSite=1', 'keepCiBaselines'],
    ['a flag before the command', `--device=desktop scan results --scanId=${LATEST}`, 'device'],
    ['a flag inside the command name', `scan --device=desktop results --scanId=${LATEST}`, 'device'],
    ['an unknown command', 'scan nope', 'nope'],
    ['an unknown command group', 'nope', 'nope'],
    ['a group with no command', 'scan', 'command'],
  ])('%s exits 2 with one envelope that names it', async (_label, line, named) => {
    const result = await cli(...line.split(' '), '--agent')
    expect(result.exit).toBe(2)
    expect(result.stdout).toBe('')
    const envelope = JSON.parse(result.stderr)
    expect(envelope.error.code).toBe('INPUT_INVALID')
    expect(envelope.error.message).toContain(named)
    expect(await storedScans()).toBe(3)
  })

  it('lists the commands to a person', async () => {
    const result = await cli('scan', 'nope', '--no-agent')
    expect(result.exit).toBe(2)
    expect(result.stdout).toBe('')
    expect(result.stderr).toContain('nope')
    expect(result.stderr).toContain('rescanAll')
  })
})

describe('flag text', () => {
  const pages = async (...argv: string[]) => {
    const { exit, stdout, stderr } = await cli(...argv, '--agent')
    return exit === 0
      ? JSON.parse(stdout)
      : stderr
  }

  it('reads 0 and false as false, as HTTP does', async () => {
    const find = (value: string) => pages('compare', 'findPrevious', `--site=${SITE}`, '--device=mobile', '--branch=other', value)
    expect(await find('--allowCrossBranch=0')).toMatchObject({ scanId: null })
    expect(await find('--allowCrossBranch=false')).toMatchObject({ scanId: null })
    expect(await find('--no-allowCrossBranch')).toMatchObject({ scanId: null })
    expect(await find('--allow-cross-branch')).toMatchObject({ scanId: LATEST })
  })

  it('collects a repeated list flag', async () => {
    const query = (...argv: string[]) => pages('query', 'routes', `--scanId=${LATEST}`, '--pageSize=1', ...argv)
    expect((await query('--projection=lcp', '--projection=cls')).items[0]).toMatchObject({ lcp: 1200, cls: 0.01, fcp: null })
    expect((await query('--projection=lcp,cls')).items[0]).toMatchObject({ lcp: 1200, cls: 0.01, fcp: null })
  })

  it('accepts shared flags before the command', async () => {
    const { exit, stderr } = await cli('--debug', 'scan', 'status', `--scanId=${LATEST}`, '--agent')
    expect(exit, stderr).toBe(0)
    expect(stderr).toContain('[debug]')
  })

  it('reads --agent=false as --no-agent', async () => {
    const { stdout } = await cli('scan', 'status', `--scanId=${LATEST}`, '--agent=false')
    expect(JSON.parse(stdout)).not.toHaveProperty('$schema')
    expect(stdout).toContain('\n  "')
  })
})

describe('assert evaluate', () => {
  const evaluate = (value: number) => cli(
    'assert',
    'evaluate',
    `--scanId=${LATEST}`,
    `--assertions=${JSON.stringify([
      { type: 'minScore', category: 'performance', value },
    ])}`,
    '--agent',
  )

  it('prints the answer and exits 1 when an assertion fails', async () => {
    const result = await evaluate(0.99)
    expect(JSON.parse(result.stdout)).toMatchObject({ passed: false })
    expect(result.exit).toBe(1)
    expect(JSON.parse(result.stderr)).toMatchObject({
      error: { code: 'ASSERTION_FAILED' },
    })
  })

  it('exits 0 when every assertion passes', async () => {
    const result = await evaluate(0.1)
    expect(JSON.parse(result.stdout)).toMatchObject({ passed: true })
    expect(result.exit).toBe(0)
  })
})

describe('history prune', () => {
  it('deletes only after the confirm text comes back', async () => {
    const preview = JSON.parse((await cli('history', 'prune', '--maxScansPerSite=1', '--agent')).stdout)
    expect(preview).toMatchObject({ dryRun: true, totalScansDeleted: 2 })
    expect(await storedScans()).toBe(3)
    const pruned = JSON.parse((await cli('history', 'prune', '--maxScansPerSite=1', '--confirm', preview.confirm, '--agent')).stdout)
    expect(pruned).toMatchObject({ dryRun: false, totalScansDeleted: 2 })
    expect(await storedScans()).toBe(1)
  })
})
