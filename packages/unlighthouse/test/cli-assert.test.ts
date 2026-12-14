import { afterEach, describe, expect, it, vi } from 'vitest'
import { runCliRoot } from '../src/cli/root-runtime'

const state = vi.hoisted(() => ({
  assertions: undefined as undefined | Array<{ type: string, category?: string, value: number }>,
  passed: true,
  completePayload: {
    scanId: 'scan-1',
    summary: { completed: 2 },
  },
  serverClose: vi.fn((cb?: () => void) => cb?.()),
  hostClose: vi.fn(async () => {}),
  dbClose: vi.fn(async () => {}),
  warn: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
  info: vi.fn(),
  hooks: new Map<string, (payload: unknown) => Promise<void>>(),
}))

vi.mock('@unlighthouse/core/logger', async importOriginal => ({
  ...await importOriginal<object>(),
  createLogger: () => {
    const logger = {
      debug: vi.fn(),
      info: state.info,
      warn: state.warn,
      error: state.error,
      success: state.success,
      withTag: () => logger,
    }
    return logger
  },
}))

vi.mock('listhen', () => ({
  listen: async () => ({
    url: 'http://127.0.0.1:5678',
    server: {
      close: state.serverClose,
    },
  }),
}))

vi.mock('../src/cli/assertions', () => ({
  runAssertions: vi.fn(async () => ({
    passed: state.passed,
    results: [],
  })),
}))

vi.mock('../src/cli/util', async importOriginal => ({
  ...await importOriginal<object>(),
  validateHost: async () => {},
  validateOptions: () => {},
}))

vi.mock('../src/index.ts', () => ({
  createUnlighthouseHost: async () => ({
    resolvedConfig: {
      site: 'https://example.com',
      urls: undefined,
      server: { open: false },
      ci: state.assertions !== undefined
        ? { assertions: state.assertions }
        : undefined,
    },
    runtimeSettings: { clientUrl: 'http://127.0.0.1:5678/' },
    setServerContext: async () => {},
    start: async () => {
      await state.hooks.get('scan:complete')?.(state.completePayload)
      return { scanId: state.completePayload.scanId }
    },
    close: state.hostClose,
    hooks: {
      hook: (event: string, cb: (payload: unknown) => Promise<void>) => {
        state.hooks.set(event, cb)
      },
    },
    handlerCtx: {
      storage: {
        db: { close: state.dbClose },
        sites: {
          create: async () => {},
        },
      },
    },
  }),
}))

afterEach(() => {
  vi.restoreAllMocks()
  state.hooks.clear()
  state.serverClose.mockClear()
  state.hostClose.mockClear()
  state.dbClose.mockClear()
  state.warn.mockClear()
  state.success.mockClear()
  state.error.mockClear()
  state.assertions = undefined
  state.passed = true
})

describe('root CLI dashboard URL and --assert lifecycle', () => {
  it('prints the dashboard landing URL in root scan mode', async () => {
    vi.spyOn(process, 'on').mockReturnValue(process)
    await runCliRoot({ site: 'https://example.com' }, { env: {} })
    expect(state.success).toHaveBeenCalledWith(
      'Dashboard available at: http://127.0.0.1:5678/sites/example.com/scans/scan-1',
    )
  })

  it('warns explicitly and exits 0 cleanly when --assert is passed with empty ci.assertions', async () => {
    vi.spyOn(process, 'on').mockReturnValue(process)
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    state.assertions = []

    await runCliRoot({ site: 'https://example.com', assert: true }, { env: {} })

    expect(state.warn).toHaveBeenCalledWith(expect.stringContaining('ci.assertions is empty'))
    expect(state.serverClose).toHaveBeenCalledOnce()
    expect(state.hostClose).toHaveBeenCalledOnce()
    expect(state.dbClose).toHaveBeenCalledOnce()
    expect(exitSpy).toHaveBeenCalledWith(0)
  })

  it.each([
    { passed: true, expectedExit: 0 },
    { passed: false, expectedExit: 1 },
  ])('exits $expectedExit cleanly when assertions passed=$passed', async ({ passed, expectedExit }) => {
    vi.spyOn(process, 'on').mockReturnValue(process)
    const exitSpy = vi.spyOn(process, 'exit').mockImplementation((() => undefined) as never)
    state.assertions = [
      { type: 'minScore', category: 'performance', value: 90 },
    ]
    state.passed = passed

    await runCliRoot({ site: 'https://example.com', assert: true }, { env: {} })

    expect(state.serverClose).toHaveBeenCalledOnce()
    expect(state.hostClose).toHaveBeenCalledOnce()
    expect(state.dbClose).toHaveBeenCalledOnce()
    expect(exitSpy).toHaveBeenCalledWith(expectedExit)
  })
})
