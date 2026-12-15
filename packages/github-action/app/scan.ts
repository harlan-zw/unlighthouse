import type { Request } from '../src/html-github.ts'
import type { Delivery } from './webhook.ts'
import { updatePreviewComment } from '../src/comment.ts'
import { auditPreview, measureBase } from '../src/html-audit.ts'
import { resolveComparison } from '../src/html-comparison.ts'
import { compareHtml } from '../src/html.ts'

export async function scanDelivery(delivery: Delivery, settings: { repository: string, project: string, bot: string }, request: Request) {
  const { repository, project, bot } = settings
  const comparison = await resolveComparison(repository, delivery, request)
  if (!comparison)
    return 'unavailable'
  const paths = ['/']
  const [base, preview] = await Promise.all([
    measureBase(comparison, paths),
    auditPreview(delivery.origin, paths),
  ])
  const { report, status } = compareHtml(preview.pages, base, 'preview')
  const { revision, number } = comparison
  await updatePreviewComment({
    repository,
    project,
    sha: revision,
    run: String(delivery.status),
    app: bot,
  }, JSON.stringify({
    ...report,
    comparison: { number, base: comparison.base, revision },
  }), request)
  return status
}
