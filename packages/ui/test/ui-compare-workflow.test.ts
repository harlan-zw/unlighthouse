import type { CompareRouteRow, Device, PackDiff, ScanId } from '@unlighthouse/contracts'
import type { CompareDetailReport } from '../app/features/compare/presentation'
import { describe, expect, it } from 'vitest'
import {
  buildCheckChangeRows,
  columnSortingState,
  consistentScoreDeltaPoints,
  createComparePresentation,
  cwvVerdictColor,
  describeTriggeredMetrics,
  filterComparableCwvP75Rows,
  filterSummaryCategoryDeltas,
  formatCheckDelta,
  formatCompareScanOption,
  formatMetricDelta,
  resolveCompareSortKey,
  resolveSummaryStats,
  THRESHOLD_PRESETS,
  thresholdPayload,
} from '../app/features/compare/presentation'
import {
  areCompareQueriesEqual,
  isBaseNewerThanCurrent,
  isValidAutoBaseCandidate,
  mergeCompareScanOptions,
  parseCompareQueryState,
  parseCompareSelectedQuery,
  parseCompareThresholdsQuery,
  pickFallbackBaseScan,
  resolveCompatibleDeviceFilter,
  serializeCompareQuery,
} from '../app/features/compare/state'
import { formatMetricValue, formatMs } from '../app/utils/format'

const sid = (id: string) => id as ScanId

function fmtMetric(v: number | null | undefined, isScore: boolean, metric?: string): string {
  if (isScore) {
    return v == null
      ? '—'
      : String(Math.round(v * 100))
  }
  if (v == null)
    return '—'
  return metric === 'cls'
    ? formatMetricValue(v, '')
    : formatMs(v)
}

function makeRouteRow(overrides: Partial<CompareRouteRow> = {}): CompareRouteRow {
  return {
    url: 'https://example.com/pricing',
    path: '/pricing',
    device: 'mobile',
    status: 'unchanged',
    base: {
      scorePerformance: 0.9,
      scoreAccessibility: 0.95,
      scoreSeo: 1,
      scoreBestPractices: 0.92,
      scoreAgenticBrowsing: null,
      lcp: 1800,
      cls: 0.04,
      inp: 120,
      fcp: 900,
      ttfb: 200,
      tbt: 80,
      si: 1500,
    },
    current: {
      scorePerformance: 0.9,
      scoreAccessibility: 0.95,
      scoreSeo: 1,
      scoreBestPractices: 0.92,
      scoreAgenticBrowsing: null,
      lcp: 1800,
      cls: 0.04,
      inp: 120,
      fcp: 900,
      ttfb: 200,
      tbt: 80,
      si: 1500,
    },
    deltas: {
      scorePerformance: 0,
      scoreAccessibility: 0,
      scoreSeo: 0,
      scoreBestPractices: 0,
      scoreAgenticBrowsing: null,
      lcp: 0,
      cls: 0,
      inp: 0,
      fcp: 0,
      ttfb: 0,
      tbt: 0,
      si: 0,
    },
    ...overrides,
  }
}

function makeScanOption(
  id: string,
  startedAt: string,
  overrides: Partial<{
    site: string
    device: Device
    devices: Device[]
    status: 'complete' | 'error' | 'scanning'
    completed: number
    routes: number
    ciBranch: string | null
    scoreAverage: number | null
  }> = {},
) {
  const device = overrides.device ?? 'mobile'
  return {
    scanId: sid(id),
    site: overrides.site ?? 'https://example.com/',
    device,
    status: overrides.status ?? 'complete',
    startedAt,
    completedAt: startedAt,
    ciBranch: overrides.ciBranch ?? null,
    ciCommit: null,
    summary: {
      routes: overrides.routes ?? 10,
      completed: overrides.completed ?? 10,
      failed: 0,
      scoreAverage: overrides.scoreAverage ?? 0.82,
      scoresByCategory: { performance: 0.82 },
      durationMs: 1200,
      devices: overrides.devices
        ? [
            overrides.devices[0]!,
            ...overrides.devices.slice(1),
          ] as [Device, ...Device[]]
        : undefined,
    },
  }
}

