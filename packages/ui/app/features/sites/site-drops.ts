import type { Category } from '@unlighthouse/contracts'
import type { CategoryScores } from '../../utils/brand-spark'
import type { ScanRow } from './scan-pairs'
import { SPARK_ORDER } from '../../utils/brand-spark'
import { devicesForScan } from './scan-pairs'

/** Lab scores move a little between runs, so a smaller fall is not a drop. */
export const DROP_THRESHOLD = 5
const TREND_SCANS = 12

export interface CategoryDrop {
  category: Category
  /** 0 to 100 scores. */
  from: number
  to: number
  /** The category in every comparable scan, oldest first, ending at `to`. */
  trend: number[]
}

function toScore100(score: number): number {
  return Math.round(score * 100)
}

/** Scores over 50 routes and over 200 routes describe different pages. */
function similarSize(a: ScanRow, b: ScanRow): boolean {
  const [small, large] = [a.summary?.completed ?? 0, b.summary?.completed ?? 0].sort((x, y) => x - y) as [number, number]
  return large - small <= 2 || small / large >= 0.8
}

/**
 * The newest completed scan and the older ones it can be compared with, newest
 * first. A different device set, scope, route count, or branch measures something else, so
 * its scores would show a drop that never happened.
 */
export function comparableScans(scans: readonly ScanRow[]): ScanRow[] {
  const completed = scans
    .filter(scan => scan.status === 'complete' && (scan.summary?.completed ?? 0) > 0)
    .sort((a, b) => b.startedAt.localeCompare(a.startedAt))
  const latest = completed[0]
  if (!latest)
    return []
  const devices = devicesForScan(latest).sort().join()
  return completed
    .filter(scan =>
      scan.mode === latest.mode
      && similarSize(scan, latest)
      && devicesForScan(scan).sort().join() === devices
      && (!latest.ciBranch || scan.ciBranch === latest.ciBranch))
    .slice(0, TREND_SCANS)
}

/** Categories that fell since the previous comparable scan, largest fall first. */
export function categoryDrops(scans: readonly ScanRow[]): CategoryDrop[] {
  const history = comparableScans(scans).map((scan): CategoryScores => scan.summary?.scoresByCategory ?? {})
  const [latest, previous] = history
  if (!latest || !previous)
    return []
  return SPARK_ORDER.flatMap((category) => {
    const to = latest[category]
    const from = previous[category]
    if (to == null || from == null || toScore100(from) - toScore100(to) < DROP_THRESHOLD)
      return []
    return [
      {
        category,
        from: toScore100(from),
        to: toScore100(to),
        trend: history.flatMap(scores => scores[category] == null
          ? []
          : [
              toScore100(scores[category]!),
            ]).reverse(),
      },
    ]
  }).sort((a, b) => (b.from - b.to) - (a.from - a.to))
}
