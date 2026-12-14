import type { HandlerCtx, HandlerMap } from '@unlighthouse/core/api/handlers'
import type { CommandDef } from 'citty'
import { commands } from '@unlighthouse/contracts/commands'
import { ErrorCodes, UnlighthouseError } from '@unlighthouse/contracts/errors'
import { renderUsage, runCommand } from 'citty'
import { afterEach, describe, expect, it, vi } from 'vitest'
import { createCiBaseCli } from '../src/cli/cac-base'
import { createCliCommand } from '../src/cli/cli'
import { buildCli, isSubcommandInvocation, ROOT_ARGS } from '../src/cli/createCli'
import { argsToInput, cittyFlagsFor, projectCliCommands } from '../src/cli/project'

afterEach(() => {
  vi.restoreAllMocks()
})

describe('argsToInput JSON and flag normalization', () => {
  it('parses JSON-encoded object, record, and array-of-objects flags', () => {
    expect(argsToInput(commands['compare.run'].input, {
      baseScanId: 'scan-a',
      currentScanId: 'scan-b',
      thresholds: '{"lcp":2500,"performance":0.9}',
    })).toEqual({
      baseScanId: 'scan-a',
      currentScanId: 'scan-b',
      thresholds: { lcp: 2500, performance: 0.9 },
    })

    expect(argsToInput(commands['scan.results'].input, {
      scanId: 'scan-a',
      filter: '{"minScore":{"performance":0.8},"urlPattern":"/blog"}',
    })).toEqual({
      scanId: 'scan-a',
      filter: {
        minScore: { performance: 0.8 },
        urlPattern: '/blog',
      },
    })

    expect(argsToInput(commands['scan.start'].input, {
      'site': 'https://example.com',
      'ci-build': '{"branch":"main","hash":"abc123"}',
      'sample-size': '2',
      'categories': 'performance,seo',
      'device': 'mobile,desktop',
    })).toEqual({
      site: 'https://example.com',
      ciBuild: { branch: 'main', hash: 'abc123' },
      sampleSize: 2,
      categories: ['performance', 'seo'],
      device: ['mobile', 'desktop'],
    })

    expect(argsToInput(commands['assert.evaluate'].input, {
      scanId: 'scan-a',
      assertions: '[{"type":"minScore","category":"performance","value":90}]',
    })).toEqual({
      scanId: 'scan-a',
      assertions: [
        { type: 'minScore', category: 'performance', value: 90 },
      ],
    })
  })

  it('parses JSON arrays on union and primitive array flags', () => {
    expect(argsToInput(commands['scan.start'].input, {
      site: 'https://example.com',
      device: '["desktop","mobile"]',
      categories: '["accessibility","seo"]',
    })).toEqual({
      site: 'https://example.com',
      device: ['desktop', 'mobile'],
      categories: ['accessibility', 'seo'],
    })
  })

  it('throws UnlighthouseError INPUT_INVALID for invalid JSON flags', () => {
    let caught: unknown
    try {
      argsToInput(commands['compare.run'].input, {
        baseScanId: 'scan-a',
        currentScanId: 'scan-b',
        thresholds: '{not-valid-json',
      })
    }
    catch (err) {
      caught = err
    }
    expect(caught).toBeInstanceOf(UnlighthouseError)
    expect((caught as UnlighthouseError).code).toBe(ErrorCodes.INPUT_INVALID)
    expect((caught as UnlighthouseError).message).toContain('--thresholds')
  })

  it('marks complex JSON flags with valueHint=json without changing citty flag type', () => {
    const compareFlags = cittyFlagsFor(commands['compare.run'].input) as Record<string, { type: string, valueHint?: string }>
    expect(compareFlags.thresholds?.type).toBe('string')
    expect(compareFlags.thresholds?.valueHint).toBe('json')

    const assertFlags = cittyFlagsFor(commands['assert.evaluate'].input) as Record<string, { type: string, valueHint?: string }>
    expect(assertFlags.assertions?.type).toBe('string')
    expect(assertFlags.assertions?.valueHint).toBe('json')
  })
})