describe('compare workflow & chronological safety', () => {
  it('picks newest strictly older compatible scan and never pairs a future scan', () => {
    const oldest = makeScanOption('oldest', '2026-10-01T00:00:00.000Z', { ciBranch: 'main' })
    const mid = makeScanOption('mid', '2026-10-02T00:00:00.000Z', { ciBranch: 'feat-a' })
    const newest = makeScanOption('newest', '2026-10-03T00:00:00.000Z', { ciBranch: 'main' })

    expect(pickFallbackBaseScan(mid, [newest, oldest, mid])).toBe(sid('oldest'))
    expect(pickFallbackBaseScan(oldest, [newest, mid, oldest])).toBeNull()
  })

  it('skips scans with zero completed routes or incompatible devices in auto-base fallback', () => {
    const current = makeScanOption('cur', '2026-10-03T00:00:00.000Z', { device: 'mobile' })
    const zeroRoutes = makeScanOption('zero', '2026-10-02T12:00:00.000Z', { device: 'mobile', completed: 0 })
    const wrongDevice = makeScanOption('desk', '2026-10-02T10:00:00.000Z', { device: 'desktop' })
    const valid = makeScanOption('valid', '2026-10-01T00:00:00.000Z', { device: 'mobile', completed: 4 })

    expect(pickFallbackBaseScan(current, [zeroRoutes, wrongDevice, valid])).toBe(sid('valid'))
    expect(isValidAutoBaseCandidate(current, zeroRoutes)).toBe(false)
    expect(isValidAutoBaseCandidate(current, wrongDevice)).toBe(false)
    expect(isValidAutoBaseCandidate(current, valid)).toBe(true)
  })

  it('merges pinned metadata into scan picker items when absent from the loaded 200-scan pool', () => {
    const recent = makeScanOption('recent', '2026-10-10T00:00:00.000Z')
    const archivedBase = makeScanOption('archived', '2026-01-01T00:00:00.000Z')

    const items = mergeCompareScanOptions([recent], archivedBase, recent.scanId)
    expect(items.map(s => s.scanId)).toEqual([
      sid('archived'),
    ])

    const selfPinned = mergeCompareScanOptions([recent], recent, recent.scanId)
    expect(selfPinned.map(s => s.scanId)).toEqual([
      sid('recent'),
    ])
  })

  it('flags when Base is newer than Current', () => {
    expect(isBaseNewerThanCurrent('2026-10-03T00:00:00.000Z', '2026-10-01T00:00:00.000Z')).toBe(true)
    expect(isBaseNewerThanCurrent('2026-10-01T00:00:00.000Z', '2026-10-03T00:00:00.000Z')).toBe(false)
    expect(isBaseNewerThanCurrent(undefined, '2026-10-03T00:00:00.000Z')).toBe(false)
  })
})

describe('device scope & URL threshold synchronization', () => {
  it('clears incompatible device query filters without breaking loading states', () => {
    const mobileOnlyReady = {
      _tag: 'ready' as const,
      sharedDevices: ['mobile' as const],
      baseOnlyDevices: [],
      currentOnlyDevices: ['desktop' as const],
    }
    expect(resolveCompatibleDeviceFilter('desktop', mobileOnlyReady)).toBe('')
    expect(resolveCompatibleDeviceFilter('mobile', mobileOnlyReady)).toBe('mobile')
    expect(resolveCompatibleDeviceFilter('desktop', { _tag: 'loading-metadata' })).toBe('desktop')
  })

  it('converts 0-100 point score thresholds to API 0-1 fractions and preserves timing values', () => {
    expect(thresholdPayload(THRESHOLD_PRESETS.strict)).toEqual({
      'performance': 0.02,
      'accessibility': 0.02,
      'seo': 0.02,
      'best-practices': 0.02,
      'agentic-browsing': 0.02,
      'lcp': 250,
      'cls': 0.05,
      'inp': 100,
    })

    expect(thresholdPayload({
      performance: '5',
      fcp: '350',
      tbt: 'bad',
      ttfb: '-10',
      si: '',
    })).toEqual({
      performance: 0.05,
      fcp: 350,
    })
  })

  it('parses and serializes thresholds and selected key cleanly in URL queries', () => {
    const query = {
      current: 'cur-1',
      base: 'base-1',
      t_performance: '2',
      t_fcp: '250',
      t_lcp: '-5',
      t_cls: 'nope',
      selected: '/pricing|mobile',
    }
    const thresholds = parseCompareThresholdsQuery(query)
    expect(thresholds.performance).toBe('2')
    expect(thresholds.fcp).toBe('250')
    expect(thresholds.lcp).toBe('')
    expect(thresholds.cls).toBe('')
    expect(parseCompareSelectedQuery(query)).toBe('/pricing|mobile')

    const serialized = serializeCompareQuery({}, {
      currentScanId: 'cur-1',
      baseScanId: 'base-1',
      status: 'all',
      device: '',
      q: '',
      page: 1,
      sort: 'delta-perf-desc',
      selected: '/pricing|mobile',
      thresholds,
    })
    expect(serialized).toEqual({
      'current': 'cur-1',
      'base': 'base-1',
      'status': undefined,
      'device': undefined,
      'q': undefined,
      'page': undefined,
      'sort': undefined,
      'selected': '/pricing|mobile',
      't_performance': '2',
      't_accessibility': undefined,
      't_seo': undefined,
      't_best-practices': undefined,
      't_agentic-browsing': undefined,
      't_lcp': undefined,
      't_cls': undefined,
      't_inp': undefined,
      't_fcp': '250',
      't_ttfb': undefined,
      't_tbt': undefined,
      't_si': undefined,
    })
    expect(areCompareQueriesEqual({ current: 'cur-1', page: undefined }, { current: 'cur-1' })).toBe(true)
  })
})

