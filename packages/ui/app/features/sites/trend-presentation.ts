import type { Category } from '@unlighthouse/contracts'
import { performanceSourceLabel } from '../scan/pack-presentation'

export interface TrendObservation {
  t: number
  v: number | null
}

export interface TrendSeries {
  label: string
  /** Set for a category score, which carries its spark. */
  category?: Category
  points: TrendObservation[]
}

export interface ObservedPoint {
  t: number
  v: number
  /** Change since the observation before. Null for the first one. */
  delta: number | null
}

/** Measured points, oldest first. A gap is dropped, never drawn as zero. */
export function observedPoints(points: readonly TrendObservation[]): ObservedPoint[] {
  return points
    .filter((point): point is TrendObservation & { v: number } => point.v !== null)
    .sort((a, b) => a.t - b.t)
    .map((point, index, all) => ({
      t: point.t,
      v: point.v,
      delta: index
        ? point.v - all[index - 1]!.v
        : null,
    }))
}

export function hasMeaningfulTrend(points: TrendObservation[]): boolean {
  return new Set(points.filter(point => point.v !== null).map(point => point.t)).size >= 2
}

export function performanceTrendSeries(label: string, observations: Array<TrendObservation & { source: string }>) {
  return [
    ...new Set(observations.filter(point => point.v !== null).map(point => point.source)),
  ].map(source => ({
    label: source === 'unavailable'
      ? label
      : `${label} · ${performanceSourceLabel(source)}`,
    points: observations.map(point => ({
      t: point.t,
      v: point.source === source
        ? point.v
        : null,
    })),
  }))
}
