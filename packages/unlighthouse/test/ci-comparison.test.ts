import { expect, it, vi } from 'vitest'
import { runCi } from '../src/cli/ci'

const state = vi.hoisted(() => ({
  compareScans: vi.fn(async () => ({
    id: 1,
    improved: 0,
    regressed: 0,
    unchanged: 1,
    newUrls: 0,
    removedUrls: 0,
  })),
  db: {},
}))

vi.mock('@unlighthouse/core/comparison', async importOriginal => ({
  ...await importOriginal<object>(),
  compareScans: state.compareScans,
}))

vi.mock('../src/index.ts', () => ({
  createUnlighthouseHost: async () => ({
    resolvedConfig: {
      site: 'https://example.com',
      ci: {
        reporter: false,
        comparison: {
          thresholds: { lcp: 2000 },
        },
      },
    },
    start: async () => ({
      scanId: 'current',
      done: Promise.resolve({
        summary: { completed: 1, failed: 0 },
      }),
    }),
    handlerCtx: {
      storage: {
        db: state.db,
        scans: {
          get: async () => null,
          findPrevious: async () => ({ scanId: 'previous' }),
        },
      },
    },
    runtimeSettings: {},
  }),
}))

it('compares with the configured thresholds', async () => {
  expect(await runCi({
    argv: ['node', 'ci', '--compare'],
    env: {},
  })).toBe(0)
  expect(state.compareScans).toHaveBeenCalledWith(state.db, 'previous', 'current', { lcp: 2000 })
})