describe('precision, delta cell formatting, sorting, and route detail triggers', () => {
  it('computes integer score deltas consistently so 92 vs 92 never prints -0.8', () => {
    expect(consistentScoreDeltaPoints(0.924, 0.916, -0.008)).toBe(0)
    expect(formatMetricDelta(-0.008, true, 'scorePerformance', 0.924, 0.916)).toBe('0')

    expect(consistentScoreDeltaPoints(0.82, 0.78, -0.04)).toBe(-4)
    expect(formatMetricDelta(-0.04, true, 'scorePerformance', 0.82, 0.78)).toBe('-4')
  })

  it('never mixes bare unsigned scores with signed deltas in table cells', () => {
    const { rowScoreCell, rowMetricDeltaCell } = createComparePresentation({
      thresholds: { performance: '5', lcp: '500' },
      fmtMetric,
    })

    const unchanged = makeRouteRow()
    expect(rowScoreCell(unchanged, 'scorePerformance', 'performance')).toEqual({
      kind: 'delta',
      value: '0',
      klass: 'text-muted',
      mutedByThreshold: false,
      isZero: true,
    })

    const regressed = makeRouteRow({
      status: 'regressed',
      base: {
        ...makeRouteRow().base!,
        scorePerformance: 0.9,
        lcp: 1800,
      },
      current: {
        ...makeRouteRow().current!,
        scorePerformance: 0.78,
        lcp: 2640,
      },
      deltas: {
        ...makeRouteRow().deltas,
        scorePerformance: -0.12,
        lcp: 840,
      },
    })
    expect(rowScoreCell(regressed, 'scorePerformance', 'performance')).toEqual({
      kind: 'delta',
      value: '-12',
      klass: 'text-error',
      mutedByThreshold: false,
      isZero: false,
    })
    expect(rowMetricDeltaCell(regressed, 'lcp', 'lcp')).toEqual({
      kind: 'delta',
      value: '+840ms',
      klass: 'text-error',
      mutedByThreshold: false,
      isZero: false,
    })

    const added = makeRouteRow({
      status: 'added',
      base: null,
      current: {
        ...makeRouteRow().current!,
        scorePerformance: 0.92,
      },
    })
    expect(rowScoreCell(added, 'scorePerformance', 'performance')).toEqual({
      kind: 'added',
      score: '92',
      label: 'New 92',
    })

    const removed = makeRouteRow({
      status: 'removed',
      current: null,
      base: {
        ...makeRouteRow().base!,
        scorePerformance: 0.88,
      },
    })
    expect(rowScoreCell(removed, 'scorePerformance', 'performance')).toEqual({
      kind: 'removed',
      score: '88',
      label: 'Was 88',
    })
  })

  it('keeps passing CWV verdicts neutral', () => {
    expect(cwvVerdictColor('good')).toBe('text-default')
    expect(cwvVerdictColor('needs-improvement')).toBe('text-warning')
    expect(cwvVerdictColor('poor')).toBe('text-error')
  })

  it('describes triggered regression metrics and auto-expands diagnostics on FCP/TBT/TTFB/SI', () => {
    const perfAndLcp = makeRouteRow({
      status: 'regressed',
      base: {
        ...makeRouteRow().base!,
        scorePerformance: 0.9,
        lcp: 1800,
      },
      current: {
        ...makeRouteRow().current!,
        scorePerformance: 0.78,
        lcp: 2640,
      },
      deltas: {
        ...makeRouteRow().deltas,
        scorePerformance: -0.12,
        lcp: 840,
      },
    })
    const res1 = describeTriggeredMetrics(perfAndLcp, THRESHOLD_PRESETS.standard)
    expect(res1.summaryText).toBe('Regressed on Performance (-12) and LCP (+840ms)')
    expect(res1.diagnosticTriggered).toBe(false)
    expect(res1.regressedKeys.has('scorePerformance')).toBe(true)
    expect(res1.regressedKeys.has('lcp')).toBe(true)

    const tbtOnly = makeRouteRow({
      status: 'regressed',
      base: {
        ...makeRouteRow().base!,
        tbt: 100,
      },
      current: {
        ...makeRouteRow().current!,
        tbt: 450,
      },
      deltas: {
        ...makeRouteRow().deltas,
        tbt: 350,
      },
    })
    const res2 = describeTriggeredMetrics(tbtOnly, THRESHOLD_PRESETS.standard)
    expect(res2.summaryText).toBe('Regressed on TBT (+350ms)')
    expect(res2.diagnosticTriggered).toBe(true)
  })

  it.each([
    ['scorePerformance', 'delta-perf-desc', 'delta-perf-asc'],
    ['scorePerformance', 'delta-perf-asc', 'delta-perf-desc'],
    ['scoreAccessibility', 'delta-perf-desc', 'delta-a11y-desc'],
    ['scoreAccessibility', 'delta-a11y-desc', 'delta-a11y-asc'],
    ['scoreAccessibility', 'delta-a11y-asc', 'delta-a11y-desc'],
    ['scoreSeo', 'delta-seo-desc', 'delta-seo-asc'],
    ['scoreBestPractices', 'delta-bp-desc', 'delta-bp-asc'],
    ['scoreAgenticBrowsing', 'delta-agentic-desc', 'delta-agentic-asc'],
    ['lcp', 'delta-perf-desc', 'delta-lcp-desc'],
    ['lcp', 'delta-lcp-desc', 'delta-lcp-asc'],
    ['cls', 'delta-cls-desc', 'delta-cls-asc'],
  ])('flips column %s from %s to %s without snapping back to Perf', (columnId, fromSort, expectedSort) => {
    expect(resolveCompareSortKey(fromSort, columnId)).toBe(expectedSort)
    expect(columnSortingState(expectedSort).length).toBe(1)
    expect(parseCompareQueryState({ sort: expectedSort }).sort).toBe(expectedSort)
  })

  it('computes device-consistent summary deltas when backend report omits device scoping', () => {
    const report = {
      baseScanId: sid('b'),
      currentScanId: sid('c'),
      summary: {
        totalRoutes: 4,
        changedRoutes: 2,
        regressedRoutes: 1,
        improvedRoutes: 1,
        addedRoutes: 0,
        removedRoutes: 0,
        avgScoreDelta: 0.05,
        categoryDeltas: [
          {
            category: 'performance',
            label: 'Performance',
            base: 0.8,
            current: 0.85,
            delta: 0.05,
          },
        ],
      },
      routes: {
        items: [],
        total: 0,
        page: 1,
        pageSize: 100,
      },
    } satisfies CompareDetailReport

    const baseMeta = {
      device: 'mobile' as const,
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.8,
        scoresByCategory: { performance: 0.8 },
        durationMs: 1000,
        scoresByDevice: {
          desktop: {
            scoreAverage: 0.9,
            scoresByCategory: { performance: 0.9 },
          },
        },
      },
    }
    const currentMeta = {
      device: 'mobile' as const,
      summary: {
        routes: 2,
        completed: 2,
        failed: 0,
        scoreAverage: 0.85,
        scoresByCategory: { performance: 0.85 },
        durationMs: 1000,
        scoresByDevice: {
          desktop: {
            scoreAverage: 0.78,
            scoresByCategory: { performance: 0.78 },
          },
        },
      },
    }

    const desktopSummary = resolveSummaryStats(report, baseMeta, currentMeta, 'desktop')
    expect(desktopSummary.avgScoreDelta).toBeCloseTo(-0.12)
    expect(desktopSummary.categoryDeltas[0]?.delta).toBeCloseTo(-0.12)
  })

  it('formats dropdown scan labels and Check change deltas accurately', () => {
    const option = formatCompareScanOption(
      makeScanOption('s1', '2026-10-01T10:00:00.000Z', {
        routes: 14,
        completed: 12,
        scoreAverage: 0.86,
        ciBranch: 'main',
        devices: ['mobile', 'desktop'],
      }),
      () => 'Oct 1, 10:00',
    )
    expect(option.label).toBe('Oct 1, 10:00 · 86 · 12 routes · main · both')

    expect(formatCheckDelta(10, 14)).toEqual({
      baseText: '10',
      currentText: '14',
      deltaText: '+4',
      klass: 'text-error',
      hasData: true,
    })
    expect(formatCheckDelta(14, 10)).toEqual({
      baseText: '14',
      currentText: '10',
      deltaText: '-4',
      klass: 'text-success',
      hasData: true,
    })
    expect(formatCheckDelta(10, 10)).toEqual({
      baseText: '10',
      currentText: '10',
      deltaText: '0',
      klass: 'text-muted',
      hasData: true,
    })
  })

  it('hides empty category deltas, non-comparable CWV p75 rows, and zero-diff or missing-baseline check changes', () => {
    const visibleCategories = filterSummaryCategoryDeltas([
      {
        category: 'performance',
        label: 'Performance',
        base: 0.9,
        current: 0.92,
        delta: 0.02,
      },
      {
        category: 'agentic-browsing',
        label: 'Agentic Browsing',
        base: null,
        current: null,
        delta: null,
      },
      {
        category: 'seo',
        label: 'SEO',
        base: null,
        current: 0.95,
        delta: null,
      },
    ])
    expect(visibleCategories.map(c => c.category)).toEqual(['performance', 'seo'])

    expect(filterComparableCwvP75Rows([
      { metric: 'lcp', baseP75: null, currentP75: 3500 },
      { metric: 'cls', baseP75: null, currentP75: 0.08 },
      { metric: 'inp', baseP75: null, currentP75: null },
    ])).toEqual([])

    expect(filterComparableCwvP75Rows([
      { metric: 'lcp', baseP75: 2500, currentP75: 2100 },
      { metric: 'cls', baseP75: 0.05, currentP75: 0.04 },
      { metric: 'inp', baseP75: null, currentP75: null },
    ]).map(r => r.metric)).toEqual(['lcp', 'cls'])

    const makeSummary = (overrides: Partial<NonNullable<PackDiff['baseSummary']>> = {}): NonNullable<PackDiff['baseSummary']> => ({
      findings: null,
      routesAnalysed: 10,
      totalBytesSavable: null,
      critical: null,
      serious: null,
      moderate: null,
      minor: null,
      ...overrides,
    })

    const packDiffs: PackDiff[] = [
      // Missing baseline pack run -> should never appear as changed
      {
        packName: 'a11y-quick-wins',
        base: null,
        current: { findings: [] },
        baseSummary: null,
        currentSummary: makeSummary({ findings: 9, critical: 2 }),
        hasChanges: true,
      },
      // Overview and CWV are excluded from Check changes
      {
        packName: 'overview',
        base: {},
        current: {},
        baseSummary: makeSummary(),
        currentSummary: makeSummary(),
        hasChanges: true,
      },
      // Unchanged counts (0 diff) -> omitted
      {
        packName: 'seo-basics',
        base: {
          findings: [1, 2],
        },
        current: {
          findings: [1, 2],
        },
        baseSummary: makeSummary({ findings: 2, critical: 0 }),
        currentSummary: makeSummary({ findings: 2, critical: 0 }),
        hasChanges: true,
      },
      // Metadata-only pack without findings/critical/wasted counts -> omitted
      {
        packName: 'insights',
        base: { insights: [] },
        current: {
          insights: [1],
        },
        baseSummary: makeSummary(),
        currentSummary: makeSummary(),
        hasChanges: true,
      },
      // Real count change -> included with canonical Check display label
      {
        packName: 'images',
        base: {
          findings: [1],
        },
        current: {
          findings: [1, 2, 3],
        },
        baseSummary: makeSummary({ findings: 1, totalBytesSavable: 10_000 }),
        currentSummary: makeSummary({ findings: 3, totalBytesSavable: 25_000 }),
        hasChanges: true,
      },
    ]

    const rows = buildCheckChangeRows(packDiffs, bytes => `${bytes ?? 0}B`)
    expect(rows).toHaveLength(1)
    expect(rows[0]).toMatchObject({
      label: 'Images',
      findings: { baseText: '1', currentText: '3', deltaText: '+2' },
      wasted: { baseText: '10000B', currentText: '25000B', deltaText: '+15000B' },
    })
  })
})
