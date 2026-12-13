import { describe, expect, it } from 'vitest'
import {
  restrainedCwvColor,
  restrainedScore100Color,
  restrainedScoreColor,
  restrainedScoreFillColor,
} from '../app/features/scan/score-restraint'

describe('scan score and CWV color restraint', () => {
  it('renders passing scores neutral and reserves hues for warnings and failures', () => {
    expect(restrainedScoreColor(0.95)).toBe('text-highlighted')
    expect(restrainedScoreColor(0.9, 'text-default')).toBe('text-default')
    expect(restrainedScoreColor(0.75)).toBe('text-warning')
    expect(restrainedScoreColor(0.4)).toBe('text-error')
    expect(restrainedScoreColor(null)).toBe('text-muted')

    expect(restrainedScore100Color(95)).toBe('text-highlighted')
    expect(restrainedScore100Color(70)).toBe('text-warning')
    expect(restrainedScore100Color(30)).toBe('text-error')
    expect(restrainedScore100Color(null)).toBe('text-muted')

    expect(restrainedScoreFillColor(0.95)).toBe('var(--ui-border-accented)')
    expect(restrainedScoreFillColor(null)).toBe('var(--ui-border)')
  })

  it('renders passing CWV metrics as text-default instead of green', () => {
    expect(restrainedCwvColor('lcp', 1200)).toBe('text-default')
    expect(restrainedCwvColor('lcp', 3000)).toBe('text-warning')
    expect(restrainedCwvColor('lcp', 4500)).toBe('text-error')
    expect(restrainedCwvColor('lcp', null)).toBe('text-muted')
  })
})
