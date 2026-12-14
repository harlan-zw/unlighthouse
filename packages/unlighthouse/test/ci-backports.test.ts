import { gzipSync } from 'node:zlib'
import { describe, expect, it, vi } from 'vitest'
import { createCiCli, runCi } from '../src/cli/ci'
import { pickCiOptions } from '../src/cli/util'

const state = vi.hoisted(() => ({
  score: 0 as number | null,
  budget: 80 as number | Record<string, number>,
  generated: vi.fn(),
  reporter: false as false | 'lighthouseServer' | 'csvExpanded',
  uploaded: vi.fn(),
  output: vi.fn(),
}))
const summary = vi.hoisted(() => ({ completed: 1, failed: 0 }))
vi.mock('../src/reporters', async importOriginal => ({
  ...await importOriginal<object>(),
  outputReport: async (...args: unknown[]) => { state.output(...args) },
}))
const rawReport = {
  lighthouseVersion: '13.0.0',
  requestedUrl: 'https://example.com/',
  finalUrl: 'https://example.com/final',
  categories: {},
  audits: {},
}
vi.mock('../src/reporters/lighthouseServer', () => ({
  reportLighthouseServer: async (reports: unknown[], config: unknown, load: (report: unknown) => Promise<unknown>) => { state.uploaded(config, await load(reports[0])) },
}))
vi.mock('../src/index.ts', () => ({
  createUnlighthouseHost: async () => ({
    resolvedConfig: {
      site: 'https://example.com',
      client: {
        columns: {
          performance: [
            { key: 'report.audits.first-contentful-paint', label: 'FCP' },
          ],
        },
      },
      ci: {
        budget: state.budget,
        reporter: state.reporter,
        buildStatic: true,
        reporterConfig: { lhciHost: 'https://lhci.example.com', lhciBuildToken: 'token' },
      },
    },
    start: async () => ({
      scanId: 'scan',
      done: Promise.resolve({
        summary,
      }),
    }),
    handlerCtx: {
      storage: {
        routes: {
          listForScan: async () => ({
            items: [
              {
                path: '/',
                url: 'https://example.com/',
                device: 'mobile',
                reportBlobKey: 'report.json',
                lhrBlobKey: 'lhr.json.gz',
              },
            ],
          }),
        },
        blobs: {
          get: async (key: string) => key === 'lhr.json.gz'
            ? gzipSync(JSON.stringify(rawReport))
            : new TextEncoder().encode(JSON.stringify({
                schemaVersion: 2,
                scanId: 'scan',
                url: 'https://example.com/',
                device: 'mobile',
                metrics: {
                  scorePerformance: state.score,
                  scoreAccessibility: null,
                  scoreSeo: null,
                  scoreBestPractices: null,
                  lcp: null,
                  cls: null,
                  inp: null,
                  fcp: null,
                  ttfb: null,
                  tbt: null,
                  si: null,
                },
                categories: {
                  performance: { score: state.score, auditRefs: [] },
                },
                audits: {
                  'first-contentful-paint': {
                    id: 'first-contentful-paint',
                    score: 1,
                    scoreDisplayMode: 'numeric',
                    numericValue: 123,
                    displayValue: '123 ms',
                    title: 'First Contentful Paint',
                    description: null,
                    severity: 'pass',
                    metricSavings: null,
                    items: null,
                  },
                },
                stackPacks: null,
                entities: null,
                provenance: {
                  lighthouseVersion: '13.0.0',
                  userAgent: null,
                  capturedAt: '2026-10-03T00:00:00.000Z',
                  benchmarkIndex: null,
                  timingTotal: null,
                  warnings: [],
                  runtimeError: null,
                },
              })),
        },
      },
    },
    runtimeSettings: {},
    generateClient: state.generated,
  }),
}))

describe('runCi', () => {
  it.each([
    { failed: 0, flags: [], code: 0 },
    { failed: 1, flags: [], code: 1 },
    {
      failed: 1,
      flags: ['--no-assert'],
      code: 1,
    },
  ])('exports successful routes and exits $code with $failed failures and flags $flags', async ({ failed, flags, code }) => {
    summary.failed = failed
    state.reporter = 'csvExpanded'
    state.score = 1
    state.output.mockClear()
    state.generated.mockClear()
    try {
      const exitCode = await runCi({
        argv: ['node', 'ci', ...flags],
        env: {},
      })
      expect(state.output).toHaveBeenCalledWith('csvExpanded', expect.anything(), 'URL,Score,Performance,FCP,Device\n"/",100,100,123,"mobile"')
      expect(state.generated).toHaveBeenCalled()
      expect(exitCode).toBe(code)
    }
    finally {
      summary.failed = 0
      state.reporter = false
    }
  })

  it('awaits Lighthouse server uploads with config and the stored raw report', async () => {
    state.reporter = 'lighthouseServer'
    state.budget = 80
    state.score = 0.9
    try {
      expect(await runCi({
        argv: ['node', 'ci'],
        env: {},
      })).toBe(0)
      expect(state.uploaded).toHaveBeenCalledWith({ lhciHost: 'https://lhci.example.com', lhciBuildToken: 'token' }, rawReport)
    }
    finally {
      state.reporter = false
    }
  })

  it.each([0, 0.79, 0.8, null])('checks configured budgets with reporter disabled: %s', async (score) => {
    state.score = score
    state.budget = 80
    state.generated.mockClear()
    expect(await runCi({
      argv: ['node', 'ci'],
      env: {},
    })).toBe(score !== null && score < 0.8
      ? 1
      : 0)
    expect(state.generated).toHaveBeenCalled()
  })

  it('applies only configured category budgets', async () => {
    state.score = 0
    state.budget = { seo: 90 }
    expect(await runCi({
      argv: ['node', 'ci'],
      env: {},
    })).toBe(0)
    state.budget = { performance: 90 }
    expect(await runCi({
      argv: ['node', 'ci'],
      env: {},
    })).toBe(1)
  })

  it('maps explicit CI flags without creating defaults', () => {
    const parse = (flags: string[]) => createCiCli().parse(['node', 'ci', ...flags]).options
    expect(pickCiOptions(parse([])).ci).toEqual({})
    expect(pickCiOptions(parse([
      '--budget',
      '90',
      '--build-static',
      '--reporter',
      'false',
    ])).ci).toEqual({ budget: 90, buildStatic: true, reporter: false })
  })
})
