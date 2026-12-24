import type { Pack } from '@unlighthouse/contracts/packs'
import type { Scan, ScanId } from '@unlighthouse/contracts/types/atoms'
import { A11yReportSchema, SeoReportSchema } from '@unlighthouse/contracts/packs'
import { createHandlers } from '@unlighthouse/core/api/handlers'
import { countIssues, createPackRegistry } from '@unlighthouse/core/packs'
import { memoryStorage } from '@unlighthouse/core/storage/memory'
import { describe, expect, it } from 'vitest'
import { z } from 'zod'
import { testHandlerCtx, testScanId, testUrl } from '../../../test/helpers/contracts'

function custom(...ids: string[]) {
  return {
    findings: ids.map(id => ({
      auditId: id,
      title: id,
      severity: 'serious',
      routeCount: 1,
      routes: [],
    })),
  }
}

const EMPTY_COUNTS = {
  critical: 0,
  serious: 0,
  moderate: 0,
  minor: 0,
}

function lighthouse(kind: 'a11y' | 'seo', ...ids: string[]) {
  const shared = {
    coverage: { eligible: 1, analysed: 1, missing: 0 },
    scanId: 'scan',
    routesAnalysed: 1,
    severityCounts: EMPTY_COUNTS,
  }
  const finding = (id: string) => ({
    auditId: id,
    title: id,
    description: null,
    severity: 'serious',
    weight: 1,
    routeCount: 1,
    routes: [],
    fixHint: null,
  })
  return kind === 'a11y'
    ? A11yReportSchema.parse({
        ...shared,
        totalViolations: ids.length,
        findings: ids.map(id => ({
          ...finding(id),
          elementCount: 1,
          topElements: [],
        })),
      })
    : SeoReportSchema.parse({
        ...shared,
        crawlabilityPercent: 100,
        passingCrawlabilityRoutes: 1,
        failingCrawlabilityRoutes: 0,
        unknownCrawlabilityRoutes: 0,
        routeChecks: [],
        findings: ids.map(id => ({
          ...finding(id),
          sampleElements: [],
          fixHint: '',
        })),
      })
}

function reports(entries: Record<string, { report: unknown, version?: string }>) {
  return new Map(Object.entries(entries).map(([name, { report, version = '1' }]) => [
    name,
    { packVersion: version, report },
  ]))
}

describe('issue counts', () => {
  it('counts what is new and what is fixed since the base scan', () => {
    expect(countIssues(
      reports({
        acme: {
          report: custom('a', 'b', 'c'),
        },
      }),
      reports({
        acme: {
          report: custom('b', 'z'),
        },
      }),
    )).toEqual({ issues: 3, added: 2, fixed: 1 })
  })

  it('counts one audit once when Lighthouse files it under two categories', () => {
    expect(countIssues(reports({
      'a11y-quick-wins': {
        report: lighthouse('a11y', 'image-alt', 'label'),
      },
      'seo-basics': {
        report: lighthouse('seo', 'image-alt', 'meta-description'),
      },
    }), null).issues).toBe(3)
  })

  it('reports zero for a clean scan and null for a scan without results', () => {
    expect(countIssues(reports({
      acme: {
        report: custom(),
      },
    }), null)).toEqual({ issues: 0, added: null, fixed: null })
    expect(countIssues(reports({}), null)).toEqual({ issues: null, added: null, fixed: null })
  })

  it('does not read an empty or broken report as a clean check', () => {
    const empty = {
      ...lighthouse('a11y'),
      routesAnalysed: 0,
    }
    expect(countIssues(reports({
      'a11y-quick-wins': { report: empty },
    }), null).issues).toBeNull()
    expect(countIssues(reports({
      'seo-basics': {
        report: { findings: 'broken' },
      },
    }), null).issues).toBeNull()
    // Without this, every issue would read as new.
    expect(countIssues(
      reports({
        'a11y-quick-wins': {
          report: lighthouse('a11y', 'label'),
        },
      }),
      reports({
        'a11y-quick-wins': { report: empty },
      }),
    )).toEqual({ issues: 1, added: null, fixed: null })
  })

  it('ignores file findings, because a hashed file name changes on every deploy', () => {
    const file = (hash: string) => ({
      findings: [
        { kind: 'unused-js', resource: `/app.${hash}.js` },
      ],
    })
    expect(countIssues(
      reports({
        'js-bundle': {
          report: file('one'),
        },
        'acme': {
          report: custom('a'),
        },
      }),
      reports({
        'js-bundle': {
          report: file('two'),
        },
        'acme': {
          report: custom('a'),
        },
      }),
    )).toEqual({ issues: 1, added: 0, fixed: 0 })
  })

  it('does not compare a check that changed version', () => {
    expect(countIssues(
      reports({
        acme: {
          report: custom('a', 'b'),
          version: '2',
        },
        other: {
          report: custom('x'),
        },
      }),
      reports({
        acme: {
          report: custom('a'),
        },
        other: {
          report: custom('y'),
        },
      }),
    )).toEqual({ issues: 3, added: 1, fixed: 1 })
    expect(countIssues(
      reports({
        acme: {
          report: custom('a'),
          version: '2',
        },
      }),
      reports({
        acme: {
          report: custom('b'),
        },
      }),
    )).toEqual({ issues: 1, added: null, fixed: null })
  })
})

describe('pack.issueCounts', () => {
  const CURRENT = testScanId('issues-current')
  const BASE = testScanId('issues-base')

  function makeScan(scanId: ScanId): Scan {
    return {
      scanId,
      siteId: null,
      site: testUrl('https://example.com'),
      mode: 'site',
      device: 'mobile',
      status: 'complete',
      startedAt: '2026-01-01T00:00:00.000Z',
      completedAt: '2026-01-01T00:01:00.000Z',
      ciBranch: null,
      ciCommit: null,
      ciCommitMessage: null,
      summary: null,
    }
  }

  it('reads cached reports for many scans and leaves out a deleted one', async () => {
    const storage = memoryStorage()
    const acme: Pack<unknown> = {
      name: 'acme',
      description: 'Test check',
      version: '1',
      ui: { tab: 'Acme' },
      reportSchema: z.unknown(),
      reconciler: async () => custom(),
    }
    for (const [scanId, ids] of [
      [
        CURRENT,
        ['a', 'b'],
      ],
      [
        BASE,
        ['b', 'c'],
      ],
    ] as const) {
      await storage.scans.create(makeScan(scanId))
      await storage.packRuns.put({
        scanId,
        packName: 'acme',
        packVersion: '1',
        startedAt: '2026-01-01T00:00:00.000Z',
        completedAt: '2026-01-01T00:00:00.000Z',
        report: custom(...ids),
        reportBlobKey: null,
      })
    }
    const result = await createHandlers()['pack.issueCounts'].run({
      scans: [
        { scanId: CURRENT, baseScanId: BASE },
        {
          scanId: testScanId('issues-deleted'),
        },
        {
          scanId: BASE,
          baseScanId: testScanId('issues-deleted'),
        },
      ],
    }, {
      ...testHandlerCtx(storage),
      packs: createPackRegistry([acme]),
    })
    expect(result.counts).toEqual([
      {
        scanId: CURRENT,
        issues: 2,
        added: 1,
        fixed: 1,
      },
      {
        scanId: BASE,
        issues: 2,
        added: null,
        fixed: null,
      },
    ])
  })
})