describe('cli help, ROOT_ARGS, and subcommand context flags', () => {
  it('documents --agent, --no-agent, --cache, and updated root description', async () => {
    expect(ROOT_ARGS.agent).toBeDefined()
    const cli = buildCli({
      version: '1.0.0',
      argv: ['--help'],
      runRoot: async () => {},
      projection: {
        handlers: {} as HandlerMap,
        createCtx: () => ({} as HandlerCtx),
        emit: () => {},
      },
    })
    const usage = await renderUsage(cli)
    expect(usage).toContain('Scan an entire site and run Web Vitals, accessibility, SEO, and agentic audits.')
    expect(usage).toContain('--agent')
    expect(usage).toContain('--no-agent')
    expect(usage).toContain('--no-cache')
    expect(usage).toContain('off by default')
  })

  it('documents shared context flags and --detach on projected subcommands', async () => {
    const { subCommands } = projectCliCommands({
      handlers: {} as HandlerMap,
      createCtx: () => ({} as HandlerCtx),
      emit: () => {},
    })
    const scan = subCommands.scan as { subCommands: Record<string, CommandDef> }
    const startUsage = await renderUsage(scan.subCommands.start!)
    expect(startUsage).toContain('--detach')
    expect(startUsage).toContain('--root')
    expect(startUsage).toContain('--agent')
    expect(startUsage).toContain('--no-agent')
    expect(startUsage).toContain('--debug')

    const manifestUsage = await renderUsage(subCommands.manifest!)
    expect(manifestUsage).toContain('--site')
    expect(manifestUsage).toContain('--root')
    expect(manifestUsage).toContain('--auditor')
    expect(manifestUsage).toContain('--layer')
    expect(manifestUsage).toContain('--agent')
  })

  it('treats --agent and --no-agent root scans as root invocations', () => {
    expect(isSubcommandInvocation(['--site', 'https://example.com', '--agent'])).toBe(false)
    expect(isSubcommandInvocation(['--site', 'https://example.com', '--no-agent'])).toBe(false)
    expect(isSubcommandInvocation(['--agent', 'manifest'])).toBe(true)
  })

  it('fixes --router-prefix <prefix> in cac-base', () => {
    const cli = createCiBaseCli()
    const opt = cli.globalCommand.options.find(o => o.name === 'routerPrefix')
    expect(opt?.rawName).toBe('--router-prefix <prefix>')
  })
})

