import { beforeEach, expect, it, vi } from 'vitest'
import { runCi } from '../src/cli/ci'

const state = vi.hoisted(() => ({
  build: undefined as undefined | { branch?: string, commit?: string, commitMessage?: string },
  start: vi.fn(),
}))

vi.mock('@unlighthouse/core', () => ({
  readGitMeta: () => ({ branch: null, commit: 'git-commit', message: 'git message' }),
}))

vi.mock('../src/index.ts', () => ({
  createUnlighthouseHost: async () => ({
    resolvedConfig: {
      site: 'https://example.com',
      ci: { reporter: false, build: state.build },
    },
    start: state.start,
    handlerCtx: {
      storage: {},
    },
    runtimeSettings: {},
  }),
}))

beforeEach(() => {
  state.build = undefined
  state.start.mockReset().mockResolvedValue({
    scanId: 'scan',
    done: Promise.resolve({
      summary: { completed: 1, failed: 0 },
    }),
  })
})

it('records the CI branch and commit, and falls back to git', async () => {
  await runCi({
    argv: ['node', 'ci', '--device', 'desktop'],
    env: { GITHUB_REF_NAME: 'main' },
  })
  expect(state.start).toHaveBeenCalledWith({
    device: ['desktop'],
    ciBuild: { branch: 'main', hash: 'git-commit', message: 'git message' },
  })
})

it('records the source branch of a pull request', async () => {
  await runCi({
    argv: ['node', 'ci'],
    env: { GITHUB_HEAD_REF: 'feature', GITHUB_REF_NAME: '12/merge' },
  })
  expect(state.start).toHaveBeenCalledWith({
    ciBuild: { branch: 'feature', hash: 'git-commit', message: 'git message' },
  })
})

it('prefers ci.build over the CI environment', async () => {
  state.build = { branch: 'release', commit: 'config-commit', commitMessage: 'config message' }
  await runCi({
    argv: ['node', 'ci'],
    env: { GITHUB_REF_NAME: 'main', GITHUB_SHA: 'env-commit' },
  })
  expect(state.start).toHaveBeenCalledWith({
    ciBuild: { branch: 'release', hash: 'config-commit', message: 'config message' },
  })
})
