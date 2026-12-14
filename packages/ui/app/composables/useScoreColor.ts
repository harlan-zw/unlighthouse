export function createScoreColorHelpers() {
  function scoreToColor(score: number | null): string {
    switch (scoreBand(score)) {
      case 'good': return 'text-highlighted'
      case 'average': return 'text-warning'
      case 'poor': return 'text-error'
      default: return 'text-muted'
    }
  }

  function scoreToRingColor(score: number | null): string {
    return bandHex(scoreBand(score))
  }

  function scoreToLabel(score: number | null): string {
    if (score === null)
      return '—'
    return String(Math.round(score * 100))
  }

  return {
    scoreToColor,
    scoreToRingColor,
    scoreToLabel,
  }
}