describe('projected scan start lifecycle', () => {
  function makeScanProjection(opts: {
    terminalStatus: 'complete' | 'error' | 'cancelled'
    usePollFallback?: boolean
    onError?: (cmd: unknown, err: unknown) => never | Promise<never>
    onComplete?: () => void | Promise<void>
  }) {
    const emitted: unknown[] = []
    let statusChecks = 0
    let currentSession: unknown = null

    const handlers = {
      'scan.start': {
        command: commands['scan.start'],
        run: async (input: { site: string, mode?: 'site' | 'page' }) => {
          if (!opts.usePollFallback) {
            let status: 'scanning' | 'complete' | 'error' | 'cancelled' = 'scanning'
            const done = (async () => {
              await new Promise(resolve => setTimeout(resolve, 15))
              status = opts.terminalStatus
              if (opts.terminalStatus === 'cancelled')
                throw new UnlighthouseError({ code: ErrorCodes.SCAN_CANCELLED, message: 'Cancelled in test' })
              if (opts.terminalStatus === 'error')
                throw new Error('Audit crashed in test')
              return {
                scanId: 'scan-123',
                summary: {
                  routes: 2,
                  completed: 2,
                  failed: 0,
                  devices: ['mobile'],
                },
              }
            })()
            currentSession = {
              scanId: 'scan-123',
              events: {
                async* [Symbol.asyncIterator]() {
                  yield {
                    event: 'scan:started',
                    payload: { scanId: 'scan-123' },
                  }
                  await done.catch(() => {
                    // Terminal error is surfaced through session.state() and session.done below.
                  })
                },
              },
              state: () => status,
              stats: () => ({
                discovered: 2,
                scanned: 2,
                failed: 0,
                total: 2,
              }),
              done,
            }
          }
          return {
            scanId: 'scan-123',
            site: input.site,
            mode: input.mode ?? 'site',
            startedAt: '2026-12-14T00:00:00.000Z',
          }
        },
      },
      'scan.status': {
        command: commands['scan.status'],
        run: async ({ scanId }: { scanId: string }) => {
          statusChecks++
          const status = opts.usePollFallback && statusChecks < 2
            ? 'scanning'
            : opts.terminalStatus
          return {
            scanId,
            status,
            discovered: 2,
            scanned: status === 'complete'
              ? 2
              : 0,
            failed: status === 'error'
              ? 1
              : 0,
            total: 2,
            pausable: false,
            startedAt: '2026-12-14T00:00:00.000Z',
            completedAt: status === 'scanning'
              ? null
              : '2026-12-14T00:00:01.000Z',
          }
        },
      },
    } as unknown as HandlerMap

    const { subCommands } = projectCliCommands({
      handlers,
      createCtx: () => ({
        core: {
          session: () => currentSession,
        },
      } as unknown as HandlerCtx),
      emit: (_cmd, result) => {
        emitted.push(result)
      },
      onError: opts.onError as never,
      onComplete: opts.onComplete,
      pollIntervalMs: 5,
    })

    const scan = subCommands.scan as { subCommands: Record<string, CommandDef> }
    return {
      startCmd: scan.subCommands.start!,
      emitted,
      getStatusChecks: () => statusChecks,
    }
  }

  it('waits for terminal complete status before invoking onComplete', async () => {
    const onComplete = vi.fn()
    const { startCmd, emitted } = makeScanProjection({
      terminalStatus: 'complete',
      onComplete,
    })

    await runCommand(startCmd, {
      rawArgs: ['--site', 'https://example.com'],
    })

    expect(onComplete).toHaveBeenCalledOnce()
    expect(emitted).toEqual([
      expect.objectContaining({
        scanId: 'scan-123',
        site: 'https://example.com',
        status: 'complete',
        scanned: 2,
      }),
    ])
  })

  it('polls scan.status until terminal state when no live session is exposed', async () => {
    const onComplete = vi.fn()
    const { startCmd, emitted, getStatusChecks } = makeScanProjection({
      terminalStatus: 'complete',
      usePollFallback: true,
      onComplete,
    })

    await runCommand(startCmd, {
      rawArgs: ['--site', 'https://example.com'],
    })

    expect(getStatusChecks()).toBe(2)
    expect(onComplete).toHaveBeenCalledOnce()
    expect(emitted).toEqual([
      expect.objectContaining({
        scanId: 'scan-123',
        status: 'complete',
      }),
    ])
  })

  it('returns immediately with scanId when --detach is passed', async () => {
    const onComplete = vi.fn()
    const { startCmd, emitted, getStatusChecks } = makeScanProjection({
      terminalStatus: 'complete',
      onComplete,
    })

    await runCommand(startCmd, {
      rawArgs: ['--site', 'https://example.com', '--detach'],
    })

    expect(getStatusChecks()).toBe(0)
    expect(onComplete).toHaveBeenCalledOnce()
    expect(emitted).toEqual([
      {
        scanId: 'scan-123',
        site: 'https://example.com',
        mode: 'site',
        startedAt: '2026-12-14T00:00:00.000Z',
      },
    ])
  })

  it.each(['error', 'cancelled'] as const)('emits final result and triggers error path when scan ends with %s', async (terminalStatus) => {
    const onComplete = vi.fn()
    const onError = vi.fn(() => {
      throw new Error('__handled_error__')
    })
    const { startCmd, emitted } = makeScanProjection({
      terminalStatus,
      onComplete,
      onError: onError as never,
    })

    await expect(runCommand(startCmd, {
      rawArgs: ['--site', 'https://example.com'],
    }))
      .rejects
      .toThrow('__handled_error__')

    expect(onComplete).not.toHaveBeenCalled()
    expect(onError).toHaveBeenCalledOnce()
    expect(emitted).toEqual([
      expect.objectContaining({
        scanId: 'scan-123',
        status: terminalStatus,
      }),
    ])
  })
})

describe('cli root --agent validation error exit code', () => {
  it('emits structured NDJSON error and exits with code 2 on INPUT_INVALID in --agent mode', async () => {
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation(((code?: number) => {
      throw new Error(`__exit_${code}__`)
    }) as never)
    const stderrChunks: string[] = []
    const stderrSpy = vi.spyOn(process.stderr, 'write').mockImplementation(((chunk: unknown) => {
      stderrChunks.push(String(chunk))
      return true
    }) as never)

    const argv = [
      '--site',
      'https://example.com',
      '--device',
      'tablet',
      '--agent',
    ]
    const cmd = createCliCommand({ argv, env: {} })
    await expect(runCommand(cmd, { rawArgs: argv })).rejects.toThrow('__exit_2__')

    expect(exitSpy).toHaveBeenCalledWith(2)
    const envelope = JSON.parse(stderrChunks.join('').trim())
    expect(envelope.$schema).toBe('https://unlighthouse.dev/schema/v1/error.json')
    expect(envelope.error.code).toBe(ErrorCodes.INPUT_INVALID)
    expect(envelope.error.category).toBe('validation')

    exitSpy.mockRestore()
    stderrSpy.mockRestore()
  })
})
