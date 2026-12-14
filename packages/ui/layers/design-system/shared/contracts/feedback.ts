import { z } from 'zod'

/**
 * Both feedback endpoints are built into the PRO Worker
 * (`layers/saas/server/api/feedback{,-thumbs}.post.ts`), because the row lands
 * in the pro D1 `feedback` table, which is also the triage ledger. The site
 * Worker has no handler and no binding to that database.
 *
 * The site's docs rail and free tools still POST these paths from the browser.
 * That works in production only because `proRoutes()` in
 * `deploy/cloudflare-env.ts` binds `nuxtseo.com/api/feedback*` to the pro
 * Worker, so Cloudflare hands the request over at the edge.
 *
 * The paths are constants so that coupling is checkable: the site client, the
 * dev proxy in `apps/site/nuxt.config.ts`, and the route-coverage guard in
 * `tests/pro-worker-route-coverage.feature.test.ts` all read these. If you
 * rename an endpoint, the guard fails instead of production 404ing silently.
 */
export const FEEDBACK_THUMBS_PATH = '/api/feedback-thumbs'
export const FEEDBACK_COMMENT_PATH = '/api/feedback'

export interface ThumbsFeedbackResponse {
  thumbs: 'up' | 'down'
  stats: {
    up: number
    down: number
  }
}

const toolIdSchema = z.string().regex(/^[a-z0-9-]+$/, 'Invalid tool ID').optional()

export const ThumbsFeedbackSchema = z.object({
  thumbs: z.enum(['up', 'down']),
  toolId: toolIdSchema,
  context: z.record(z.string(), z.unknown()).optional(),
})

export const CommentFeedbackSchema = z.object({
  comment: z.string().min(3, 'Must be at least 3 characters').max(2000, 'Must be 2,000 characters or fewer'),
  toolId: toolIdSchema,
  context: z.record(z.string(), z.unknown()).optional(),
})

export type CommentFeedbackSchemaOutput = z.output<typeof CommentFeedbackSchema>
