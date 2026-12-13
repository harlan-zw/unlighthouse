import { semanticColors } from '../../../layers/design-system/app/composables/semanticColors'
import { cwvBand, scoreBand } from '../../utils/scoring'

/**
 * Map a 0-1 Lighthouse score to a restrained text class. Passing scores stay
 * neutral so warnings and failures carry the visual signal.
 */
export function restrainedScoreColor(
  score: number | null | undefined,
  passClass: 'text-highlighted' | 'text-default' = 'text-highlighted',
): string {
  switch (scoreBand(score)) {
    case 'good': return passClass
    case 'average': return 'text-warning'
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
    case 'average': return semanticColors.warning.color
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
