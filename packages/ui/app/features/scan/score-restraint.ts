import { semanticColors } from '../../../layers/design-system/app/composables/semanticColors'
import { cwvBand, scoreBand } from '../../utils/scoring'

/**
 * Map a 0-1 Lighthouse score to a restrained text class. Passing scores and
 * middling scores stay neutral, so a poor score carries the visual signal alone.
 */
export function restrainedScoreColor(
  score: number | null | undefined,
  passClass: 'text-highlighted' | 'text-default' = 'text-highlighted',
): string {
  switch (scoreBand(score)) {
    case 'good':
    case 'average': return passClass
    case 'poor': return 'text-error'
    default: return 'text-muted'
  }
}

/**
 * Map a 0-100 Lighthouse score to a restrained text class.
 */
export function restrainedScore100Color(
  score: number | null | undefined,
  passClass: 'text-highlighted' | 'text-default' = 'text-highlighted',
): string {
  return restrainedScoreColor(score != null
    ? score / 100
    : null, passClass)
}

/**
 * Map a 0-1 Lighthouse score to a restrained ring, bar, or dot CSS color.
 */
export function restrainedScoreFillColor(
  score: number | null | undefined,
  emptyColor = 'var(--ui-border)',
): string {
  switch (scoreBand(score)) {
    case 'good': return 'var(--ui-border-accented)'
    case 'average': return 'var(--ui-text-muted)'
    case 'poor': return semanticColors.error.color
    default: return emptyColor
  }
}

/**
 * Map a CWV or diagnostic metric to a restrained text class. Good values render
 * neutral (`text-default`), reserving semantic hues for warnings and failures.
 */
export function restrainedCwvColor(metric: string, value: number | null | undefined): string {
  switch (cwvBand(metric, value)) {
    case 'good': return 'text-default'
    case 'average': return 'text-warning'
    case 'poor': return 'text-error'
    default: return 'text-muted'
  }
}

/** Table cell status for a 0-1 score. A middling score is a plain numeral. */
export function scoreMetricStatus(score: number | null | undefined): 'good' | 'poor' | 'neutral' {
  switch (scoreBand(score)) {
    case 'good': return 'good'
    case 'poor': return 'poor'
    default: return 'neutral'
  }
}
