import { formatComparisonMarkdown } from '@unlighthouse/core/comparison'
import { expect, it } from 'vitest'
import { comparisonHasRegressions } from '../packages/github-action/src/index'

it.each([0, 1, 12])('reads the CLI comparison with %i regressions', (regressed) => {
  const markdown = formatComparisonMarkdown({
    baseScanId: 'previous',
    currentScanId: 'current',
    improved: 1,
    regressed,
    unchanged: 1,
    newUrls: 0,
    removedUrls: 0,
    diffs: [],
  })
  expect(comparisonHasRegressions(markdown)).toBe(regressed > 0)
})

it('renders CLS on its raw scale and category scores out of 100', () => {
  const markdown = formatComparisonMarkdown({
    baseScanId: 'previous',
    currentScanId: 'current',
    improved: 0,
    regressed: 1,
    unchanged: 0,
    newUrls: 0,
    removedUrls: 0,
    diffs: [
      {
        path: '/',
        url: 'https://example.com/',
        device: 'mobile',
        severity: 'regression',
        metricDiffs: [
          { name: 'cls', base: 0.05, current: 0.3, delta: 0.25, deltaPercent: 500, severity: 'regression' },
          { name: 'performance', base: 0.9, current: 0.8, delta: 0.8 - 0.9, deltaPercent: -11, severity: 'regression' },
          { name: 'lcp', base: 1000, current: 2000, delta: 1000, deltaPercent: 100, severity: 'regression' },
        ],
      },
    ],
  })
  expect(markdown).toContain('| CLS | 0.050 | 0.300 | +0.250 |')
  expect(markdown).toContain('| Perf | 90 | 80 | -10 |')
  expect(markdown).toContain('| LCP | 1000ms | 2000ms | +1000ms |')
})
