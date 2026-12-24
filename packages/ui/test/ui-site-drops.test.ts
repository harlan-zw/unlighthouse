import type { Scan } from '@unlighthouse/contracts'
import { describe, expect, it } from 'vitest'
import { categoryDrops, comparableScans } from '../app/features/sites/site-drops'

function makeScan(day: number, scoresByCategory: NonNullable<Scan['summary']>['scoresByCategory'], overrides: Partial<Scan> = {}): Scan {
  const startedAt = `2026-10-${String(day).padStart(2, '0')}T00:00:00.000Z`
  return {
    scanId: `scan-${day}` as Scan['scanId'],
    siteId: null,
    site: 'https://example.com/' as Scan['site'],
    mode: 'site',
    device: 'mobile',
    status: 'complete',
    startedAt,
    completedAt: startedAt,
    ciBranch: null,
    ciCommit: null,
    ciCommitMessage: null,
    summary: {
      routes: 5,
      completed: 5,
      failed: 0,
      scoreAverage: 0.9,
      scoresByCategory,
      durationMs: 10_000,
    },
    ...overrides,
  }
}

describe('site drops', () => {
  it('reports each category that fell, largest fall first, with its trend', () => {
    expect(categoryDrops([
      makeScan(3, { 'performance': 0.44, 'best-practices': 0.78, 'seo': 0.9 }),
      makeScan(2, { 'performance': 0.58, 'best-practices': 0.83, 'seo': 0.88 }),
      makeScan(1, { 'performance': 0.63, 'best-practices': 0.87 }),
    ])).toEqual([
      {
        category: 'performance',
        from: 58,
        to: 44,
        trend: [63, 58, 44],
      },
      {
        category: 'best-practices',
        from: 83,
        to: 78,
        trend: [87, 83, 78],
      },
    ])
  })

  it('ignores a fall below five points and a category without both scores', () => {
    expect(categoryDrops([
      makeScan(2, { performance: 0.86, seo: 0.5 }),
      makeScan(1, { performance: 0.9 }),
    ])).toEqual([])
  })

  it('has nothing to compare for the first scan', () => {
    expect(categoryDrops([
      makeScan(1, { performance: 0.2 }),
    ])).toEqual([])
    expect(categoryDrops([])).toEqual([])
  })

  it('does not call a smaller scan a drop', () => {
    const sized = (day: number, score: number, routes: number) => {
      const scan = makeScan(day, { performance: score })
      return {
        ...scan,
        summary: { ...scan.summary!, routes, completed: routes },
      }
    }
    expect(categoryDrops([
      sized(2, 0.6, 50),
      sized(1, 0.8, 200),
    ])).toEqual([])
    expect(categoryDrops([
      sized(2, 0.6, 180),
      sized(1, 0.8, 200),
    ])).toMatchObject([
      { from: 80, to: 60 },
    ])
    expect(categoryDrops([
      sized(2, 0.6, 3),
      sized(1, 0.8, 5),
    ])).toMatchObject([
      { from: 80, to: 60 },
    ])
  })

  it('compares only the same devices, scope, and branch', () => {
    const latest = makeScan(9, { performance: 0.5 }, { ciBranch: 'main' })
    const onMain = makeScan(4, { performance: 0.6 }, { ciBranch: 'main' })
    const scans = [
      latest,
      makeScan(8, { performance: 0.9 }, { ciBranch: 'main', device: 'desktop' }),
      makeScan(7, { performance: 0.9 }, { ciBranch: 'main', mode: 'page' }),
      makeScan(6, { performance: 0.9 }, { ciBranch: 'fix/nav' }),
      makeScan(5, { performance: 0.9 }, { ciBranch: 'main', status: 'error' }),
      onMain,
    ]
    expect(comparableScans(scans)).toEqual([latest, onMain])
    expect(categoryDrops(scans)).toMatchObject([
      { from: 60, to: 50 },
    ])
  })
})
