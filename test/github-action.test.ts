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
