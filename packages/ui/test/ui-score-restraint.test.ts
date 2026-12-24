import { describe, expect, it } from 'vitest'
import {
  restrainedCwvColor,
  restrainedScore100Color,
  restrainedScoreColor,
  restrainedScoreFillColor,
  scoreMetricStatus,
} from '../app/features/scan/score-restraint'

describe('scan score and CWV color restraint', () => {
  it('reserves the error hue for poor scores and keeps every other score neutral', () => {
    expect(restrainedScoreColor(0.95)).toBe('text-highlighted')
    expect(restrainedScoreColor(0.9, 'text-default')).toBe('text-default')
    expect(restrainedScoreColor(0.75)).toBe('text-highlighted')
    expect(restrainedScoreColor(0.4)).toBe('text-error')
    expect(restrainedScoreColor(null)).toBe('text-muted')

    expect(restrainedScore100Color(95)).toBe('text-highlighted')
    expect(restrainedScore100Color(70)).toBe('text-highlighted')
    expect(restrainedScore100Color(30)).toBe('text-error')
    expect(restrainedScore100Color(null)).toBe('text-muted')

    expect([0.95, 0.75, 0.4, null].map(scoreMetricStatus)).toEqual(['good', 'neutral', 'poor', 'neutral'])

    expect(restrainedScoreFillColor(0.95)).toBe('var(--ui-border-accented)')
    expect(restrainedScoreFillColor(0.75)).toBe('var(--ui-text-muted)')
    expect(restrainedScoreFillColor(null)).toBe('var(--ui-border)')
  })

  it('renders passing CWV metrics as text-default instead of green', () => {
    expect(restrainedCwvColor('lcp', 1200)).toBe('text-default')
    expect(restrainedCwvColor('lcp', 3000)).toBe('text-warning')
    expect(restrainedCwvColor('lcp', 4500)).toBe('text-error')
    expect(restrainedCwvColor('lcp', null)).toBe('text-muted')
  })
})
