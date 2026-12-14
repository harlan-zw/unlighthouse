import type { CommandOutput, PackSummaries } from '@unlighthouse/contracts/commands'
import type { OverviewReport } from '@unlighthouse/contracts/packs'

export function isTopIssuesUnavailable(
  data: CommandOutput<typeof PackSummaries> | null | undefined,
  status: 'idle' | 'pending' | 'success' | 'error',
): boolean {
  if (status !== 'success')
    return false
  if (!data || data.topIssues === undefined)
    return true
  return !data.packs.some(p => p.name !== 'overview' && p.status !== 'no-data')
}

export function overviewDistributionRows(total: number, distribution: OverviewReport['distribution']) {
  const denominator = Math.max(1, total)
  const classified = distribution.passing + distribution.needsWork + distribution.poor
  return [
    { band: 'passing' as const, count: distribution.passing },
    { band: 'needsWork' as const, count: distribution.needsWork },
    { band: 'poor' as const, count: distribution.poor },
    {
      band: 'unscored' as const,
      count: Math.max(0, total - classified),
    },
  ].filter(row => row.count > 0).map(row => ({ ...row, pct: row.count / denominator * 100 }))
}

/** Match the persisted audited path, including hash-based SPA routes. */
export function overviewRoutePath(url: string): string {
  const parsed = new URL(url)
  return `${parsed.pathname}${parsed.hash.startsWith('#/')
    ? parsed.hash
    : ''}${parsed.search}`
}
